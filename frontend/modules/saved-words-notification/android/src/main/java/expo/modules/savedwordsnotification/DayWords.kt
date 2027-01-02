package expo.modules.savedwordsnotification

// Which words the notification shows today. Pure, so it is tested on the JVM
// (src/test). The app hands over a long list of words with the day each is due
// for review, because the days it matters most are the ones when the app is
// not opened: this picks each day's few from that list on its own.

// `reading` is the pinyin of a Chinese word, and empty for the other languages.
internal data class SavedWord(
  val id: Long,
  val word: String,
  val meaning: String,
  val dueDay: Long,
  val reading: String = "",
)

internal data class DayWords(
  // Whose words these are (account, profile, language); another's start over.
  val scope: String = "",
  // Days since 1970, local time.
  val day: Long = -1,
  // Everything that may come up, in the order it should.
  val queue: List<SavedWord> = emptyList(),
  val today: List<SavedWord> = emptyList(),
  // Today's answers: word id to whether it was known.
  val answers: Map<Long, Boolean> = emptyMap(),
  val currentId: Long? = null,
  // The last day a word was shown and left unanswered. Those wait behind
  // words that haven't had a turn, or the same five would return every day.
  val shownDay: Map<Long, Long> = emptyMap(),
  // The day's last notification, "done", was swiped away. A word can't be.
  val dismissedDay: Long = -1,
) {
  val current: SavedWord? get() = today.firstOrNull { it.id == currentId }
  val position: Int get() = today.indexOfFirst { it.id == currentId } + 1
  val finished: Boolean get() = today.isNotEmpty() && today.all { it.id in answers }
  val dismissed: Boolean get() = current == null && dismissedDay == day
  // The day's five are answered: what comes now is more, for who wants it.
  val extra: Boolean get() = answers.size >= WORDS_PER_DAY
}

internal const val WORDS_PER_DAY = 5

// Five for the day; when those are all answered, the next five due, and so on.
private fun DayWords.fill(kept: List<SavedWord>): DayWords {
  val keptIds = kept.map { it.id }.toSet()
  val next = queue
    .filter { it.dueDay <= day && it.id !in keptIds && it.id !in answers }
    .sortedBy { shownDay[it.id] ?: -1 }
    .take(if (extra && kept.all { it.id in answers }) WORDS_PER_DAY else (WORDS_PER_DAY - kept.size).coerceAtLeast(0))
  val words = kept + next
  val stillCurrent = words.any { it.id == currentId && it.id !in answers }
  return copy(
    today = words,
    currentId = if (stillCurrent) currentId else words.firstOrNull { it.id !in answers }?.id,
  )
}

// A new day brings new words; the same day changes nothing.
internal fun DayWords.onDay(newDay: Long): DayWords {
  if (day == newDay) return this
  val leftOver = today.filter { it.id !in answers }.associate { it.id to day }
  return copy(
    day = newDay,
    shownDay = shownDay + leftOver,
    today = emptyList(),
    answers = emptyMap(),
    currentId = null,
  ).fill(emptyList())
}

// The app's fresh list. Today's words stay put unless they were reviewed or
// deleted in the app since; what that frees is filled from the list.
internal fun DayWords.withWords(newScope: String, words: List<SavedWord>, newDay: Long): DayWords {
  val base = if (scope == newScope) onDay(newDay) else DayWords(scope = newScope, day = newDay, dismissedDay = dismissedDay)
  val byId = words.associateBy { it.id }
  val kept = base.today.mapNotNull { old ->
    val fresh = byId[old.id]
    when {
      old.id in base.answers -> fresh ?: old
      fresh != null && fresh.dueDay <= newDay -> fresh
      else -> null
    }
  }
  return base.copy(
    queue = words.filterNot { base.answers[it.id] == true },
    shownDay = base.shownDay.filterKeys { it in byId },
  ).fill(kept)
}

// The next unanswered word after the current one, round to the start.
internal fun DayWords.next(): DayWords {
  val from = today.indexOfFirst { it.id == currentId }
  val following = today.drop(from + 1) + today.take(from + 1)
  return copy(currentId = following.firstOrNull { it.id !in answers }?.id)
}

// Only the "done" notification stays away after a swipe; a word comes back.
internal fun DayWords.dismiss(): DayWords = if (current == null) copy(dismissedDay = day) else this

// Known: gone until the app schedules it again. Not known: first in line
// tomorrow, as in Learn.
internal fun DayWords.answer(id: Long, known: Boolean): DayWords {
  val word = today.firstOrNull { it.id == id } ?: return this
  if (id in answers) return this
  val rest = queue.filterNot { it.id == id }
  val answered = copy(
    queue = if (known) rest else listOf(word.copy(dueDay = day + 1)) + rest,
    answers = answers + (id to known),
    shownDay = shownDay - id,
  )
  val moved = if (id == currentId) answered.next() else answered
  return if (moved.finished) moved.fill(moved.today) else moved
}
