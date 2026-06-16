package com.localsend.app.bridge

import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.Settings
import uniffi.core_adapter.PlatformCapabilities
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.UUID

/**
 * Implements the UniFFI `PlatformCapabilities` callback interface for Android.
 *
 * Device id / name are injected from JS at `initialize()` time. The download dir
 * (used as a fallback display path; actual file placement is decided by the
 * FilePicker via SAF) is `Context.getExternalFilesDir(DIRECTORY_DOWNLOADS)`.
 * The app-data dir is `Context.filesDir`. Local IP is the first non-loopback
 * IPv4 from `NetworkInterface`.
 */
class AndroidPlatformCapabilities(
    private val context: Context,
    private val deviceId: String,
    private val deviceName: String,
) : PlatformCapabilities {

    override fun getDownloadDir(): String {
        // Always app-private external storage. No runtime permission needed.
        // This path is the *fallback* — when the user has picked a SAF folder
        // via `pickSaveFolder`, the file picker writes there instead and
        // ignores this value. We still return a valid path so discovery /
        // settings UI has something to show.
        val privateDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: context.filesDir
        return File(privateDir, "LocalSend").apply { mkdirs() }.absolutePath
    }

    override fun getAppDataDir(): String = context.filesDir.absolutePath

    override fun getDeviceId(): String = deviceId

    override fun getDeviceName(): String = deviceName

    override fun getLocalIp(): String = findLocalIp() ?: "0.0.0.0"

    override fun getPlatform(): String = "android"

    companion object {
        /** Default device id if JS doesn't supply one — ANDROID_ID, falling back to a random UUID. */
        fun defaultDeviceId(context: Context): String {
            return Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ANDROID_ID,
            ) ?: UUID.randomUUID().toString()
        }

        fun defaultDeviceName(): String = Build.MODEL ?: "Android Device"

        private fun findLocalIp(): String? {
            return try {
                val interfaces = NetworkInterface.getNetworkInterfaces()
                while (interfaces.hasMoreElements()) {
                    val iface = interfaces.nextElement()
                    if (iface.isLoopback || !iface.isUp) continue
                    val addresses = iface.inetAddresses
                    while (addresses.hasMoreElements()) {
                        val addr = addresses.nextElement()
                        if (addr is Inet4Address && !addr.isLoopbackAddress) {
                            return addr.hostAddress
                        }
                    }
                }
                null
            } catch (e: Exception) {
                null
            }
        }
    }
}
