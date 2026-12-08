package expo.modules.screenocroverlay

import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions

/**
 * Picks the ML Kit script recognizer that matches the learner's target language.
 * Each bundled recognizer reads its own script plus Latin, and no single one reads
 * both Korean and Chinese, so the choice has to follow the profile target language.
 * English uses the Korean recognizer too: it reads Latin as well as the plain Latin
 * one, and a Korean speaker's screen often mixes both. Anything we don't recognize
 * (or a null) falls back to Korean, the original default.
 */
object OcrRecognizers {
  /** Canonical language key ("ko" | "zh" | "en") for a raw target-language string. */
  fun normalizeLanguage(language: String?): String {
    val raw = language?.trim()?.lowercase() ?: ""
    return when {
      raw.startsWith("zh") -> "zh"
      raw.startsWith("en") -> "en"
      else -> "ko"
    }
  }

  /** Whether text in this language can run in top-to-bottom columns. */
  fun readsVertical(language: String?): Boolean = normalizeLanguage(language) != "en"

  fun create(language: String?): TextRecognizer {
    val options = when (normalizeLanguage(language)) {
      "zh" -> ChineseTextRecognizerOptions.Builder().build()
      else -> KoreanTextRecognizerOptions.Builder().build()
    }
    return TextRecognition.getClient(options)
  }
}
