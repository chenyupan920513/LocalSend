package com.localsend.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log

import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.documentfile.provider.DocumentFile

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.localsend.app.bridge.SAFPreferences

class MainActivity : ReactActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun getMainComponentName(): String = "main"

    override fun createReactActivityDelegate(): ReactActivityDelegate {
        return DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
    }

    override fun invokeDefaultOnBackPressed() {
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
            if (!moveTaskToBack(false)) {
                super.invokeDefaultOnBackPressed()
            }
            return
        }
        super.invokeDefaultOnBackPressed()
    }

    // ==================== SAF folder picker ====================

    private val folderPickerLauncher: ActivityResultLauncher<Uri?> =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
            val handler = pendingFolderPickerHandler
            pendingFolderPickerHandler = null
            if (uri == null) {
                handler?.invoke(null)
                return@registerForActivityResult
            }
            try {
                contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                )
            } catch (e: SecurityException) {
                // takePersistableUriPermission can throw on some OEM ROMs if the
                // user revoked the permission between picker and callback.
                Log.w(TAG, "takePersistableUriPermission failed: ${e.message}")
            }
            SAFPreferences.setTreeUri(applicationContext, uri.toString())
            val displayName = DocumentFile.fromTreeUri(applicationContext, uri)?.name ?: uri.lastPathSegment
            emitFolderPicked(uri.toString(), displayName)
            handler?.invoke(uri.toString())
        }

    // ==================== SAF file picker (OpenMultipleDocuments) ====================
    //
    // The picker UI is async (ActivityResultLauncher), but the UniFFI
    // FilePicker trait method is sync. The adapter blocks the calling thread
    // on the CompletableFuture — fine because FFI calls arrive on a worker
    // thread, not the UI thread.

    private val filePickerLauncher: ActivityResultLauncher<Array<String>> =
        registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            val handler = pendingFilePickerHandler
            pendingFilePickerHandler = null
            val list = uris ?: emptyList()
            if (list.isEmpty()) {
                handler?.invoke(emptyList())
                return@registerForActivityResult
            }
            // Take persistable read permission for each picked URI so the
            // file remains readable across process restarts within the
            // permission's lifetime. The actual temp-file copy in
            // AndroidFilePicker happens right after this returns.
            val persisted = list.filter { uri ->
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION,
                    )
                    true
                } catch (e: SecurityException) {
                    Log.w(TAG, "takePersistableUriPermission failed for $uri: ${e.message}")
                    false
                }
            }
            handler?.invoke(persisted)
        }

    /**
     * Launches the system file picker. The result is delivered to [handler]
     * (a list of content:// URIs, empty on cancel). Uses
     * `OpenMultipleDocuments` unconditionally — for `multiple=false` callers,
     * the platform UI still allows multi-select, but most pickers surface
     * single-tap selection as well. The caller can truncate to one if needed.
     */
    fun launchFilePicker(handler: (List<Uri>) -> Unit) {
        if (pendingFilePickerHandler != null) {
            // Resolve any previous in-flight request as cancelled.
            pendingFilePickerHandler?.invoke(emptyList())
        }
        pendingFilePickerHandler = handler
        try {
            filePickerLauncher.launch(arrayOf("*/*"))
        } catch (e: Exception) {
            pendingFilePickerHandler = null
            Log.e(TAG, "launchFilePicker failed: ${e.message}", e)
            handler(emptyList())
        }
    }

    /**
     * Launches the system folder picker. The result is delivered to [handler]
     * (a string URI on success, null on cancel) and to JS via the
     * `LocalSendSafFolderPicked` event.
     */
    fun launchFolderPicker(handler: ((String?) -> Unit)?) {
        if (pendingFolderPickerHandler != null) {
            // A picker is already in flight; resolve the previous handler as
            // cancelled before starting a new one.
            pendingFolderPickerHandler?.invoke(null)
        }
        pendingFolderPickerHandler = handler
        try {
            folderPickerLauncher.launch(null)
        } catch (e: Exception) {
            pendingFolderPickerHandler = null
            Log.e(TAG, "launchFolderPicker failed: ${e.message}", e)
            handler?.invoke(null)
        }
    }

    private fun emitFolderPicked(uri: String, displayName: String?) {
        val reactContext = reactInstanceManager?.currentReactContext ?: return
        val map = com.facebook.react.bridge.Arguments.createMap().apply {
            putString("uri", uri)
            putString("displayName", displayName ?: "")
        }
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(SAF_FOLDER_PICKED_EVENT, map)
    }

    companion object {
        private const val TAG = "MainActivity"
        const val SAF_FOLDER_PICKED_EVENT = "LocalSendSafFolderPicked"

        // Held as a weak ApplicationContext-style reference via the activity
        // instance; cleared in onDestroy so we don't leak the activity.
        @Volatile
        private var instance: MainActivity? = null

        @Volatile
        private var pendingFolderPickerHandler: ((String?) -> Unit)? = null

        @Volatile
        private var pendingFilePickerHandler: ((List<Uri>) -> Unit)? = null

        fun get(): MainActivity? = instance

        /**
         * Try to open the platform Files / Documents app and navigate to the
         * currently saved SAF tree. Returns false if no tree is saved or no
         * file manager is available to handle the intent.
         */
        fun openSaveFolderInFilesApp(reactContext: ReactApplicationContext): Boolean {
            val treeUri = SAFPreferences.getTreeUri(reactContext) ?: return false
            val uri = Uri.parse(treeUri)
            return try {
                val treeDocId = android.provider.DocumentsContract.getTreeDocumentId(uri)
                val docUri = android.provider.DocumentsContract
                    .buildDocumentUriUsingTree(uri, treeDocId)
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(docUri, android.provider.DocumentsContract.Document.MIME_TYPE_DIR)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(intent)
                true
            } catch (e: Exception) {
                Log.w(TAG, "openSaveFolderInFilesApp failed: ${e.message}")
                false
            }
        }
    }
}
