package expo.modules.nowplaying

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.media.MediaMetadata
import android.util.Log
import java.io.File
import kotlin.math.roundToInt

/** A song's cover as a small picture file, and the colour it has most of. */
internal data class SongArt(val uri: String, val color: String)

internal object SongArtMaker {
  private const val SIZE = 160
  private const val SAMPLE = 24

  fun bitmap(metadata: MediaMetadata): Bitmap? =
    metadata.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
      ?: metadata.getBitmap(MediaMetadata.METADATA_KEY_ART)
      ?: metadata.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)

  /** Only the song on now is kept; the one before it is removed. */
  fun make(context: Context, source: Bitmap, key: String): SongArt? = try {
    // A hardware bitmap's pixels can't be read.
    val readable =
      if (source.config == Bitmap.Config.HARDWARE) source.copy(Bitmap.Config.ARGB_8888, false) else source
    val side = minOf(readable.width, readable.height)
    val square = Bitmap.createBitmap(readable, (readable.width - side) / 2, (readable.height - side) / 2, side, side)
    val small = Bitmap.createScaledBitmap(square, SIZE, SIZE, true)
    val folder = File(context.cacheDir, "now-playing").apply { mkdirs() }
    val file = File(folder, "${Integer.toHexString(key.hashCode())}.jpg")
    file.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 88, it) }
    folder.listFiles()?.forEach { if (it != file) it.delete() }
    SongArt("file://${file.absolutePath}", mainColor(Bitmap.createScaledBitmap(small, SAMPLE, SAMPLE, true)))
  } catch (error: Exception) {
    Log.w("NoeulNowPlaying", "No cover", error)
    null
  }

  // The average, with colourful pixels counting for more than grey ones, so a
  // black cover with a red mark comes out dark red rather than grey.
  private fun mainColor(bitmap: Bitmap): String {
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    val hsv = FloatArray(3)
    var total = 0.0
    var red = 0.0
    var green = 0.0
    var blue = 0.0
    for (pixel in pixels) {
      Color.colorToHSV(pixel, hsv)
      val weight = 0.05 + hsv[1] * hsv[2]
      total += weight
      red += Color.red(pixel) * weight
      green += Color.green(pixel) * weight
      blue += Color.blue(pixel) * weight
    }
    fun part(sum: Double) = (sum / total).roundToInt().coerceIn(0, 255)
    return String.format("#%02x%02x%02x", part(red), part(green), part(blue))
  }
}
