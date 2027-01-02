package expo.modules.nativeepubreader

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.fonts.Font
import android.graphics.fonts.FontFamily
import android.os.Build
import android.util.Log
import java.io.File

// The font the reader picked for the book's language (services/readerFonts.js),
// in place of the phone's serif. Letters it doesn't have come from the phone's
// own fonts.
class ReaderFont(val key: String, val typeface: Typeface) {
  // Fonts leave very different room above and below their letters. Lines are
  // spaced as the phone's serif would space them, so picking a font changes
  // the letters and not the spacing the reader chose.
  val lineRatio: Float = naturalLineHeight(Typeface.SERIF) / naturalLineHeight(typeface)

  companion object {
    private const val TAG = "ReaderFont"
    private val cache = HashMap<String, ReaderFont>()

    // `spec` holds `id` and the font's files: `regular`, and when it has them
    // `bold`, `italic` and `boldItalic`. A missing style is drawn from the
    // others, and a bold that is the same file as the regular is a font with
    // every weight in one file. `id` "sans" alone is the phone's sans.
    // Null, or a font that can't be read, is the phone's serif.
    fun from(spec: Map<String, Any?>?): ReaderFont? {
      val id = spec?.get("id") as? String ?: return null
      val paths = listOf("regular", "bold", "italic", "boldItalic").map { name ->
        (spec[name] as? String)?.removePrefix("file://")?.takeIf { it.isNotBlank() }
      }
      val key = "$id|${paths.joinToString("|")}"
      cache[key]?.let { return it }
      val typeface = try {
        if (paths[0] == null) {
          if (id == "sans") Typeface.SANS_SERIF else null
        } else {
          load(paths[0]!!, paths[1], paths[2], paths[3])
        }
      } catch (error: Exception) {
        Log.w(TAG, "could not read font $id", error)
        null
      } ?: return null
      return ReaderFont(key, typeface).also { cache[key] = it }
    }

    private fun load(regular: String, bold: String?, italic: String?, boldItalic: String?): Typeface? {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        return if (File(regular).exists()) Typeface.createFromFile(regular) else null
      }
      val family = FontFamily.Builder(font(regular, 400, false, regular == bold))
      if (bold != null) family.addFont(font(bold, 700, false, regular == bold))
      if (italic != null) family.addFont(font(italic, 400, true, italic == boldItalic))
      if (boldItalic != null) family.addFont(font(boldItalic, 700, true, italic == boldItalic))
      return Typeface.CustomFallbackBuilder(family.build()).setSystemFallback("serif").build()
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private fun font(path: String, weight: Int, italic: Boolean, everyWeight: Boolean): Font =
      Font.Builder(File(path))
        .setWeight(weight)
        .setSlant(if (italic) 1 else 0)
        .apply { if (everyWeight) setFontVariationSettings("'wght' $weight") }
        .build()

    private fun naturalLineHeight(typeface: Typeface): Float {
      val metrics = Paint().apply {
        textSize = 100f
        this.typeface = typeface
      }.fontMetrics
      return (metrics.descent - metrics.ascent).coerceAtLeast(1f)
    }
  }
}
