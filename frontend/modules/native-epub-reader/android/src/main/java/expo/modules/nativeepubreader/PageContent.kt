package expo.modules.nativeepubreader

import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.StaticLayout
import android.text.TextPaint

// A single renderable block on a page. Text blocks may represent either a
// complete EPUB block or a slice of a block split across a page boundary.
// sourceText is the whole block's text; a slice's plainText starts at
// sourceStartOffset within it. sentenceRanges are first..last inclusive
// offsets within sourceText (not the slice), so a sentence that continues on
// the next page can still be resolved from either page.
data class PageBlock(
  val blockId: String,
  val type: String,
  val tag: String,
  val styledText: SpannableStringBuilder? = null,
  val plainText: String = "",
  val sourceStartOffset: Int = 0,
  val textPaint: TextPaint? = null,
  val textLayout: StaticLayout? = null,
  val textAlign: Layout.Alignment = Layout.Alignment.ALIGN_NORMAL,
  val imageUri: String? = null,
  val imageHeight: Int = 0,
  val contentWidth: Int = 0,
  val marginLeft: Int = 0,
  val marginTop: Int = 0,
  val marginBottom: Int = 0,
  val lineHeightMult: Float = 1.5f,
  val sentenceRanges: List<IntRange> = emptyList(),
  val sourceText: String = "",
  // Shown but not read: a line's translation under it in the song reader.
  // Drawn in the muted ink; taps, selection and reading credit skip it.
  val inert: Boolean = false
)

data class ReaderPage(
  val pageIndex: Int,
  val blocks: List<PageBlock>,
  val spineIndex: Int? = null,
  val href: String = "",
  val path: String = "",
  val chapterPageIndex: Int = pageIndex,
  val chapterPageCount: Int = 0,
  val edgeState: ReaderEdgeState? = null
)

enum class ReaderEdgeKind {
  BOOK_FINISHED
}

data class ReaderEdgeState(
  val kind: ReaderEdgeKind,
  val chapterTitle: String,
  val bookTitle: String,
  val chapterCount: Int,
  val savedWordCount: Int
)

data class TextRange(
  val pageIndex: Int,
  val spineIndex: Int?,
  val blockId: String,
  val sourceStartOffset: Int,
  val sourceEndOffset: Int,
  // Level-underline shading position in [0, 1] (0 = nearly known, 1 = well above
  // the reader). Null for every other range kind — selections and saved
  // highlights take their color from the palette, not from a gradient.
  val levelWeight: Float? = null,
  // Pinyin for this word, drawn above it when the reader's pinyin toggle is on
  // (Chinese only). Null for every non-level range and when no reading is known.
  val pinyin: String? = null,
  // §8: this word is hard but frequent enough that the book will reteach it, so it is
  // shaded with a calmer tone than a hard+rare ("study") word. Level ranges only.
  val levelReinforced: Boolean = false,
  // Short translation drawn under the word when gloss annotations are on.
  val gloss: String? = null,
  // Annotation-only range: draws pinyin/gloss but no underline.
  val annotationOnly: Boolean = false,
  // Saved highlights only: how strongly the box is drawn, 1 = full, fading to
  // 0 as the reader keeps passing the word without looking it up.
  val strength: Float = 1f,
  // The matched term's text (saved and level ranges), so per-word state such
  // as a tapped underline can be looked up.
  val term: String? = null,
  // A reader's own highlight (long press → Highlight), drawn as a box of this
  // color behind the text. Travels with the saved-word ranges but never fades.
  val userColor: Int? = null,
  // Set on the first piece of a highlight that carries a note: a comment icon
  // is drawn in the margin beside that line, and tapping it reports this id.
  val noteId: String? = null,
  // The highlight this is a piece of, whole (a page may hold only part of it).
  val userHighlight: UserHighlight? = null
)

// How a highlight is moving this frame: `wipe` 0..1 is how much of it has been
// laid down, left to right; `flash` 0..1 is how much it stands out just now
// (the list was asked to show it).
data class HighlightMotion(val wipe: Float, val flash: Float)

// A highlight the reader made, by position: spine item, block and source
// offsets, as the selection reported them.
data class UserHighlight(
  val spineIndex: Int,
  val blockId: String,
  val sourceStartOffset: Int,
  val sourceEndOffset: Int,
  val color: Int,
  val noteId: String? = null,
  val id: String = "",
  // A new number makes it flash once.
  val flash: Int = 0
)

// The exact character the reader is at: the first one on the page (or the
// first visible line when scrolling), as an offset into its block's whole
// text. Unlike a page number it survives a relayout (font size, line height,
// rotation). lineFraction is how far the top of the viewport sits into that
// line when scrolling, so restoring into an unchanged layout doesn't move.
data class ReadingAnchor(
  val spineIndex: Int?,
  val blockId: String,
  val offset: Int,
  val lineFraction: Float = 0f
)

// "You were here": the line the reader was on before a relayout moved it down
// the page, marked for a moment (see EpubPageView.drawResumeMark).
data class ResumeMark(
  val blockId: String,
  val offset: Int,
  val startedAtMs: Long
)

// The sentence focus mode was on when it was left, which pulses on the page
// that takes over (see EpubPageView.drawFocusPulse).
data class FocusPulse(
  val sentences: List<ContextSentence>,
  val startedAtMs: Long
)

// A focused sentence span in focus (sentence beam) mode. Offsets are local to
// the block's plain text.
data class FocusRange(
  val blockId: String,
  val startOffset: Int,
  val endOffset: Int
)

data class WordHit(
  val text: String,
  val placement: String,
  val range: TextRange,
  val localStartOffset: Int,
  val localEndOffset: Int,
  val sentence: String = "",
  // The sentence's source offsets in the block (-1 when unknown).
  val sentenceSourceStart: Int = -1,
  val sentenceSourceEnd: Int = -1,
  // A tap inside a marked phrase ("gave up"): `text` and `range` are the
  // phrase's, this is the single word that was tapped ("gave"), so the card
  // can offer it too. Empty for a plain word.
  val phraseWord: String = "",
  // The character under the finger, as a source offset in the block (-1 when
  // unknown). JS uses it to tell a tap on a link from a tap on a word.
  val tapSourceOffset: Int = -1,
  // Top and bottom of the word's lines (its gloss row included), in the page
  // view's own coordinates: what must stay clear of the lookup panel.
  val linesTop: Float = 0f,
  val linesBottom: Float = 0f,
  // A second tap on the word that is already selected (its panel is open):
  // nothing is looked up again, the reader is saving the word.
  val again: Boolean = false
)

// The sentence whose translation is pinned at the top of the reader: drawn
// with a faint wash so the reader can find it again after reading on.
data class ContextSentence(
  val spineIndex: Int?,
  val blockId: String,
  val sourceStartOffset: Int,
  val sourceEndOffset: Int
)

data class TextSelectionHit(
  val text: String,
  val placement: String,
  val ranges: List<TextRange>
)

enum class ActiveSelectionKind {
  WORD,
  TEXT
}

internal fun isCjkIdeograph(char: Char): Boolean {
  val code = char.code

  return when {
    code in 0x4E00..0x9FFF -> true // CJK Unified Ideographs
    code in 0x3400..0x4DBF -> true // CJK Unified Ideographs Extension A
    code in 0xF900..0xFAFF -> true // CJK Compatibility Ideographs
    else -> false
  }
}

// Inserted by the JavaScript wrapper between the syllables of Korean words so
// lines break between words. Invisible, zero-width, and never a token boundary.
internal const val WORD_JOINER = '\u2060'

internal fun isReaderTokenChar(char: Char): Boolean {
  val code = char.code

  return when {
    code in 0xAC00..0xD7A3 -> true // Hangul syllables
    code in 0x1100..0x11FF -> true // Hangul Jamo
    code in 0x3130..0x318F -> true // Hangul Compatibility Jamo
    isCjkIdeograph(char) -> true
    isLatinLetter(char) -> true
    char.isDigit() -> true
    else -> false
  }
}

// Basic Latin plus accented Latin letters (café, naïve).
internal fun isLatinLetter(char: Char): Boolean =
  char in 'A'..'Z' || char in 'a'..'z' || (char.code in 0x00C0..0x024F && char.isLetter())

// A verse number glued to the word after it ("26Then", "4and"), as Bibles
// print them. A tap on the word picks the word alone, and a tap on the number
// the number, so the word can still be looked up. Same rule as listen mode
// (services/listenVerseNumbers.js): words that really start with a number,
// "2nd", "10am", "5km", "3D", stay whole. Returns the part of the token at
// `start`..`end` under `probe`, or null when the token isn't one of these.
private val GLUED_NUMBER_UNITS = setOf(
  "st", "nd", "rd", "th", "s", "am", "pm", "x", "k", "m", "g", "h", "d",
  "km", "kg", "mg", "ml", "cm", "mm", "lb", "lbs", "oz", "ft", "in", "mi",
  "mph", "kph", "hr", "hrs", "min", "mins", "sec", "secs", "ms",
  "kb", "mb", "gb", "tb", "px", "pt", "fps", "kw", "kwh", "hz", "khz", "mhz", "ghz"
)

internal fun splitGluedVerseNumber(text: CharSequence, start: Int, end: Int, probe: Int): IntRange? {
  var digitsEnd = start
  while (digitsEnd < end && text[digitsEnd] in '0'..'9') digitsEnd += 1
  val digits = digitsEnd - start
  if (digits !in 1..3 || digitsEnd >= end) return null
  var lettersEnd = digitsEnd
  while (lettersEnd < end && isLatinLetter(text[lettersEnd])) lettersEnd += 1
  val word = text.subSequence(digitsEnd, lettersEnd).toString()
  if (word.isEmpty()) return null
  val capitalised = word.length >= 2 && word[0].isUpperCase() && word[1].isLowerCase()
  val smallWord = word.length >= 3 && word.all { it.isLowerCase() } && word !in GLUED_NUMBER_UNITS
  if (!capitalised && !smallWord) return null
  return if (probe >= digitsEnd) digitsEnd until end else start until digitsEnd
}

// An apostrophe or hyphen inside an English word (don't, well-known) belongs
// to the word: a tap on either half picks the whole word.
internal fun isInWordPunctuationAt(text: CharSequence, index: Int): Boolean {
  if (index <= 0 || index >= text.length - 1) return false
  val char = text[index]
  if (char != '\'' && char != '\u2019' && char != '-') return false
  return isLatinLetter(text[index - 1]) && isLatinLetter(text[index + 1])
}
