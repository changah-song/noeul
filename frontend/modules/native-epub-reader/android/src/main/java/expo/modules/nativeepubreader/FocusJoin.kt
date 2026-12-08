package expo.modules.nativeepubreader

// Focus mode steps sentence by sentence, paragraph by paragraph. Books often
// end a paragraph mid-sentence and finish it in the next ("he suddenly
// addressed her with,—" before the quote's own paragraph, "their names
// were—" before the names); the beam lights such a sentence together with the
// one that finishes it. Mirrored in ios/NativeEpubReaderView.swift.

// A paragraph that ends on one of these (before any closing quotes or
// brackets) ends mid-sentence.
private val FOCUS_CONTINUATION_MARKS = setOf(',', ';', ':', '—', '–', '，', '、', '；', '：')
private val FOCUS_TRAILING_CLOSERS = setOf('"', '\'', '”', '’', ')', ']', '）', '」', '』', '》', '〉', '】')

// At most this many sentences are joined into one beam step, so a poem whose
// lines are each a paragraph ending on a comma isn't lit whole.
internal const val FOCUS_MAX_JOINED_SENTENCES = 3

internal val FOCUS_HEADING_TAG_RE = Regex("^h[1-6]$")

// Whether text[0, end) ends mid-sentence.
internal fun endsMidSentence(text: String, end: Int): Boolean {
  var i = end.coerceAtMost(text.length) - 1
  while (i >= 0 && (text[i].isWhitespace() || text[i] in FOCUS_TRAILING_CLOSERS)) i--
  return i >= 0 && text[i] in FOCUS_CONTINUATION_MARKS
}

// `continues[i]`: sentence i ends its paragraph mid-sentence and the next
// paragraph goes on with it. Returns which sentences the beam joins to the
// next, at most `max` sentences to a step.
internal fun capFocusJoins(continues: List<Boolean>, max: Int = FOCUS_MAX_JOINED_SENTENCES): List<Boolean> {
  var joined = 0
  return continues.map { continuesNext ->
    val joins = continuesNext && joined + 2 <= max
    joined = if (joins) joined + 1 else 0
    joins
  }
}
