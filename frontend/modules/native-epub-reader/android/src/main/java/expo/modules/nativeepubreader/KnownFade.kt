package expo.modules.nativeepubreader

import kotlin.math.max
import kotlin.math.min

// A word the reader just marked "I know this word" (from the lookup panel):
// its level colour settles the rest of the way back to the ink over
// FADE_MS, while a few pixel sparks in that colour lift off the word and fade,
// as if the colour left it. After that it is drawn as plain text. Paint only.
// Mirrored by ReaderKnownFade in ios/ReaderPageView.swift.
//
// Pure, so the timing and the sparks are unit tested.
object KnownFade {
  const val FADE_MS = 700f
  // How far (dp) a spark rises, plus up to RISE_EXTRA_DP more for some.
  const val RISE_DP = 12f
  const val RISE_EXTRA_DP = 8f
  // One spark per this much (dp) of the word's width, within these bounds.
  const val SPARK_SPACING_DP = 10f
  const val MIN_SPARKS = 3
  const val MAX_SPARKS = 7
  // Sparks start at different times, up to this share of the fade.
  const val SPARK_STAGGER = 0.3f

  data class Spark(val x: Float, val y: Float, val alpha: Float)

  // The fade's progress: 0 when marked, 1 once settled (and after).
  fun progress(elapsedMs: Long): Float = (elapsedMs / FADE_MS).coerceIn(0f, 1f)

  private fun easeOut(t: Float): Float {
    val u = 1f - t.coerceIn(0f, 1f)
    return 1f - u * u * u
  }

  // How far the word's colour has gone back toward the ink (0 none, 1 all),
  // starting from where a tap already settled it.
  fun inkAmount(tapSettle: Float, progress: Float): Float {
    val start = tapSettle.coerceIn(0f, 1f)
    return start + (1f - start) * easeOut(progress)
  }

  // Fixed pseudo-random 0..1 for a spark.
  private fun hash(a: Int, b: Int): Float = (((a * 73856093) xor (b * 19349663)) and 0xffff) / 65535f

  // A word's term, as a seed for its sparks (stable across frames).
  fun seed(term: String?): Int = term?.hashCode() ?: 0

  // The sparks over a word spanning [left, right] on one line, whose glyphs'
  // middle is at `middleY`, at `progress`. `dp` converts dp to px.
  fun sparks(left: Float, right: Float, middleY: Float, seed: Int, progress: Float, dp: Float): List<Spark> {
    if (progress <= 0f || progress >= 1f) return emptyList()
    val width = max(0f, right - left)
    val count = min(MAX_SPARKS, max(MIN_SPARKS, (width / (SPARK_SPACING_DP * dp)).toInt()))
    val out = ArrayList<Spark>(count)
    for (i in 0 until count) {
      val start = hash(i + 1, seed) * SPARK_STAGGER
      val t = (progress - start) / (1f - start)
      if (t <= 0f || t >= 1f) continue
      val jitter = (hash(seed, i + 7) - 0.5f) * 4f * dp
      val x = left + width * (i + 0.5f) / count + jitter
      val rise = (RISE_DP + RISE_EXTRA_DP * hash(seed, i + 13)) * dp * easeOut(t)
      // In fast, out slowly.
      val alpha = if (t < 0.15f) t / 0.15f else 1f - (t - 0.15f) / 0.85f
      out.add(Spark(x, middleY - rise, alpha.coerceIn(0f, 1f)))
    }
    return out
  }
}
