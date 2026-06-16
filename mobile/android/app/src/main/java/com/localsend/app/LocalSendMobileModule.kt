package com.localsend.app

import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import androidx.documentfile.provider.DocumentFile
import com.localsend.app.bridge.AndroidEventCallback
import com.localsend.app.bridge.AndroidFilePicker
import com.localsend.app.bridge.AndroidPlatformCapabilities
import com.localsend.app.bridge.AndroidSessionStore
import com.localsend.app.bridge.SAFPreferences
import uniffi.core_adapter.CoreConfigInfo
import uniffi.core_adapter.CoreException
import uniffi.core_adapter.FilePickerOptionsInfo
import uniffi.core_adapter.HttpServerException
import uniffi.core_adapter.LocalSendCore
import uniffi.core_adapter.LocalDeviceInfo
import uniffi.core_adapter.PeerDeviceInfo
import uniffi.core_adapter.SelectedFileInfo
import uniffi.core_adapter.TransferFileInfo
import uniffi.core_adapter.TransferSessionInfo
import uniffi.core_adapter.getDefaultConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/**
 * React Native module - LocalSend Mobile.
 *
 * Bridges JS ↔ Kotlin ↔ UniFFI ↔ Rust core.
 *
 * JS event contract: subscribe via
 *   `DeviceEventEmitter.addListener('LocalSendCoreEvent', e => ...)`.
 * Each `e` is the JSON string that Rust sent to the `EventCallback`.
 */
class LocalSendMobileModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "LocalSendMobile"
        const val EVENT_NAME = "LocalSendCoreEvent"

        // Top-level `#[uniffi::export] fn get_default_config()` becomes a
        // file-level function in the generated binding (no enclosing object).
        private fun defaultConfig(): CoreConfigInfo = getDefaultConfig()
    }

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @Volatile
    private var core: LocalSendCore? = null

    override fun getName(): String = NAME

    override fun getConstants(): Map<String, Any> = mapOf(
        "EVENT_NAME" to EVENT_NAME,
    )

    @ReactMethod
    fun getEventName(promise: Promise) {
        promise.resolve(EVENT_NAME)
    }

    // ==================== Storage (SAF, no runtime permission required) ====================

    /**
     * Launch the system folder picker (`ACTION_OPEN_DOCUMENT_TREE`) and let the
     * user choose a directory for received files. Resolves with
     * `{uri, displayName}` on success, `null` on cancel.
     */
    @ReactMethod
    fun pickSaveFolder(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity !is MainActivity) {
            // The bridge may be called before the activity is attached (e.g.
            // during early startup). Tell JS to retry.
            promise.reject("ACTIVITY_UNAVAILABLE", "MainActivity not attached yet")
            return
        }
        activity.launchFolderPicker { uri ->
            if (uri == null) {
                promise.resolve(null)
                return@launchFolderPicker
            }
            val displayName = DocumentFile.fromTreeUri(reactContext, Uri.parse(uri))?.name ?: ""
            val map = Arguments.createMap().apply {
                putString("uri", uri)
                putString("displayName", displayName)
            }
            promise.resolve(map)
        }
    }

    /**
     * Returns the currently saved SAF folder, or `null` if the user hasn't
     * picked one yet. Shape: `{uri, displayName}`.
     */
    @ReactMethod
    fun getSaveFolder(promise: Promise) {
        val uri = SAFPreferences.getTreeUri(reactContext)
        if (uri == null) {
            promise.resolve(null)
            return
        }
        val displayName = DocumentFile.fromTreeUri(reactContext, Uri.parse(uri))?.name ?: ""
        val map = Arguments.createMap().apply {
            putString("uri", uri)
            putString("displayName", displayName)
        }
        promise.resolve(map)
    }

    /** Clears the saved SAF folder. Future transfers will fall back to app-private dir. */
    @ReactMethod
    fun clearSaveFolder(promise: Promise) {
        SAFPreferences.clear(reactContext)
        promise.resolve(null)
    }

    /**
     * Try to open the platform Files / Documents app at the saved SAF folder.
     * Returns `true` if an app was launched, `false` otherwise (no folder set,
     * or no file manager handles the intent).
     */
    @ReactMethod
    fun openSaveFolder(promise: Promise) {
        val ok = MainActivity.openSaveFolderInFilesApp(reactContext)
        promise.resolve(ok)
    }

    // ==================== Lifecycle ====================

    @ReactMethod
    fun initialize(config: ReadableMap, promise: Promise) {
        val existing = core
        if (existing != null) {
            promise.resolve(null)
            return
        }

        scope.launch {
            try {
                val built = buildCore(config)
                built.initialize()
                core = built
                promise.resolve(null)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "core error", e)
            } catch (t: Throwable) {
                promise.reject("INITIALIZE_FAILED", t.message ?: "initialize failed", t)
            }
        }
    }

    @ReactMethod
    fun shutdown(promise: Promise) {
        val current = core
        if (current == null) {
            promise.resolve(null)
            return
        }
        scope.launch {
            try {
                current.shutdown()
                core = null
                promise.resolve(null)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "shutdown error", e)
            } catch (t: Throwable) {
                promise.reject("SHUTDOWN_FAILED", t.message ?: "shutdown failed", t)
            }
        }
    }

    override fun invalidate() {
        // Called by RN when the bridge is torn down. Make sure the HTTP server
        // stops so the port is released. runBlocking is fine here — the bridge
        // is being torn down and the IO thread will block briefly.
        val current = core
        if (current != null) {
            runBlocking { runCatching { current.shutdown() } }
            core = null
        }
        scope.coroutineContext[kotlinx.coroutines.Job]?.cancel()
    }

    // ==================== Discovery ====================

    @ReactMethod
    fun startDiscovery(promise: Promise) {
        withCore(promise) { it.discovery().start() }
    }

    @ReactMethod
    fun stopDiscovery(promise: Promise) {
        withCore(promise) { it.discovery().stop() }
    }

    @ReactMethod
    fun getPeers(promise: Promise) {
        scope.launch {
            try {
                val peers = core?.discovery()?.getPeers() ?: emptyList()
                val arr: WritableArray = Arguments.createArray()
                peers.forEach { p -> arr.pushMap(peerToMap(p)) }
                promise.resolve(arr)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "getPeers error", e)
            } catch (t: Throwable) {
                promise.reject("GET_PEERS_FAILED", t.message ?: "getPeers failed", t)
            }
        }
    }

    @ReactMethod
    fun getLocalDevice(promise: Promise) {
        scope.launch {
            try {
                val d = core?.discovery()?.getLocalDevice()
                if (d == null) {
                    promise.resolve(null)
                } else {
                    promise.resolve(localDeviceToMap(d))
                }
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "getLocalDevice error", e)
            } catch (t: Throwable) {
                promise.reject("GET_LOCAL_DEVICE_FAILED", t.message ?: "getLocalDevice failed", t)
            }
        }
    }

    // ==================== HTTP server ====================

    @ReactMethod
    fun startHttpServer(promise: Promise) {
        withCore(promise) { it.startHttpServer() }
    }

    @ReactMethod
    fun stopHttpServer(promise: Promise) {
        withCore(promise) { it.stopHttpServer() }
    }

    // ==================== Transfer ====================

    @ReactMethod
    fun sendFiles(peer: ReadableMap, files: ReadableArray, promise: Promise) {
        scope.launch {
            try {
                val c = core ?: throw IllegalStateException("core not initialized")
                val corePeer = peerFromMap(peer)
                val coreFiles = filesFromArray(files)
                val sessionId = c.transfer().sendFiles(corePeer, coreFiles)
                promise.resolve(sessionId)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "sendFiles error", e)
            } catch (t: Throwable) {
                promise.reject("SEND_FILES_FAILED", t.message ?: "sendFiles failed", t)
            }
        }
    }

    @ReactMethod
    fun cancelTransfer(sessionId: String, promise: Promise) {
        withCore(promise) { it.transfer().cancel(sessionId) }
    }

    @ReactMethod
    fun acceptRequest(requestId: String, promise: Promise) {
        withCore(promise) { it.transfer().acceptRequest(requestId) }
    }

    @ReactMethod
    fun rejectRequest(requestId: String, reason: String?, promise: Promise) {
        withCore(promise) { it.transfer().rejectRequest(requestId, reason) }
    }

    @ReactMethod
    fun getSessions(promise: Promise) {
        scope.launch {
            try {
                val sessions = core?.transfer()?.getAllSessions() ?: emptyList()
                val arr: WritableArray = Arguments.createArray()
                sessions.forEach { s -> arr.pushMap(sessionToMap(s)) }
                promise.resolve(arr)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "getSessions error", e)
            } catch (t: Throwable) {
                promise.reject("GET_SESSIONS_FAILED", t.message ?: "getSessions failed", t)
            }
        }
    }

    // ==================== File picker ====================

    /**
     * Open the system SAF file picker and resolve with the picked files as
     * `{id, path, name, size, mimeType}` entries. The `path` is a real
     * filesystem path (in app cache) so the Rust upload pipeline can stream
     * from it via `tokio::fs::File::open`. Returns `[]` on cancel.
     */
    @ReactMethod
    fun pickFiles(multiple: Boolean, promise: Promise) {
        scope.launch {
            try {
                val c = core ?: throw IllegalStateException("core not initialized")
                val opts = FilePickerOptionsInfo(
                    multiple = multiple,
                    filterNames = emptyList(),
                    filterExtensions = emptyList(),
                )
                val files = c.pickFiles(opts)
                val arr: WritableArray = Arguments.createArray()
                files.forEach { f -> arr.pushMap(selectedFileToMap(f)) }
                promise.resolve(arr)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "pickFiles error", e)
            } catch (t: Throwable) {
                promise.reject("PICK_FILES_FAILED", t.message ?: "pickFiles failed", t)
            }
        }
    }

    // ==================== Internal helpers ====================

    private fun buildCore(config: ReadableMap): LocalSendCore {
        val deviceId = config.optStringOr("deviceId", AndroidPlatformCapabilities.defaultDeviceId(reactContext))
        val deviceName = config.optStringOr("deviceName", AndroidPlatformCapabilities.defaultDeviceName())

        val cfg = defaultConfig().overlayWith(config)

        val caps = AndroidPlatformCapabilities(reactContext, deviceId, deviceName)
        val eventCb = AndroidEventCallback(reactContext)
        val picker = AndroidFilePicker(reactContext)
        val store = AndroidSessionStore(reactContext)

        return LocalSendCore(cfg, caps, eventCb, picker, store)
    }

    private fun <T> withCore(promise: Promise, block: suspend (LocalSendCore) -> T) {
        val current = core
        if (current == null) {
            promise.reject("NOT_INITIALIZED", "LocalSendCore not initialized; call initialize() first")
            return
        }
        scope.launch {
            try {
                block(current)
                // Resolve a value-less success. Use `Unit` (or null) — RN's
                // Promise.resolve(Unit) will surface as null on the JS side.
                promise.resolve(null)
            } catch (e: CoreException) {
                promise.reject(toErrorCode(e), e.message ?: "core error", e)
            } catch (e: HttpServerException) {
                promise.reject(toErrorCode(e), e.message ?: "http server error", e)
            } catch (t: Throwable) {
                promise.reject("CORE_OPERATION_FAILED", t.message ?: "operation failed", t)
            }
        }
    }

    // ==================== JS-friendly mappers ====================

    private fun selectedFileToMap(f: SelectedFileInfo): WritableMap {
        val m = Arguments.createMap()
        m.putString("id", f.id)
        m.putString("path", f.path)
        m.putString("name", f.name)
        m.putDouble("size", f.size.toLong().toDouble())
        m.putString("mimeType", f.mimeType)
        return m
    }

    private fun localDeviceToMap(d: LocalDeviceInfo): WritableMap {
        val m = Arguments.createMap()
        m.putString("id", d.id)
        m.putString("name", d.name)
        m.putString("platform", d.platform)
        m.putString("host", d.host)
        m.putInt("port", d.port.toInt())
        return m
    }

    private fun peerToMap(p: PeerDeviceInfo): WritableMap {
        val m = Arguments.createMap()
        m.putString("id", p.id)
        m.putString("name", p.name)
        m.putString("platform", p.platform)
        m.putString("host", p.host)
        m.putInt("port", p.port.toInt())
        m.putDouble("lastSeen", p.lastSeen.toDouble())
        return m
    }

    private fun peerFromMap(m: ReadableMap): PeerDeviceInfo = PeerDeviceInfo(
        id = m.getString("id") ?: "",
        name = m.getString("name") ?: "",
        platform = m.getString("platform") ?: "android",
        host = m.getString("host") ?: "",
        port = m.optIntOr("port", 53317).toUShort(),
        lastSeen = m.optDoubleOr("lastSeen", 0.0).toLong(),
    )

    private fun filesFromArray(arr: ReadableArray): List<TransferFileInfo> {
        val out = ArrayList<TransferFileInfo>(arr.size())
        for (i in 0 until arr.size()) {
            if (arr.getType(i) != ReadableType.Map) continue
            val m = arr.getMap(i) ?: continue
            out += TransferFileInfo(
                id = m.getString("id") ?: "",
                name = m.getString("name") ?: "",
                size = m.optDoubleOr("size", 0.0).toLong().toULong(),
                mimeType = m.getString("mimeType") ?: "application/octet-stream",
                path = m.getString("path"),
                data = m.getString("data"),
                checksum = m.getString("checksum"),
            )
        }
        return out
    }

    private fun sessionToMap(s: TransferSessionInfo): WritableMap {
        val m = Arguments.createMap()
        m.putString("id", s.id)
        m.putString("status", s.status)
        m.putString("state", s.state)
        m.putString("direction", s.direction)
        m.putString("error", s.error)
        m.putDouble("totalSize", s.totalSize.toLong().toDouble())
        m.putDouble("transferredSize", s.transferredSize.toLong().toDouble())
        m.putDouble("createdAt", s.createdAt.toDouble())
        m.putDouble("updatedAt", s.updatedAt.toDouble())
        m.putMap("peer", peerToMap(s.peer))
        val filesArr: WritableArray = Arguments.createArray()
        s.files.forEach { f ->
            val fm = Arguments.createMap()
            fm.putString("id", f.id)
            fm.putString("name", f.name)
            fm.putDouble("size", f.size.toLong().toDouble())
            fm.putString("mimeType", f.mimeType)
            fm.putString("path", f.path)
            fm.putString("data", f.data)
            fm.putString("checksum", f.checksum)
            filesArr.pushMap(fm)
        }
        m.putArray("files", filesArr)
        return m
    }

    private fun toErrorCode(e: Throwable): String = when (e) {
        is CoreException -> "CORE_ERROR"
        is HttpServerException -> "HTTP_SERVER_ERROR"
        else -> "UNEXPECTED_ERROR"
    }
}

// ==================== ReadableMap helpers ====================

private fun ReadableMap.optStringOr(key: String, fallback: String): String =
    if (hasKey(key) && !isNull(key)) getString(key) ?: fallback else fallback

private fun ReadableMap.optIntOr(key: String, fallback: Int): Int =
    if (hasKey(key) && !isNull(key)) getInt(key) else fallback

private fun ReadableMap.optDoubleOr(key: String, fallback: Double): Double =
    if (hasKey(key) && !isNull(key)) getDouble(key) else fallback

private fun ReadableMap.optBoolOr(key: String, fallback: Boolean): Boolean =
    if (hasKey(key) && !isNull(key)) getBoolean(key) else fallback

/**
 * Apply a JS `ReadableMap` overlay onto a `CoreConfigInfo` baseline. Keys that
 * are missing or null in JS are ignored, so the defaults from
 * `getDefaultConfig()` win for anything not explicitly provided.
 */
private fun CoreConfigInfo.overlayWith(js: ReadableMap): CoreConfigInfo = copy(
    discoveryPort = js.optIntOr("discoveryPort", discoveryPort.toInt()).toUShort(),
    broadcastIntervalMs = js.optDoubleOr("broadcastIntervalMs", broadcastIntervalMs.toDouble()).toLong().toULong(),
    peerTimeoutMs = js.optDoubleOr("peerTimeoutMs", peerTimeoutMs.toDouble()).toLong().toULong(),
    httpPort = js.optIntOr("httpPort", httpPort.toInt()).toUShort(),
    chunkSize = js.optDoubleOr("chunkSize", chunkSize.toLong().toDouble()).toLong().toULong(),
    maxConcurrentTransfers = js.optDoubleOr("maxConcurrentTransfers", maxConcurrentTransfers.toDouble()).toLong().toULong(),
    transferTimeoutMs = js.optDoubleOr("transferTimeoutMs", transferTimeoutMs.toDouble()).toLong().toULong(),
    receivedDirName = js.optStringOr("receivedDirName", receivedDirName),
    maxHistoryCount = js.optDoubleOr("maxHistoryCount", maxHistoryCount.toDouble()).toLong().toULong(),
    requirePairing = js.optBoolOr("requirePairing", requirePairing),
    verifyChecksum = js.optBoolOr("verifyChecksum", verifyChecksum),
)
