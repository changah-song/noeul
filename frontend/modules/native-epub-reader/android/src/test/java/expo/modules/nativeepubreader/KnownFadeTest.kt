package expo.modules.nativeepubreader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class KnownFadeTest {
  @Test
  fun progressRunsOverTheFadeAndStays() {
    assertEquals(0f, KnownFade.progress(0), 0f)
    assertEquals(0.5f, KnownFade.progress((KnownFade.FADE_MS / 2).toLong()), 0.01f)
    assertEquals(1f, KnownFade.progress(KnownFade.FADE_MS.toLong()), 0f)
    assertEquals(1f, KnownFade.progress(60_000), 0f)
    assertEquals(0f, KnownFade.progress(-50), 0f)
  }

  @Test
  fun theColourStartsWhereTheTapLeftItAndEndsAtTheInk() {
    assertEquals(0.6f, KnownFade.inkAmount(0.6f, 0f), 0.0001f)
    assertEquals(1f, KnownFade.inkAmount(0.6f, 1f), 0.0001f)
    assertEquals(0f, KnownFade.inkAmount(0f, 0f), 0.0001f)
    var last = -1f
    for (step in 0..10) {
      val amount = KnownFade.inkAmount(0.3f, step / 10f)
      assertTrue(amount >= last)
      last = amount
    }
  }

  @Test
  fun sparksOnlyWhileTheFadeRuns() {
    val seed = KnownFade.seed("소문")
    assertTrue(KnownFade.sparks(0f, 100f, 50f, seed, 0f, 1f).isEmpty())
    assertTrue(KnownFade.sparks(0f, 100f, 50f, seed, 1f, 1f).isEmpty())
    assertTrue(KnownFade.sparks(0f, 100f, 50f, seed, 0.5f, 1f).isNotEmpty())
  }

  @Test
  fun sparksRiseFromTheWordAndStayOverIt() {
    val dp = 3f
    val sparks = KnownFade.sparks(40f, 160f, 100f, KnownFade.seed("学习"), 0.6f, dp)
    assertTrue(sparks.size in KnownFade.MIN_SPARKS..KnownFade.MAX_SPARKS)
    sparks.forEach { spark ->
      assertTrue("rises: ${spark.y}", spark.y < 100f)
      assertTrue("over the word: ${spark.x}", spark.x in (40f - 2 * dp)..(160f + 2 * dp))
      assertTrue(spark.alpha in 0f..1f)
    }
  }

  @Test
  fun aShortWordStillGetsAFewSparksAndALongOneNotTooMany() {
    val early = 0.35f
    val short = KnownFade.sparks(0f, 5f, 0f, 1, early, 1f)
    val long = KnownFade.sparks(0f, 5000f, 0f, 1, early, 1f)
    assertTrue(short.size <= KnownFade.MIN_SPARKS)
    assertTrue(long.size <= KnownFade.MAX_SPARKS)
  }
}
