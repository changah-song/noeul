package expo.modules.savedwordsnotification

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DayWordsTest {
  private val day = 100L
  private fun word(id: Long, due: Long = 0) = SavedWord(id, "w$id", "m$id", due)
  private fun start(count: Int) = DayWords().withWords("a", (1L..count).map { word(it) }, day)
  private fun DayWords.ids() = today.map { it.id }

  @Test fun picksFiveInOrder() {
    val s = start(8)
    assertEquals(listOf(1L, 2L, 3L, 4L, 5L), s.ids())
    assertEquals(1L, s.currentId)
    assertEquals(1, s.position)
  }

  @Test fun onlyWordsThatAreDue() {
    val s = DayWords().withWords("a", listOf(word(1, day), word(2, day + 1)), day)
    assertEquals(listOf(1L), s.ids())
    assertEquals(listOf(1L, 2L).sorted(), s.onDay(day + 1).ids().sorted())
  }

  @Test fun nothingDueShowsNothing() {
    val s = DayWords().withWords("a", emptyList(), day)
    assertNull(s.current)
    assertFalse(s.finished)
  }

  @Test fun answeringMovesOnAndFinishes() {
    var s = start(5)
    (1L..5L).forEach { s = s.answer(it, true) }
    assertTrue(s.finished)
    assertNull(s.current)
    assertTrue(s.queue.isEmpty())
  }

  @Test fun turnsSkipAnsweredWordsAndComeRound() {
    var s = start(3).answer(2, true)
    s = s.next()
    assertEquals(3L, s.currentId)
    assertEquals(1L, s.next().currentId)
  }

  @Test fun aSecondTapOnTheSameWordCountsOnce() {
    val s = start(5).answer(1, true)
    assertEquals(s, s.answer(1, false))
  }

  @Test fun unknownWordsReturnFirstTomorrow() {
    val s = start(8).answer(4, false)
    assertEquals(4L, s.onDay(day + 1).ids().first())
  }

  @Test fun wordsLeftUnansweredWaitBehindOthers() {
    val next = start(8).onDay(day + 1)
    assertEquals(listOf(6L, 7L, 8L, 1L, 2L), next.ids())
    // Also after the app hands the same list over again.
    assertEquals(next.ids(), next.withWords("a", (1L..8L).map { word(it) }, day + 1).ids())
  }

  @Test fun handingOverTheListAgainKeepsTodaysWordsAndAnswers() {
    val s = start(8).answer(1, true).next()
    // The app stored the answer, so word 1 is no longer due.
    val again = s.withWords("a", listOf(word(1, day + 3)) + (2L..8L).map { word(it) }, day)
    assertEquals(s.ids(), again.ids())
    assertEquals(s.currentId, again.currentId)
  }

  @Test fun aWordReviewedOrDeletedInTheAppIsReplaced() {
    val again = start(8).withWords("a", listOf(word(1, day + 3)) + (3L..8L).map { word(it) }, day)
    assertEquals(listOf(3L, 4L, 5L, 6L, 7L), again.ids())
  }

  @Test fun anotherAccountStartsOver() {
    val other = start(5).answer(1, true).withWords("b", listOf(word(9)), day)
    assertEquals(listOf(9L), other.ids())
    assertTrue(other.answers.isEmpty())
  }

  @Test fun aSwipeOnlyKeepsTheDoneNotificationAway() {
    assertFalse(start(8).dismiss().dismissed)
    val done = start(1).answer(1, true).dismiss()
    assertTrue(done.dismissed)
    assertFalse(done.onDay(day + 1).dismissed)
    // A word due since then is worth showing.
    assertFalse(done.withWords("a", listOf(word(9)), day).dismissed)
  }

  @Test fun afterTheFiveComeMoreOfTodaysWords() {
    val words = (1L..7L).map { word(it) } + word(8, day + 1)
    var s = DayWords().withWords("a", words, day)
    (1L..4L).forEach { s = s.answer(it, true) }
    assertFalse(s.extra)
    s = s.answer(5, false)
    assertTrue(s.extra)
    assertEquals(6L, s.currentId)
    // Handing the list over again changes nothing.
    assertEquals(6L, s.withWords("a", words, day).currentId)
    s = s.answer(6, true).answer(7, true)
    // Neither tomorrow's word nor the one not known comes up today.
    assertTrue(s.finished)
    assertNull(s.current)
  }
}
