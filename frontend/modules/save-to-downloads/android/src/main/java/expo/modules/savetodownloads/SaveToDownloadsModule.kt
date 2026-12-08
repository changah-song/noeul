package expo.modules.savetodownloads

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

// Copies a file the app made (a worksheet PDF) into the phone's Downloads
// folder, where the Files app and every PDF viewer find it. Android 10 and
// later let an app add to Downloads through MediaStore without asking for
// any permission; older phones get null and the app shares the file instead.
class SaveToDownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SaveToDownloads")

    // Resolves to the saved file's display name (Android may add " (1)" when
    // the name is taken), or null when this phone can't save this way.
    AsyncFunction("saveAsync") { sourceUri: String, displayName: String, mimeType: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        return@AsyncFunction null
      }
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val source = Uri.parse(sourceUri).path?.let(::File)
      if (source == null || !source.isFile) {
        throw IllegalArgumentException("Nothing to save at $sourceUri")
      }
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, displayName)
        put(MediaStore.Downloads.MIME_TYPE, mimeType)
        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val target = resolver.insert(collection, values)
        ?: throw IllegalStateException("Downloads refused the file")
      try {
        resolver.openOutputStream(target)?.use { out ->
          source.inputStream().use { input -> input.copyTo(out) }
        } ?: throw IllegalStateException("Could not open the new file")
        resolver.update(target, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      } catch (error: Exception) {
        resolver.delete(target, null, null)
        throw error
      }
      resolver.query(target, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else displayName
      } ?: displayName
    }
  }
}
