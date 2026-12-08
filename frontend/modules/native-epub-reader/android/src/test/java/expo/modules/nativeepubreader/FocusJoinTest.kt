package expo.modules.nativeepubreader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FocusJoinTest {
  private fun ends(text: String) = endsMidSentence(text, text.length)

  @Test
  fun aParagraphEndingOnACommaDashOrColonEndsMidSentence() {
    assertTrue(ends("Observing his second daughter employed in trimming a hat, he suddenly addressed her with,—"))
    assertTrue(ends("Once upon a time there were four little Rabbits, and their names were—"))
    assertTrue(ends("These were the verses the White Rabbit read:"))
    assertTrue(ends("“My dear friend,"))
    assertTrue(ends("“Unimportant, of course, I meant,” the King hastily said, and went on to himself in an undertone,"))
    assertTrue(ends("他说，"))
  }

  @Test
  fun closingQuotesAfterTheMarkAreSkipped() {
    assertTrue(ends("“Well,” "))
    assertTrue(ends("(and then,)"))
  }

  @Test
  fun aFinishedSentenceDoesNotJoin() {
    assertFalse(ends("Alice was beginning to get very tired."))
    assertFalse(ends("“Who are you?”"))
    assertFalse(ends("Chapter One"))
    assertFalse(ends("他走了。"))
    assertFalse(ends(""))
  }

  @Test
  fun onlyTheTextBeforeTheEndCounts() {
    assertTrue(endsMidSentence("one, two.", 4))
    assertFalse(endsMidSentence("one, two.", 9))
  }

  @Test
  fun atMostThreeSentencesJoinIntoOneStep() {
    assertEquals(
      listOf(true, true, false, true, true, false, false),
      capFocusJoins(listOf(true, true, true, true, true, false, false))
    )
    assertEquals(listOf(false, true, false), capFocusJoins(listOf(false, true, false)))
  }
}
