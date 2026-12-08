package expo.modules.screenocroverlay

import android.content.Context

// Which way the scanner reads text on screen. AUTO reads lines as usual and only
// looks for top-to-bottom columns when the first pass shows signs of them.
enum class OcrTextDirection(val key: String) {
  AUTO("auto"),
  HORIZONTAL("horizontal"),
  VERTICAL("vertical");

  fun next(): OcrTextDirection =
    when (this) {
      AUTO -> HORIZONTAL
      HORIZONTAL -> VERTICAL
      VERTICAL -> AUTO
    }

  val labelKey: String
    get() = when (this) {
      AUTO -> "textDirectionAuto"
      HORIZONTAL -> "textDirectionHorizontal"
      VERTICAL -> "textDirectionVertical"
    }

  companion object {
    private const val PREFS_NAME = "noeul_screen_ocr_settings"
    private const val PREFS_KEY_DIRECTION = "textDirection"

    fun fromKey(key: String?): OcrTextDirection =
      values().firstOrNull { it.key == key } ?: AUTO

    fun load(context: Context): OcrTextDirection =
      fromKey(
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .getString(PREFS_KEY_DIRECTION, null)
      )

    fun save(context: Context, direction: OcrTextDirection) {
      context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(PREFS_KEY_DIRECTION, direction.key)
        .apply()
    }
  }
}
