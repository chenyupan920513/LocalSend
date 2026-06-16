package com.localsend.app.bridge

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import androidx.documentfile.provider.DocumentFile
import com.localsend.app.MainActivity
import uniffi.core_adapter.FilePicker
import uniffi.core_adapter.FilePickerOptionsInfo
import uniffi.core_adapter.SelectedFileInfo
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/**
 * Implements the UniFFI `FilePicker` callback interface for Android.
 *
 * - `pickFiles` runs the system SAF file picker (`ACTION_OPEN_DOCUMENT` via
 *   `OpenMultipleDocuments`). For each picked `content://` URI we copy the
 *   bytes to a temp file under `context.cacheDir/picker/` and return that
 *   real filesystem path. Rust's upload pipeline uses `tokio::fs::File::open`
 *   which can't read `content://` URIs directly, so the temp-file indirection
 *   is required. The `id` we hand back doubles as the cache filename and the
 *   key for later cleanup.
 * - `saveFile` performs a plain `File` copy — used by the `core.save_file`
 *   helper for outbound transfers.
 * - `readFileChunk` opens the file with `RandomAccessFile` for real paths and
 *   uses `ContentResolver.openInputStream().skip(offset)` for `content://`
 *   URIs. The `fileId` is treated as the path string in both cases.
 * - `saveReceivedFile` is the SAF entry point: the core streams a temp file in
 *   app-private storage, then we hand it off to the user-chosen folder (if
 *   any) via `DocumentFile.fromTreeUri().createFile()`. If the user never
 *   picked a folder, we copy into the app-private `Downloads/LocalSend/`.
 */
class AndroidFilePicker(
    private val context: Context,
) : FilePicker {

    private val pickerCacheDir: File by lazy {
        File(context.cacheDir, "picker").apply { mkdirs() }
    }

    override fun pickFiles(options: FilePickerOptionsInfo): List<SelectedFileInfo> {
        val activity = MainActivity.get()
        if (activity == null) {
            android.util.Log.w(TAG, "pickFiles: MainActivity not attached, returning empty")
            return emptyList()
        }
        val wantMultiple = options.multiple
        // The picker UI is async; the UniFFI trait method is sync. Block the
        // worker thread on the future. Time out after 10 minutes to avoid a
        // stuck FFI call if the user backgrounds the app and the activity is
        // destroyed before the result comes back.
        val future = CompletableFuture<List<Uri>>()
        activity.launchFilePicker { uris -> future.complete(uris) }
        val uris = try {
            future.get(10, TimeUnit.MINUTES)
        } catch (e: Exception) {
            android.util.Log.e(TAG, "pickFiles: picker timeout/cancel: ${e.message}", e)
            emptyList()
        }
        if (uris.isEmpty()) return emptyList()

        val results = ArrayList<SelectedFileInfo>(uris.size)
        uris.forEachIndexed { index, uri ->
            if (!wantMultiple && index > 0) return@forEachIndexed
            val picked = copyUriToCache(uri) ?: return@forEachIndexed
            results += picked
        }
        return results
    }

    private fun copyUriToCache(uri: Uri): SelectedFileInfo? {
        val cr = context.contentResolver
        val name = queryDisplayName(uri)
        val size = querySize(uri)
        val mime = cr.getType(uri) ?: "application/octet-stream"
        val id = UUID.randomUUID().toString()
        val tmp = File(pickerCacheDir, id)
        return try {
            cr.openInputStream(uri)?.use { input ->
                tmp.outputStream().use { output -> input.copyTo(output) }
            } ?: run {
                android.util.Log.w(TAG, "openInputStream returned null for $uri")
                return null
            }
            SelectedFileInfo(
                id = id,
                path = tmp.absolutePath,
                name = name,
                size = size,
                mimeType = mime,
            )
        } catch (e: Exception) {
            android.util.Log.e(TAG, "copyUriToCache failed for $uri: ${e.message}", e)
            tmp.delete()
            null
        }
    }

    private fun queryDisplayName(uri: Uri): String {
        return try {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) cursor.getString(idx) else null
                } else null
            } ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        } catch (e: Exception) {
            android.util.Log.w(TAG, "queryDisplayName failed: ${e.message}")
            uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        }
    }

    private fun querySize(uri: Uri): ULong {
        return try {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.SIZE),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (idx >= 0 && !cursor.isNull(idx)) cursor.getLong(idx).toULong() else 0UL
                } else 0UL
            } ?: 0UL
        } catch (e: Exception) {
            android.util.Log.w(TAG, "querySize failed: ${e.message}")
            0UL
        }
    }

    override fun saveFile(filePath: String, dest: String): Boolean {
        return try {
            val src = File(filePath)
            val dst = File(dest)
            dst.parentFile?.mkdirs()
            src.inputStream().use { input ->
                dst.outputStream().use { output -> input.copyTo(output) }
            }
            true
        } catch (e: Exception) {
            android.util.Log.e(TAG, "saveFile failed: ${e.message}", e)
            false
        }
    }

    override fun readFileChunk(fileId: String, offset: ULong, length: ULong): ByteArray {
        val len = length.toInt()
        if (len <= 0) return ByteArray(0)
        val buf = ByteArray(len)
        return try {
            if (fileId.startsWith("content://")) {
                val uri = Uri.parse(fileId)
                context.contentResolver.openInputStream(uri)?.use { input ->
                    var skipped = 0L
                    while (skipped < offset.toLong()) {
                        val n = input.skip(offset.toLong() - skipped)
                        if (n <= 0) break
                        skipped += n
                    }
                    var read = 0
                    while (read < len) {
                        val n = input.read(buf, read, len - read)
                        if (n < 0) break
                        read += n
                    }
                    if (read < len) {
                        // Hit EOF mid-read; zero-pad the tail.
                        for (i in read until len) buf[i] = 0
                    }
                } ?: run {
                    android.util.Log.w(TAG, "readFileChunk: openInputStream null for $fileId")
                    return ByteArray(0)
                }
            } else {
                RandomAccessFile(File(fileId), "r").use { raf ->
                    raf.seek(offset.toLong())
                    raf.readFully(buf)
                }
            }
            buf
        } catch (e: Exception) {
            android.util.Log.e(TAG, "readFileChunk failed for $fileId @${offset}: ${e.message}", e)
            ByteArray(0)
        }
    }

    override fun saveReceivedFile(srcPath: String, name: String, mimeType: String): String {
        val src = File(srcPath)
        if (!src.exists()) {
            android.util.Log.e(TAG, "saveReceivedFile: source not found: $srcPath")
            return srcPath
        }

        val treeUriString = SAFPreferences.getTreeUri(context)
        return if (treeUriString != null) {
            writeToSafTree(src, Uri.parse(treeUriString), name, mimeType)
        } else {
            writeToFallback(src, name)
        }
    }

    private fun writeToSafTree(
        src: File,
        treeUri: Uri,
        name: String,
        mimeType: String,
    ): String {
        val tree = DocumentFile.fromTreeUri(context, treeUri)
        if (tree == null || !tree.canWrite()) {
            android.util.Log.w(TAG, "SAF tree not writable, falling back to private dir")
            return writeToFallback(src, name)
        }
        // Delete any pre-existing file with the same name so the new transfer
        // doesn't surface a stale "<filename> (1)" copy.
        tree.findFile(name)?.delete()

        val newDoc = tree.createFile(mimeType.ifBlank { "application/octet-stream" }, name)
        if (newDoc == null) {
            android.util.Log.w(TAG, "createFile returned null, falling back to private dir")
            return writeToFallback(src, name)
        }

        return try {
            context.contentResolver.openOutputStream(newDoc.uri, "w")?.use { out ->
                src.inputStream().use { input -> input.copyTo(out) }
            } ?: run {
                android.util.Log.w(TAG, "openOutputStream returned null, falling back")
                writeToFallback(src, name)
            }
            // Best-effort cleanup of the temp file in app-private storage.
            src.delete()
            newDoc.uri.toString()
        } catch (e: Exception) {
            android.util.Log.e(TAG, "SAF write failed for $name: ${e.message}", e)
            // Return original srcPath so the data is at least preserved on disk
            // even if the SAF destination is unreachable (SD card removed, tree
            // URI revoked, etc.).
            src.absolutePath
        }
    }

    private fun writeToFallback(src: File, name: String): String {
        val privateDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: context.filesDir
        val destDir = File(privateDir, "LocalSend").apply { mkdirs() }
        val dest = File(destDir, name)
        return try {
            if (dest.exists()) dest.delete()
            src.copyTo(dest, overwrite = true)
            src.delete()
            dest.absolutePath
        } catch (e: Exception) {
            android.util.Log.e(TAG, "Fallback write failed: ${e.message}", e)
            src.absolutePath
        }
    }

    companion object {
        private const val TAG = "AndroidFilePicker"
    }
}

/**
 * SharedPreferences-backed persistence for the SAF tree URI the user picked.
 * Kept as a tiny object so both `MainActivity` (writer) and `AndroidFilePicker`
 * (reader) share the same key + name without duplicating constants.
 */
object SAFPreferences {
    const val PREFS_NAME = "localsend_saf"
    const val KEY_TREE_URI = "saf_tree_uri"

    fun getTreeUri(context: Context): String? {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_TREE_URI, null)
    }

    fun setTreeUri(context: Context, uri: String?) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().apply {
            if (uri == null) remove(KEY_TREE_URI) else putString(KEY_TREE_URI, uri)
        }.apply()
    }

    fun clear(context: Context) {
        setTreeUri(context, null)
    }
}
