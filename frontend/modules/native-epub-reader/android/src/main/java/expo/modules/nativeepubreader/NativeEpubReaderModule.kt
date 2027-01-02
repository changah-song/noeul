package expo.modules.nativeepubreader

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.Locale
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ScrollView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.ViewPager2
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import java.util.ArrayDeque
import java.util.concurrent.CancellationException
import java.util.concurrent.Executors
import java.util.concurrent.Future

private data class HighlightTerm(
  val text: String,
  val priority: Int
)

// A level-underline term plus its gradient position in [0, 1]. JS computes the
// weight from P(known); the shade it maps to is chosen here so the gradient can
// follow the reader theme without JS recomputing anything.
private data class LevelTerm(
  val text: String,
  val weight: Float,
  // Pinyin reading (Chinese only), rendered above the word when annotations are on.
  val pinyin: String? = null,
  // §8: true when the word is hard but frequent in the book (the book will reteach it),
  // so it is drawn in a calmer tone than a hard+rare ("study") word.
  val reinforced: Boolean = false,
  // Short translation, drawn under the word when gloss annotations are on.
  val gloss: String? = null,
  // Annotation-only words (the "all words" annotation setting): they carry pinyin
  // or a gloss but draw no underline and don't count as graded exposures.
  val annotationOnly: Boolean = false,
  // How common the word is (Chinese: Zipf). Between two overlapping words of
  // the same length the commoner wins: 不知道 is 不 + 知道, not 不知 + 道.
  val rank: Float = 0f
)

private data class HighlightMatch(
  val term: String,
  val start: Int,
  val end: Int,
  val priority: Int
)

private class HighlightTrieNode {
  val children = mutableMapOf<Char, Int>()
  val outputs = mutableListOf<HighlightTerm>()
  var fail = 0
}

private class HighlightMatcher(terms: List<String>) {
  private val nodes = mutableListOf(HighlightTrieNode())
  val termCount = terms.size

  // Whether any term has a space in it ("gave up"): only then does the text
  // need its whitespace runs collapsed before matching.
  private val hasPhraseTerms = terms.any { term -> term.any { isPhraseSpace(it) } }

  init {
    terms.forEachIndexed { priority, rawTerm ->
      // One plain space between a phrase's words; the text is matched with
      // its whitespace runs collapsed the same way (see find).
      val term = if (hasPhraseTerms) collapsePhraseSpaces(rawTerm) else rawTerm
      var nodeIndex = 0
      term.forEach { char ->
        nodeIndex = nodes[nodeIndex].children.getOrPut(char) {
          nodes.add(HighlightTrieNode())
          nodes.lastIndex
        }
      }
      nodes[nodeIndex].outputs.add(HighlightTerm(term, priority))
    }
    buildFailureLinks()
  }

  fun find(text: String): List<HighlightMatch> {
    if (termCount == 0 || text.isEmpty()) {
      return emptyList()
    }

    val matches = mutableListOf<HighlightMatch>()
    var nodeIndex = 0
    // A phrase matches across any whitespace run: "gave up", "gave\nup".
    // Offsets are mapped back to the original text.
    val collapsed = if (hasPhraseTerms) collapseTextSpaces(text) else null
    val scanned = collapsed?.text ?: text

    scanned.forEachIndexed { index, char ->
      while (nodeIndex != 0 && !nodes[nodeIndex].children.containsKey(char)) {
        nodeIndex = nodes[nodeIndex].fail
      }

      nodeIndex = nodes[nodeIndex].children[char] ?: 0

      nodes[nodeIndex].outputs.forEach { term ->
        val end = index + 1
        val start = end - term.text.length
        matches.add(
          HighlightMatch(
            term = term.text,
            start = collapsed?.offsets?.get(start) ?: start,
            end = collapsed?.offsets?.get(index)?.plus(1) ?: end,
            priority = term.priority
          )
        )
      }
    }

    return matches.sortedWith(
      compareBy<HighlightMatch> { it.priority }
        .thenBy { it.start }
        .thenBy { it.end }
    )
  }

  private fun buildFailureLinks() {
    val queue = ArrayDeque<Int>()

    nodes[0].children.values.forEach { childIndex ->
      nodes[childIndex].fail = 0
      queue.add(childIndex)
    }

    while (!queue.isEmpty()) {
      val currentIndex = queue.removeFirst()
      nodes[currentIndex].children.forEach { (char, childIndex) ->
        var fallbackIndex = nodes[currentIndex].fail

        while (fallbackIndex != 0 && !nodes[fallbackIndex].children.containsKey(char)) {
          fallbackIndex = nodes[fallbackIndex].fail
        }

        val failIndex = nodes[fallbackIndex].children[char] ?: 0
        nodes[childIndex].fail = failIndex
        nodes[childIndex].outputs.addAll(nodes[failIndex].outputs)
        queue.add(childIndex)
      }
    }
  }
}

private data class HighlightBuildResult(
  val rangesByPage: Map<Int, List<TextRange>>,
  val contextsByPage: Map<Int, List<Map<String, Any>>> = emptyMap(),
  // Distinct matched terms per page, in first-appearance order. For level
  // underlines this is the set of graded words the reader was actually SHOWN on
  // that page — the exposure signal JS credits when a page is left unread.
  val termsByPage: Map<Int, List<String>> = emptyMap()
)

class NativeEpubReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NativeEpubReader")

    // Listen mode's notification / lock-screen player: { action } with one of
    // play, pause, toggle, next, previous, stop.
    Events("onListenControl")

    OnCreate {
      appContext.reactContext?.let { ReaderText.ensureLoaded(it) }
      ListenSessionService.onControl = { action ->
        sendEvent("onListenControl", mapOf("action" to action))
      }
    }

    OnDestroy {
      ListenSessionService.onControl = null
    }

    // Strings for native-drawn text (book-finished page, listen notification)
    // in the in-app interface language; see i18n/nativeStrings.js. Persisted so
    // the listen service keeps them without JS.
    Function("setInterfaceStrings") { language: String, strings: Map<String, Any?> ->
      val context = appContext.reactContext
      val changed = ReaderText.setStrings(context, language, strings)
      if (changed && context != null) {
        ListenSessionService.refreshStrings(context)
      }
      changed
    }

    // A theme change fades instead of flipping: a picture of the screen as it
    // was goes on top before the change, and fades off after it.
    Function("beginCrossfade") {
      val activity = appContext.currentActivity
      Handler(Looper.getMainLooper()).post { ScreenCrossfade.begin(activity) }
      true
    }

    // Settles when the fade begins: the new colours are laid out first.
    AsyncFunction("finishCrossfade") { durationMs: Double, promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        ScreenCrossfade.finish(durationMs.toLong()) { promise.resolve(null) }
      }
      Unit
    }

    // Start or update the listen session's player (title, subtitle, playing).
    Function("updateListenSession") { options: Map<String, Any?> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      ListenSessionService.update(
        context,
        options["title"] as? String,
        options["subtitle"] as? String,
        options["playing"] as? Boolean,
        // Empty string clears the art; absent leaves it as it is.
        options["cover"] as? String
      )
    }

    Function("stopListenSession") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      ListenSessionService.stop(context)
    }

    // A wait that keeps running with the screen off. React Native's
    // setTimeout runs on frame callbacks, which stop while the activity is
    // paused (screen off, app in the background): a JS timer between two
    // utterances never fired, so audio review went silent after its first
    // word once the phone locked. A main-looper post is not tied to frames;
    // the listen service's wake lock keeps the CPU up for it while playing.
    AsyncFunction("listenDelay") { ms: Double, promise: Promise ->
      val delay = if (ms.isFinite()) ms.toLong().coerceIn(0L, 10 * 60 * 1000L) else 0L
      Handler(Looper.getMainLooper()).postDelayed({ promise.resolve(null) }, delay)
    }

    // The name a content:// file was shared under (OpenableColumns), for a
    // book opened from another app; null when the provider doesn't say.
    AsyncFunction("contentDisplayName") { uri: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      try {
        context.contentResolver.query(
          android.net.Uri.parse(uri),
          arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),
          null, null, null,
        )?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
      } catch (error: Exception) {
        null
      }
    }

    AsyncFunction("extractPdfDocument") { options: Map<String, Any?> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      try {
        PdfDocumentExtractor(context).extract(options)
      } catch (error: Exception) {
        // The import alert shows this message as is, and PdfRenderer's own
        // messages (or ours below) are English and technical. The cause keeps
        // the detail for logs.
        throw CodedException("ERR_PDF_IMPORT", ReaderText.t("pdfImportFailed"), error)
      }
    }

    AsyncFunction("renderPdfCover") { options: Map<String, Any?> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      PdfDocumentExtractor(context).renderCover(options)
    }

    // Imperative beam navigation for focus mode. Called directly from the JS
    // arrow buttons so a sentence step doesn't need a React state round-trip
    // through the focusNavToken prop (which re-renders the whole reader screen
    // before the beam can move).
    AsyncFunction("focusNav") { view: NativeEpubReaderView, direction: String ->
      view.focusNav(direction)
    }.runOnQueue(Queues.MAIN)

    // Imperative jump to a saved checkpoint. The restorePosition prop cannot do
    // this reliably: it carries the passive position echo JS pushes on every
    // page event as well as deliberate jumps, and by the time a jump reaches the
    // view it has passed prop diffing, signature dedup and the mid-read guards —
    // any of which can drop it as a no-op. A command has no such ambiguity.
    AsyncFunction("seekToPosition") { view: NativeEpubReaderView, position: Map<String, Any?> ->
      view.seekToPosition(position)
    }.runOnQueue(Queues.MAIN)

    // Grow the long-press selection by one sentence ("previous" | "next").
    AsyncFunction("extendSelection") { view: NativeEpubReaderView, direction: String ->
      view.extendSelection(direction)
    }.runOnQueue(Queues.MAIN)


    // The first-book tutorial lights an underlined word and a sentence on the
    // page being read: their rects in window dp.
    AsyncFunction("tutorialTargets") { view: NativeEpubReaderView ->
      view.tutorialTargets()
    }.runOnQueue(Queues.MAIN)

    // Listen mode: highlight the word being explained ({ blockId,
    // sourceStartOffset, sourceEndOffset }), or clear it with an empty map.
    AsyncFunction("setSpokenWord") { view: NativeEpubReaderView, word: Map<String, Any?> ->
      view.setSpokenWord(word)
    }.runOnQueue(Queues.MAIN)

    // Listen mode: the word the voice is reading ({ blockId, start, end },
    // block-local offsets), or clear it with an empty map.
    AsyncFunction("setSpokenRange") { view: NativeEpubReaderView, range: Map<String, Any?> ->
      view.setSpokenRange(range)
    }.runOnQueue(Queues.MAIN)

    // By its tag: a function given the view itself waits for the next change
    // on screen before it runs, and with the panel at rest there may be none.
    AsyncFunction("setLookupPanelHeight") { viewTag: Int, height: Double ->
      appContext.findView<NativeEpubReaderView>(viewTag)?.setLookupPanelHeight(height)
    }.runOnQueue(Queues.MAIN)

    View(NativeEpubReaderView::class) {
      Prop("bookManifest") { view: NativeEpubReaderView, manifest: Map<String, Any?> ->
        view.setBookManifest(manifest)
      }

      Prop("chapterBlocks") { view: NativeEpubReaderView, blocks: List<Any?> ->
        view.setChapterBlocks(blocks)
      }

      Prop("chapterResources") { view: NativeEpubReaderView, resources: List<Any?> ->
        view.setChapterResources(resources)
      }

      Prop("chapterWindow") { view: NativeEpubReaderView, chapters: List<Any?> ->
        view.setChapterWindow(chapters)
      }

      Prop("restorePosition") { view: NativeEpubReaderView, position: Map<String, Any?> ->
        view.setRestorePosition(position)
      }

      Prop("chapterTransitionDirection") { view: NativeEpubReaderView, direction: String ->
        view.setChapterTransitionDirection(direction)
      }

      Prop("fontSize") { view: NativeEpubReaderView, fontSize: Double ->
        view.setReaderFontSize(fontSize)
      }

      // The font picked for the book's language (ReaderFont.kt); null is the
      // phone's serif.
      Prop("readerFont") { view: NativeEpubReaderView, font: Map<String, Any?>? ->
        view.setReaderFont(font)
      }

      Prop("lineHeight") { view: NativeEpubReaderView, lineHeight: Double ->
        view.setReaderLineHeight(lineHeight)
      }

      Prop("theme") { view: NativeEpubReaderView, theme: String ->
        view.setReaderTheme(theme)
      }

      Prop("themeTokens") { view: NativeEpubReaderView, tokens: Map<String, Any?> ->
        view.setThemeTokens(tokens)
      }

      // Same strings as setInterfaceStrings plus a "language" entry. As a prop
      // it reaches the view with its first render, like themeTokens.
      Prop("interfaceStrings") { view: NativeEpubReaderView, strings: Map<String, Any?> ->
        view.setInterfaceStrings(strings)
      }

      Prop("pageTurn") { view: NativeEpubReaderView, style: String ->
        view.setPageTurn(style)
      }

      Prop("sentencePages") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setSentencePages(enabled)
      }

      Prop("renderMode") { view: NativeEpubReaderView, mode: String ->
        view.setReaderRenderMode(mode)
      }

      Prop("readerEdgeStateEnabled") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setReaderEdgeStateEnabled(enabled)
      }

      Prop("highlightTerms") { view: NativeEpubReaderView, terms: List<Any?> ->
        view.setHighlightTerms(terms)
      }

      // Saved word -> highlight strength in [0, 1]; words not listed draw fully.
      Prop("userHighlights") { view: NativeEpubReaderView, highlights: List<Any?> ->
        view.setUserHighlights(highlights)
      }

      Prop("highlightStrengths") { view: NativeEpubReaderView, strengths: Map<String, Any?> ->
        view.setHighlightStrengths(strengths)
      }

      Prop("levelTerms") { view: NativeEpubReaderView, terms: List<Any?> ->
        view.setLevelTerms(terms)
      }

      // Graded words the reader probably knows, sampled for the level model:
      // never drawn and never tappable as marks, only reported in exposure
      // units so reading past them is logged as well as tapping them.
      Prop("exposureTerms") { view: NativeEpubReaderView, terms: List<Any?> ->
        view.setExposureTerms(terms)
      }

      // Level-underlined words the reader has tapped: [{ text, at }] with `at`
      // the tap time in epoch ms. Their underline dissolves into dots and stays.
      Prop("tappedTerms") { view: NativeEpubReaderView, terms: List<Any?> ->
        view.setTappedTerms(terms)
      }

      // Listen mode keeps the screen on while the voice reads.
      Prop("keepScreenOn") { view: NativeEpubReaderView, enabled: Boolean ->
        view.keepScreenOn = enabled
      }

      // Listen mode: taps outside the lit span count as blank space.
      Prop("focusTapsInSpanOnly") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setFocusTapsInSpanOnly(enabled)
      }

      Prop("showGloss") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setShowGloss(enabled)
      }

      // The phone asks for reduced motion: word help appears without the wave.
      Prop("reduceMotion") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setReduceMotion(enabled)
      }

      Prop("showContextSentence") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setShowContextSentence(enabled)
      }

      Prop("showPinyin") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setShowPinyin(enabled)
      }

      Prop("clearSelectionToken") { view: NativeEpubReaderView, token: Double ->
        view.setClearSelectionToken(token.toInt())
      }

      Prop("focusSentenceCount") { view: NativeEpubReaderView, count: Double ->
        view.setFocusSentenceCount(count.toInt())
      }

      Prop("focusSwipeEnabled") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setFocusSwipeEnabled(enabled)
      }

      Prop("focusNavToken") { view: NativeEpubReaderView, token: String ->
        view.setFocusNavToken(token)
      }

      Prop("focusPanelHeight") { view: NativeEpubReaderView, height: Double ->
        view.setFocusPanelHeight(height)
      }

      Prop("fullscreen") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setFullscreen(enabled)
      }

      Prop("systemBarsHidden") { view: NativeEpubReaderView, hidden: Boolean ->
        view.setSystemBarsHidden(hidden)
      }

      // The volume buttons turn the page (down: on, up: back) instead of
      // changing the volume.
      Prop("volumeKeysTurnPages") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setVolumeKeysTurnPages(enabled)
      }

      Prop("pagedFocus") { view: NativeEpubReaderView, enabled: Boolean ->
        view.setPagedFocus(enabled)
      }

      // Song mode: { blockIds: [...], follow: n } lights the line being sung
      // and keeps it a third of the way down; an empty map turns it off.
      Prop("songLine") { view: NativeEpubReaderView, line: Map<String, Any?> ->
        view.setSongLine(line)
      }

      Prop("chromeInsets") { view: NativeEpubReaderView, insets: Map<String, Any?> ->
        view.setChromeInsets(
          (insets["top"] as? Number)?.toDouble() ?: 0.0,
          (insets["bottom"] as? Number)?.toDouble() ?: 0.0
        )
      }

      Events(
        "onPageChange",
        "onChapterEnd",
        "onChapterStart",
        "onChapterCommit",
        "onWordSelected",
        "onTextSelected",
        "onSelectionDrag",
        "onSelectionCleared",
        "onFocusSentenceChange",
        "onExposure",
        "onSavedTermsShown",
        "onHighlightNotePress",
        "onReadingDirection"
      )
    }
  }
}

private const val PAGE_COVER_FADE_MS = 240L
// Into and out of focus mode the two layouts cross over more slowly.
private const val FOCUS_COVER_FADE_MS = 380L
// How long after leaving focus mode its sentence still decides where the page
// lands (the layouts that follow: the reader's size changes with the mode).
private const val FOCUS_EXIT_LANDING_MS = 1500L
private const val HIGHLIGHT_WIPE_MS = 280f
private const val HIGHLIGHT_FLASH_MS = 1100f
// Long enough for the page to have come to the highlight.
private const val HIGHLIGHT_FLASH_DELAY_MS = 260L
private const val PAGE_COVER_TIMEOUT_MS = 900L
private const val TAG = "NativeEpubReader"
// Laid-out chapters kept: the window's three and the one just left.
private const val CHAPTER_LAYOUT_CACHE_SIZE = 4

data class ReaderThemePalette(
  val backgroundColor: Int,
  val bodyTextColor: Int,
  val mutedTextColor: Int,
  val subtleTextColor: Int,
  val ruleColor: Int,
  val edgeButtonColor: Int,
  val edgeButtonTextColor: Int,
  val activeHighlightColor: Int,
  val textSelectionHighlightColor: Int,
  val savedHighlightColor: Int,
  val savedHighlightTextColor: Int,
  // Three stops of the level-underline gradient. A word's shade is interpolated
  // between them by its P(known)-derived weight: easy (nearly known) → mid
  // (genuinely uncertain) → hard (well above the reader). Amber sits in the
  // middle deliberately — a straight green→red lerp passes through mud.
  val levelUnderlineEasyColor: Int,
  val levelUnderlineMidColor: Int,
  val levelUnderlineHardColor: Int,
  val selectionHandleColor: Int,
  val placeholderColor: Int
)

fun readerThemePaletteForMode(isDark: Boolean): ReaderThemePalette {
  return if (isDark) {
    ReaderThemePalette(
      backgroundColor = Color.rgb(0x11, 0x15, 0x1c),
      bodyTextColor = Color.rgb(0xf0, 0xed, 0xed),
      mutedTextColor = Color.rgb(0x9a, 0x9c, 0x9f),
      subtleTextColor = Color.rgb(0x5c, 0x5e, 0x63),
      ruleColor = Color.rgb(0x35, 0x3c, 0x47),
      edgeButtonColor = Color.rgb(0xf0, 0xed, 0xed),
      edgeButtonTextColor = Color.rgb(0x1b, 0x1c, 0x1c),
      activeHighlightColor = Color.rgb(0xf0, 0xed, 0xed),
      textSelectionHighlightColor = Color.argb(0x2e, 0xf0, 0xed, 0xed),
      savedHighlightColor = Color.rgb(0xf0, 0xed, 0xed),
      savedHighlightTextColor = Color.rgb(0x1b, 0x1c, 0x1c),
      levelUnderlineEasyColor = Color.rgb(0x74, 0xc4, 0x76),
      levelUnderlineMidColor = Color.rgb(0xf5, 0x9e, 0x0b),
      levelUnderlineHardColor = Color.rgb(0xe5, 0x68, 0x6a),
      selectionHandleColor = Color.rgb(0xf0, 0xed, 0xed),
      placeholderColor = Color.rgb(0x44, 0x47, 0x4b)
    )
  } else {
    ReaderThemePalette(
      backgroundColor = Color.rgb(0xfb, 0xf9, 0xf8),
      bodyTextColor = Color.rgb(0x1b, 0x1c, 0x1c),
      mutedTextColor = Color.rgb(0x75, 0x77, 0x7b),
      subtleTextColor = Color.rgb(0x9a, 0x9c, 0x9f),
      ruleColor = Color.rgb(0xc5, 0xc6, 0xcb),
      edgeButtonColor = Color.rgb(0x20, 0x26, 0x31),
      edgeButtonTextColor = Color.WHITE,
      activeHighlightColor = Color.rgb(0x20, 0x26, 0x31),
      textSelectionHighlightColor = Color.argb(0x2e, 0x20, 0x26, 0x31),
      savedHighlightColor = Color.rgb(0x20, 0x26, 0x31),
      savedHighlightTextColor = Color.WHITE,
      levelUnderlineEasyColor = Color.rgb(0x2f, 0x8f, 0x46),
      levelUnderlineMidColor = Color.rgb(0xc4, 0x66, 0x1f),
      levelUnderlineHardColor = Color.rgb(0xb3, 0x2d, 0x2d),
      selectionHandleColor = Color.rgb(0x20, 0x26, 0x31),
      placeholderColor = Color.rgb(180, 174, 166)
    )
  }
}

private fun colorFromThemeToken(tokens: Map<String, Any?>, key: String, fallback: Int): Int {
  val raw = tokens[key] as? String ?: return fallback
  return try {
    Color.parseColor(raw)
  } catch (_: IllegalArgumentException) {
    fallback
  }
}

private fun readerThemePaletteFromTokens(tokens: Map<String, Any?>, isDark: Boolean): ReaderThemePalette {
  val fallback = readerThemePaletteForMode(isDark)
  return ReaderThemePalette(
    backgroundColor = colorFromThemeToken(tokens, "background", fallback.backgroundColor),
    bodyTextColor = colorFromThemeToken(tokens, "bodyText", fallback.bodyTextColor),
    mutedTextColor = colorFromThemeToken(tokens, "mutedText", fallback.mutedTextColor),
    subtleTextColor = colorFromThemeToken(tokens, "subtleText", fallback.subtleTextColor),
    ruleColor = colorFromThemeToken(tokens, "rule", fallback.ruleColor),
    edgeButtonColor = colorFromThemeToken(tokens, "edgeButton", fallback.edgeButtonColor),
    edgeButtonTextColor = colorFromThemeToken(tokens, "edgeButtonText", fallback.edgeButtonTextColor),
    activeHighlightColor = colorFromThemeToken(tokens, "activeHighlight", fallback.activeHighlightColor),
    textSelectionHighlightColor = colorFromThemeToken(tokens, "textSelectionHighlight", fallback.textSelectionHighlightColor),
    savedHighlightColor = colorFromThemeToken(tokens, "savedHighlight", fallback.savedHighlightColor),
    savedHighlightTextColor = colorFromThemeToken(tokens, "savedHighlightText", fallback.savedHighlightTextColor),
    levelUnderlineEasyColor = colorFromThemeToken(tokens, "levelUnderlineEasy", fallback.levelUnderlineEasyColor),
    levelUnderlineMidColor = colorFromThemeToken(tokens, "levelUnderlineMid", fallback.levelUnderlineMidColor),
    levelUnderlineHardColor = colorFromThemeToken(tokens, "levelUnderlineHard", fallback.levelUnderlineHardColor),
    selectionHandleColor = colorFromThemeToken(tokens, "selectionHandle", fallback.selectionHandleColor),
    placeholderColor = colorFromThemeToken(tokens, "placeholder", fallback.placeholderColor)
  )
}

private data class ChapterWindowItem(
  val role: String,
  val spineIndex: Int,
  val href: String,
  val path: String,
  val title: String,
  val blocks: List<Any?>,
  val resources: List<Any?>,
  val signature: String
)

private data class ChapterPageRange(
  val spineIndex: Int,
  val href: String,
  val path: String,
  val startIndex: Int,
  val pageCount: Int
)

private data class PaginationResult(
  val pages: List<ReaderPage>,
  val ranges: List<ChapterPageRange>,
  val chapterCount: Int
)

// A sentence within the focus-mode chapter layout. Offsets are local to the
// block's plain text; topY/bottomY are content coordinates including the
// focus-mode top inset.
private data class FocusSentenceInfo(
  val blockId: String,
  val startOffset: Int,
  val endOffset: Int,
  val topY: Int,
  val bottomY: Int,
  // The sentence carries on into the next paragraph (see focusJoinsNext): the
  // beam lights the two together and steps over them as one.
  val joinsNext: Boolean = false
)


// A sentence listened to in paged mode. Offsets are into the whole block's
// text (sourceText), not a page's slice of it; pageIndex is the index into
// `pages` of the page the sentence starts on.
private data class PagedFocusSentence(
  val blockId: String,
  val startOffset: Int,
  val endOffset: Int,
  val pageIndex: Int,
  val sourceText: String
)

// Focus (sentence beam) mode geometry and motion: the focused sentence's top is
// pinned at 28% of the viewport, in the top half so even a long sentence fits
// on screen (higher still when the span is too tall to fit below that line,
// and scrollable when it is taller than the screen — see anchorScrollToFocus).
// The content gets generous top/bottom insets so edge sentences can still
// anchor there, the anchor scroll eases over 380ms,
// and the dictionary-panel lift (only as much as the sentence needs to clear
// the panel — see applyFocusLift) matches the panel's 450ms
// cubic-bezier(.22,.61,.36,1) slide.
private const val FOCUS_ANCHOR_RATIO = 0.28f
private const val FOCUS_TOP_INSET_RATIO = 0.545f
// A full screen below the text: a long sentence near the chapter's end can
// still be scrolled up clear of an open panel.
private const val FOCUS_BOTTOM_INSET_RATIO = 1f
// Breathing room kept between a span and the edge it is aligned against, so an
// overlong sentence never sits flush against the panel or runs up under the
// controls. The top margin is the larger of the two because the focus-mode
// position pill sits there (12dp down from the top of the reading surface, and
// about 22dp tall — see focusPillTop in Read.js).
private const val FOCUS_SPAN_TOP_MARGIN_DP = 44f
private const val FOCUS_SPAN_BOTTOM_MARGIN_DP = 12f
// The translation pane's height with two lines in it.
private const val LIFTED_SENTENCE_TOP_DP = 84f
private const val FOCUS_SCROLL_DURATION_MS = 380L
// Song mode: after a scroll by hand the view stops following the song this long.
private const val SONG_RESUME_FOLLOW_MS = 4000L
private const val FOCUS_PANEL_LIFT_DURATION_MS = 450L
// Rapid stepping: when the next beam move arrives within this window of the
// previous one, the scroll/highlight animations run at the fast durations so
// navigation keeps pace with the reader's taps instead of queueing behind
// full-length animations.
private const val FOCUS_RAPID_NAV_WINDOW_MS = 450L
private const val FOCUS_SCROLL_FAST_DURATION_MS = 180L

// Continuous (vertical scroll) mode: scroll-progress events are debounced so a
// fling emits one event when it settles, and a chapter transition needs a
// deliberate pull at the chapter edge — larger than the focus swipe threshold
// so it never fires from scroll momentum.
private const val CONTINUOUS_SCROLL_DISPATCH_DELAY_MS = 180L
// The progress thumb (down the right edge in scroll mode, along the bottom in
// paged mode) shows while the text moves, stays this long once it stops, then
// fades out over SCROLLBAR_FADE_MS.
private const val SCROLLBAR_LINGER_MS = 700L
private const val SCROLLBAR_FADE_MS = 320L
private const val SCROLLBAR_THUMB_ALPHA = 0.32f
// A volume button in scroll mode moves a screenful less this many lines, and a
// second press within this long goes on from where the first was headed
// (ScrollView's own smooth scroll lasts 250 ms).
private const val VOLUME_SCROLL_OVERLAP_LINES = 1.25f
private const val VOLUME_SCROLL_SETTLE_MS = 260L
// In focus mode, how much of the window a press moves through a sentence too
// tall for it.
private const val FOCUS_KEY_SCROLL_RATIO = 0.8f
// How far the text has to move one way before it counts as reading on (or
// going back) for the controls: past a finger's jitter, well short of a line.
private const val READING_DIRECTION_TRAVEL_DP = 6f
private const val CONTINUOUS_PULL_SPACE_DP = 96f
private const val CONTINUOUS_PULL_FULL_DP = 120f
// A touch this soon after the content last moved on its own counts as landing
// on a fling. Frames thin out as a fling slows (touches on the emulator landed
// up to 47 ms after the last frame), and 80 ms is still far shorter than anyone
// reacts, so a real tap on settled text is never mistaken for a catch.
private const val FLING_STOP_WINDOW_MS = 80L

// Space reserved between lines for annotation rows: pinyin sits above a line,
// the gloss below it. Shared with EpubPageView, which draws into this space.
internal fun annotationSpacePx(bodyTextPx: Float, pinyin: Boolean, gloss: Boolean): Int {
  var space = 0f
  if (pinyin) space += bodyTextPx * PINYIN_ROW_SCALE
  if (gloss) space += bodyTextPx * GLOSS_ROW_SCALE
  return space.toInt()
}

internal const val PINYIN_ROW_SCALE = 0.9f
internal const val GLOSS_ROW_SCALE = 0.95f
// Gloss text size, as a share of the body text size (see EpubPageView).
internal const val GLOSS_TEXT_SCALE_COMPACT = 0.66f
internal const val GLOSS_TEXT_SCALE_LATIN = 0.58f
// How long a tapped word's underline takes to dissolve into dots.
private const val TAP_DISSOLVE_MS = 700f
// Saved words on a page fade a step once the page has settled this long, and
// the box's pixels then leave over SAVED_FADE_MS, in front of the reader.
private const val SAVED_SHOWN_HOLD_MS = 600L
private const val SAVED_FADE_MS = 900f

private class ContinuousReaderScrollView(context: Context) : ScrollView(context) {
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private var startX = 0f
  private var startY = 0f
  var onVerticalDragIntercepted: (() -> Unit)? = null
  private var reportedVerticalDrag = false

  // Focus-mode swipe navigation: vertical swipes advance the sentence beam
  // instead of scrolling. Threshold mirrors the design spec (28dp).
  var swipeNavigationEnabled = false
    set(value) { field = value; updateOverScrollMode() }
  var onSwipeNavigate: ((Int) -> Unit)? = null
  private val swipeNavigationThreshold = 28f * context.resources.displayMetrics.density

  // Set only when the lit span is too tall to show at once: the scroll range
  // between "span top against the top edge" and "span bottom against the
  // bottom edge", which the reader can drag within. Null for a span that
  // fits — the common case, where every swipe navigates as before.
  var focusScrollBounds: IntRange? = null
  private var lastDragY = 0f
  private var downAtSpanTop = false
  private var downAtSpanBottom = false

  // Continuous-mode scroll progress and chapter navigation. Past the end of a
  // chapter sits an empty space with a ring and "Pull up for the next chapter";
  // pulling on at the edge lifts the text and fills the ring, and letting go
  // once it's full turns the chapter. The top edge works the same way backward.
  // Nothing turns on momentum or on a short tug, so the reader isn't thrown
  // into the next chapter by accident.
  var onScrollPositionChanged: ((Int) -> Unit)? = null
  var edgePullEnabled = false
  var onEdgePull: ((Int) -> Unit)? = null
  var pullNextEnabled = false
    set(value) { field = value; updateOverScrollMode() }
  var pullPreviousEnabled = false
    set(value) { field = value; updateOverScrollMode() }
  private val density = context.resources.displayMetrics.density
  // Empty space after the chapter's text, where the ring waits.
  val pullSpacePx = (CONTINUOUS_PULL_SPACE_DP * density).roundToInt()
  private val pullFullPx = CONTINUOUS_PULL_FULL_DP * density
  private var pullDirection = 0
  private var pullStartY = 0f
  private var pullDistance = 0f
  private var pullWasFull = false
  private var lastMoveY = 0f
  private var downAtStart = false
  private var downAtEnd = false
  private var pullReleaseAnimator: ValueAnimator? = null
  private val pullTrackPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
    style = android.graphics.Paint.Style.STROKE
    strokeWidth = 1.6f * density
  }
  private val pullFillPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
    style = android.graphics.Paint.Style.STROKE
    strokeWidth = 1.6f * density
    strokeCap = android.graphics.Paint.Cap.ROUND
  }
  private val pullDotPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  private val pullTextPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
    textSize = 13f * context.resources.displayMetrics.scaledDensity
  }
  private val pullArcRect = android.graphics.RectF()

  // Where the reader is in the chapter: a thin thumb down the right edge,
  // with no track behind it. It shows while the text moves and fades once it
  // has settled. Each chapter is its own scroll, so the thumb starts over
  // with each one. The empty pull space after the text isn't counted: the
  // thumb reaches the bottom as the last line comes into view. It runs
  // between the reader's controls (scrollbarInsetTop/Bottom), which lie over
  // the text.
  private val scrollbarThumbPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  private val scrollbarRect = android.graphics.RectF()
  private val scrollbarWidth = 3f * density
  private val scrollbarEdgeGap = 5f * density
  private val scrollbarEndGap = 10f * density
  private val scrollbarMinThumb = 32f * density
  private var scrollbarInsetTop = 0
  private var scrollbarInsetBottom = 0
  private var scrollbarAlpha = 0f
  private var scrollbarFadeAnimator: ValueAnimator? = null
  private val scrollbarFadeRunnable = Runnable { fadeScrollbar() }

  // Pulling at a chapter edge: 1 toward the next chapter, -1 the previous.
  var onPullStarted: ((Int) -> Unit)? = null
  // True from the reader's first touch until the host next binds a chapter or
  // scrolls it itself: scrolling in that time (fling included) is the reader's.
  var userDriven = false

  fun setScrollbarInsets(top: Int, bottom: Int) {
    if (scrollbarInsetTop == top && scrollbarInsetBottom == bottom) return
    scrollbarInsetTop = top
    scrollbarInsetBottom = bottom
    invalidate()
  }

  private fun wakeScrollbar() {
    scrollbarFadeAnimator?.cancel()
    scrollbarAlpha = 1f
    removeCallbacks(scrollbarFadeRunnable)
    postDelayed(scrollbarFadeRunnable, SCROLLBAR_LINGER_MS)
  }

  private fun fadeScrollbar() {
    scrollbarFadeAnimator?.cancel()
    scrollbarFadeAnimator = ValueAnimator.ofFloat(scrollbarAlpha, 0f).apply {
      duration = SCROLLBAR_FADE_MS
      addUpdateListener { animator ->
        scrollbarAlpha = animator.animatedValue as Float
        invalidate()
      }
      start()
    }
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(scrollbarFadeRunnable)
    scrollbarFadeAnimator?.cancel()
    super.onDetachedFromWindow()
  }

  fun setPullColors(inkColor: Int, faintColor: Int) {
    pullTrackPaint.color = faintColor
    pullFillPaint.color = inkColor
    pullDotPaint.color = inkColor
    pullTextPaint.color = inkColor
    scrollbarThumbPaint.color = inkColor
    invalidate()
  }

  private fun drawChapterScrollbar(canvas: android.graphics.Canvas) {
    if (scrollbarAlpha <= 0.01f) return
    val child = getChildAt(0) ?: return
    val textHeight = child.height - if (pullNextEnabled) pullSpacePx else 0
    val textScroll = textHeight - height
    // The whole chapter fits on the screen: nothing to show.
    if (textScroll <= 0) return
    val fraction = (scrollY.toFloat() / textScroll).coerceIn(0f, 1f)
    val trackTop = scrollY + scrollbarInsetTop + scrollbarEndGap
    val trackLength = height - scrollbarInsetTop - scrollbarInsetBottom - scrollbarEndGap * 2
    if (trackLength <= scrollbarMinThumb) return
    val thumbLength = (trackLength * height / textHeight).coerceIn(scrollbarMinThumb, trackLength)
    val right = width - scrollbarEdgeGap
    val left = right - scrollbarWidth
    val radius = scrollbarWidth / 2f
    scrollbarThumbPaint.alpha = (SCROLLBAR_THUMB_ALPHA * scrollbarAlpha * 255).roundToInt().coerceIn(0, 255)
    val thumbTop = trackTop + (trackLength - thumbLength) * fraction
    scrollbarRect.set(left, thumbTop, right, thumbTop + thumbLength)
    canvas.drawRoundRect(scrollbarRect, radius, radius, scrollbarThumbPaint)
  }

  private val pullProgress: Float
    get() = (pullDistance / pullFullPx).coerceIn(0f, 1f)

  // How far the text moves with the finger: half the pull, easing off.
  private fun pullShift(): Float {
    val limit = pullFullPx * 0.6f
    return limit * (1f - kotlin.math.exp(-pullDistance / limit))
  }

  private fun applyPull() {
    getChildAt(0)?.translationY = -pullDirection * pullShift()
    val full = pullProgress >= 1f
    if (full && !pullWasFull) {
      performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK)
    }
    pullWasFull = full
    invalidate()
  }

  private fun endPull(fire: Boolean) {
    val direction = pullDirection
    val from = pullDistance
    pullReleaseAnimator?.cancel()
    pullReleaseAnimator = ValueAnimator.ofFloat(from, 0f).apply {
      duration = 220L
      addUpdateListener { animator ->
        pullDistance = animator.animatedValue as Float
        applyPull()
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) {
          pullDirection = 0
          pullDistance = 0f
          pullWasFull = false
          getChildAt(0)?.translationY = 0f
          invalidate()
        }
      })
      start()
    }
    if (fire) {
      onEdgePull?.invoke(direction)
    }
  }

  override fun draw(canvas: android.graphics.Canvas) {
    super.draw(canvas)
    if (swipeNavigationEnabled || !edgePullEnabled) return
    drawChapterScrollbar(canvas)
    val maxScroll = maxVerticalScroll()
    // Next: shows as the empty space after the text scrolls into view.
    if (pullNextEnabled) {
      val revealed = (scrollY - (maxScroll - pullSpacePx)).coerceIn(0, pullSpacePx)
      val alpha = if (pullDirection > 0) 1f else revealed.toFloat() / pullSpacePx
      if (alpha > 0.01f) {
        val gap = pullSpacePx + if (pullDirection > 0) pullShift() else 0f
        drawPullIndicator(canvas, scrollY + height - gap / 2f, alpha, next = true)
      }
    }
    // Previous: only while pulling down at the top, in the gap that opens
    // above the text. Pulling back brings the header in over the top of the
    // page (scrollbarInsetTop is its room), so the ring sits below it, not
    // under it.
    if (pullPreviousEnabled && pullDirection < 0) {
      val shift = pullShift()
      drawPullIndicator(
        canvas,
        scrollY + scrollbarInsetTop + shift / 2f,
        (shift / (24f * density)).coerceIn(0f, 1f),
        next = false
      )
    }
  }

  private fun drawPullIndicator(canvas: android.graphics.Canvas, centerY: Float, alpha: Float, next: Boolean) {
    val active = (pullDirection > 0) == next && pullDirection != 0
    val progress = if (active) pullProgress else 0f
    val label = ReaderText.t(
      when {
        next && progress >= 1f -> "releaseNext"
        next -> "pullNext"
        progress >= 1f -> "releasePrevious"
        else -> "pullPrevious"
      }
    )
    val radius = 9f * density
    val gap = 8f * density
    val textWidth = pullTextPaint.measureText(label)
    val total = radius * 2 + gap + textWidth
    val left = (width - total) / 2f
    val cx = left + radius
    val alphaInt = (alpha * 255).roundToInt().coerceIn(0, 255)
    pullTrackPaint.alpha = alphaInt
    pullFillPaint.alpha = alphaInt
    pullDotPaint.alpha = alphaInt
    pullTextPaint.alpha = (alpha * 0.72f * 255).roundToInt().coerceIn(0, 255)
    canvas.drawCircle(cx, centerY, radius, pullTrackPaint)
    if (progress > 0f) {
      pullArcRect.set(cx - radius, centerY - radius, cx + radius, centerY + radius)
      canvas.drawArc(pullArcRect, -90f, 360f * progress, false, pullFillPaint)
    }
    if (progress >= 1f) {
      canvas.drawCircle(cx, centerY, radius * 0.45f, pullDotPaint)
    }
    val baseline = centerY - (pullTextPaint.descent() + pullTextPaint.ascent()) / 2f
    canvas.drawText(label, left + radius * 2 + gap, baseline, pullTextPaint)
  }

  // Fling tracking. ScrollView keeps its scroller private, so a fling is
  // "the content moved within the last few frames while no finger was down".
  private var fingerDown = false
  private var lastScrollChangeAtMs = 0L

  init {
    isFillViewport = true
    updateOverScrollMode()
    // drawChapterScrollbar is the scrollbar; the platform one (shown by default,
    // and always visible on some OEM skins) would be a second.
    isVerticalScrollBarEnabled = false
  }

  // The chapter pull is the edge feedback, so no stretch or glow while one is
  // possible (nor in focus mode, where swipes step the beam). With no chapter
  // on either side (a song's lyrics) the edges stretch instead of stopping dead.
  private fun updateOverScrollMode() {
    val quiet = pullNextEnabled || pullPreviousEnabled || swipeNavigationEnabled
    overScrollMode = if (quiet) OVER_SCROLL_NEVER else OVER_SCROLL_ALWAYS
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        fingerDown = true
        userDriven = true
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> fingerDown = false
    }
    return super.dispatchTouchEvent(event)
  }

  // Records where an overlong span sat when the finger landed. Navigation
  // requires the gesture to both start and end at that edge, mirroring the
  // edge-pull rule below, so the drag that scrolls to the end of a long
  // sentence does not also step past it.
  private fun beginFocusDrag(y: Float) {
    val bounds = focusScrollBounds
    lastDragY = y
    downAtSpanTop = bounds == null || scrollY <= bounds.first
    downAtSpanBottom = bounds == null || scrollY >= bounds.last
  }

  private fun maxVerticalScroll(): Int {
    val child = getChildAt(0) ?: return 0
    return (child.height - height).coerceAtLeast(0)
  }

  override fun onScrollChanged(l: Int, t: Int, oldl: Int, oldt: Int) {
    super.onScrollChanged(l, t, oldl, oldt)
    (getChildAt(0) as? EpubPageView)?.onViewportScrolled(t, height)
    if (!fingerDown) {
      lastScrollChangeAtMs = SystemClock.uptimeMillis()
    }
    if (t != oldt && edgePullEnabled && !swipeNavigationEnabled) {
      wakeScrollbar()
    }
    onScrollPositionChanged?.invoke(t)
  }

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        // lastScrollChangeAtMs only advances while no finger is down, so this
        // reads the motion from before this touch.
        val wasFlinging = !swipeNavigationEnabled &&
          SystemClock.uptimeMillis() - lastScrollChangeAtMs < FLING_STOP_WINDOW_MS
        startX = event.x
        startY = event.y
        reportedVerticalDrag = false
        lastMoveY = event.y
        downAtStart = scrollY <= 0
        downAtEnd = scrollY >= maxVerticalScroll()
        // A child (the page view, handling word taps) may consume this DOWN, in
        // which case onTouchEvent only starts seeing the gesture once the drag
        // is intercepted at ACTION_MOVE. Seed the focus-drag state here too so
        // it is never left over from the previous gesture.
        beginFocusDrag(event.y)
        super.onInterceptTouchEvent(event)
        // A touch while the text is still coasting only stops it, as in any
        // Android list: take the gesture here so the page view never turns it
        // into a word tap, and ScrollView.onTouchEvent's DOWN aborts the fling.
        if (wasFlinging) {
          lastScrollChangeAtMs = 0L
          return true
        }
        return false
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = abs(event.x - startX)
        val dy = abs(event.y - startY)
        if (dy > touchSlop && dy > dx) {
          if (!reportedVerticalDrag) {
            reportedVerticalDrag = true
            onVerticalDragIntercepted?.invoke()
          }
          return true
        }
      }
    }

    return super.onInterceptTouchEvent(event)
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (!swipeNavigationEnabled) {
      if (!edgePullEnabled) {
        return super.onTouchEvent(event)
      }
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          pullReleaseAnimator?.cancel()
          pullDirection = 0
          pullDistance = 0f
          getChildAt(0)?.translationY = 0f
          lastMoveY = event.y
          downAtStart = scrollY <= 0
          downAtEnd = scrollY >= maxVerticalScroll()
        }
        MotionEvent.ACTION_MOVE -> {
          if (pullDirection != 0) {
            pullDistance = ((pullStartY - event.y) * pullDirection).coerceAtLeast(0f)
            lastMoveY = event.y
            applyPull()
            return true
          }
          val handled = super.onTouchEvent(event)
          val movingUp = event.y < lastMoveY
          val movingDown = event.y > lastMoveY
          lastMoveY = event.y
          // Touched down at the edge (the ring already in view) and pushing
          // past it: from here the drag fills the ring instead of scrolling.
          // A swipe that only arrives at the edge mid-way never turns the
          // chapter.
          if (pullNextEnabled && downAtEnd && movingUp && scrollY >= maxVerticalScroll()) {
            pullDirection = 1
            pullStartY = event.y
            onPullStarted?.invoke(1)
          } else if (pullPreviousEnabled && downAtStart && movingDown && scrollY <= 0) {
            pullDirection = -1
            pullStartY = event.y
            onPullStarted?.invoke(-1)
          }
          return handled
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          if (pullDirection != 0) {
            // Close the ScrollView's own drag without a fling.
            val cancel = MotionEvent.obtain(event).apply { action = MotionEvent.ACTION_CANCEL }
            super.onTouchEvent(cancel)
            cancel.recycle()
            endPull(fire = event.actionMasked == MotionEvent.ACTION_UP && pullProgress >= 1f)
            return true
          }
        }
      }
      return super.onTouchEvent(event)
    }

    val bounds = focusScrollBounds
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        startX = event.x
        startY = event.y
        beginFocusDrag(event.y)
      }
      MotionEvent.ACTION_MOVE -> {
        if (bounds != null) {
          val delta = (lastDragY - event.y).roundToInt()
          lastDragY = event.y
          if (delta != 0) {
            // A lift or the controls coming or going can leave the span just
            // outside its range: it moves back toward it, never jumps.
            val low = min(bounds.first, scrollY)
            val high = max(bounds.last, scrollY)
            scrollTo(0, (scrollY + delta).coerceIn(low, high))
          }
        }
      }
      MotionEvent.ACTION_UP -> {
        val dy = event.y - startY
        if (abs(dy) >= swipeNavigationThreshold) {
          val direction = if (dy < 0) 1 else -1
          val atEdge = if (direction == 1) {
            downAtSpanBottom && (bounds == null || scrollY >= bounds.last)
          } else {
            downAtSpanTop && (bounds == null || scrollY <= bounds.first)
          }
          if (atEdge) {
            onSwipeNavigate?.invoke(direction)
          }
        }
      }
    }

    // Swallow the gesture entirely: the content only ever moves within the
    // bounds above, never free-scrolls.
    return true
  }
}

class NativeEpubReaderView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  private val onPageChange by EventDispatcher()
  private val onChapterEnd by EventDispatcher()
  private val onChapterStart by EventDispatcher()
  private val onChapterCommit by EventDispatcher()
  private val onWordSelected by EventDispatcher()
  private val onTextSelected by EventDispatcher()
  private val onSelectionDrag by EventDispatcher()
  private val onSelectionCleared by EventDispatcher()
  private val onFocusSentenceChange by EventDispatcher()
  private val onExposure by EventDispatcher()
  private val onSavedTermsShown by EventDispatcher()
  private val onHighlightNotePress by EventDispatcher()
  private val onReadingDirection by EventDispatcher()
  // React Native drops a child's requestLayout, so without this the pager's
  // own layout passes (pages scrolling in, a rebind mid-turn) never run and a
  // page turn can stall halfway. Android lays the reader out itself instead.
  override val shouldUseAndroidLayout = true
  private val viewPager = ViewPager2(context)
  private val pageTurnLook = PageTurnLook()
  private var pageTurnStyle = PageTurnStyle.SLIDE
  // Focus mode's "Alone" (paged mode with pagedFocus): each page holds one
  // sentence, turned with an up or down swipe.
  private var sentencePages = false
  // Whether the pages in the pager are such pages, and whether it runs up and
  // down: it is turned on its side together with its pages
  // (turnPagerToSuitPages).
  private var pagerBySentence = false
  private var pagerUpright = false
  private var pageLiftAnimator: ValueAnimator? = null
  private val continuousScrollView = ContinuousReaderScrollView(context)
  private val continuousPageView = EpubPageView(context)
  private val mainHandler = Handler(Looper.getMainLooper())
  private val paginationExecutor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "NativeEpubPaginator").apply {
      isDaemon = true
    }
  }
  private var paginationTask: Future<*>? = null
  private var paginationGeneration = 0
  // Chapters already laid out, by layout settings and chapter. The window
  // moves one chapter at a time, so at a chapter boundary only the chapter
  // coming in is laid out, not all three again. Used on the pagination thread.
  private val chapterLayoutCache = object : LinkedHashMap<String, List<ReaderPage>>(8, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<ReaderPage>>?): Boolean =
      size > CHAPTER_LAYOUT_CACHE_SIZE
  }
  // New pages that arrived while a page turn was under way: put in once the
  // pager rests, so the turn isn't cut off.
  private var pendingPagedInstall: Pair<Int, () -> Unit>? = null
  private var pageAdapter: EpubPageAdapter? = null
  private var pages: List<ReaderPage> = emptyList()
  private var bookManifest: Map<String, Any?> = emptyMap()
  private var chapterBlocks: List<Any?> = emptyList()
  private var chapterResources: List<Any?> = emptyList()
  private var chapterWindow: List<ChapterWindowItem> = emptyList()
  private var restorePosition: Map<String, Any?> = emptyMap()
  private var restorePositionSignature = ""
  private var restoreSeekToken = ""
  private var chapterBlocksSignature = ""
  private var chapterWindowSignature = ""
  private var pageRanges: List<ChapterPageRange> = emptyList()
  private var committedSpineIndex: Int? = null
  private var layoutWidth = 0
  private var layoutHeight = 0
  private val pagePaddingH = dp(24f)
  private val pagePaddingV = dp(30f)
  private var readerFontSizeSp = 18f
  private var readerLineHeightMultiplier = 1.5f
  private var readerFont: ReaderFont? = null
  private var readerTheme = "light"
  private var readerThemeTokens: Map<String, Any?> = emptyMap()
  private var themePalette = readerThemePaletteForMode(false)
  private var readerRenderMode = "paged"
  private var readerEdgeStateEnabled = true
  private var continuousPageIndex = 0
  private var highlightTerms: List<String> = emptyList()
  private var levelTerms: List<LevelTerm> = emptyList()
  private var highlightMatcher = HighlightMatcher(emptyList())
  private var levelMatcher = HighlightMatcher(emptyList())
  private var exposureTerms: List<String> = emptyList()
  private var exposureMatcher = HighlightMatcher(emptyList())
  // Gradient weight per level term, indexed by the term's matcher priority (which
  // is its index in the list the matcher was built from).
  private var levelWeights: FloatArray = FloatArray(0)
  // Pinyin per level term, indexed the same way as levelWeights.
  private var levelPinyins: Array<String?> = emptyArray()
  private var levelGlosses: Array<String?> = emptyArray()
  private var levelAnnotationOnlyFlags: BooleanArray = BooleanArray(0)
  // §8 reinforced flag per level term, indexed the same way as levelWeights.
  private var levelReinforcedFlags: BooleanArray = BooleanArray(0)
  // Whether pinyin annotations are drawn above underlined words (Chinese only).
  private var showPinyin: Boolean = false
  // Whether short translations are drawn under annotated words.
  private var showGloss: Boolean = false

  // The wave that brings word help in (see RevealWave): when it was armed
  // and when it started (uptime ms; 0 = armed, waiting for the first frame).
  private var reduceMotion = false
  private var levelRevealKind = RevealKind.NONE
  private var levelRevealArmedAt = 0L
  private var levelRevealStartedAt = 0L

  // Level-underlined words the reader has tapped -> tap time (epoch ms).
  private var tappedTerms: Map<String, Long> = emptyMap()
  // Saved word -> (strength it was drawn at, when it started fading to its
  // current strength), while the box is losing pixels.
  private val savedFadeFrom = mutableMapOf<String, Pair<Float, Long>>()
  // The unit (page or focus span) whose saved words are waiting out the hold.
  private var pendingSavedShown: Pair<String, List<String>>? = null
  private val savedShownRunnable = Runnable { emitSavedTermsShown() }
  private var savedHighlightRangesByPage: Map<Int, List<TextRange>> = emptyMap()
  private var userHighlights: List<UserHighlight> = emptyList()
  // Highlights just made, and ones the list was asked to show: when (uptime
  // ms) each began to move.
  private val highlightLaidAt = mutableMapOf<String, Long>()
  private val highlightFlashedAt = mutableMapOf<String, Long>()
  private var userHighlightsArrived = false
  // The glass over the finger while text is held (Android 10 and later).
  private val selectionLens =
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) SelectionLens(this) else null
  private var savedHighlightContextsByPage: Map<Int, List<Map<String, Any>>> = emptyMap()
  private var levelRangesByPage: Map<Int, List<TextRange>> = emptyMap()
  // Exposure-only words (see setExposureTerms): kept apart from the level
  // ranges so they never reach drawing, annotation or tap handling.
  private var exposureRangesByPage: Map<Int, List<TextRange>> = emptyMap()
  private var exposureTermsByPage: Map<Int, List<String>> = emptyMap()
  // Graded words actually rendered on each page, shipped out with onPageChange so
  // JS can credit "shown but not looked up" as weak positive evidence.
  private var levelTermsByPage: Map<Int, List<String>> = emptyMap()
  private var savedTermsByPage: Map<Int, List<String>> = emptyMap()
  private var highlightStrengths: Map<String, Float> = emptyMap()
  // Open exposure unit (paged page / focus span). Continuous mode tracks per
  // block instead, in the two maps below.
  private var exposureUnitKey: String? = null
  private var exposureUnitTerms: List<String> = emptyList()
  private var exposureUnitSavedTerms: List<String> = emptyList()
  private var exposureUnitChars = 0
  private var exposureUnitEnteredAtMs = 0L
  private val blockFirstSeenAtMs = mutableMapOf<String, Long>()
  private val exposedBlockIds = mutableSetOf<String>()
  private var activeSelectionRanges: List<TextRange> = emptyList()
  private var activeSelectionKind: ActiveSelectionKind? = null
  private var lastClearSelectionToken: Int? = null
  private var activeHighlightColor = themePalette.activeHighlightColor
  private var textSelectionHighlightColor = themePalette.textSelectionHighlightColor
  private var savedHighlightColor = themePalette.savedHighlightColor
  private var savedHighlightTextColor = themePalette.savedHighlightTextColor
  private var levelUnderlineEasyColor = themePalette.levelUnderlineEasyColor
  private var levelUnderlineMidColor = themePalette.levelUnderlineMidColor
  private var levelUnderlineHardColor = themePalette.levelUnderlineHardColor
  private var userDraggedPager = false
  // Paged mode: the character the reader was at when a relayout (font size,
  // line height, rotation) last moved it into the middle of a page. Held for
  // as long as that page is showing, so a second relayout starts from the
  // same character instead of the top of the new page, and positions saved
  // meanwhile still name it.
  private var stickyAnchor: ReadingAnchor? = null
  private var stickyAnchorBlocks: List<PageBlock>? = null
  // The page a drag started on (for the reading direction of a flick).
  private var dragStartItem = -1
  private var previousPageIndex = 0
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
  private var dragStartPage = -1
  private var dragStartX = 0f
  private var dragLatestX = 0f
  private var pendingEdgeNavigation: String? = null
  private var chapterTransitionDirection = "none"
  private var isChapterTransitionAnimating = false
  private var pagePositionOffset = 0
  private var suppressPageEvents = false
  private var focusSentences: List<FocusSentenceInfo> = emptyList()
  private var focusIndex = 0
  // A single backward chapter entry drives several repaginations (the async
  // adjacent-chapter prefetch re-emits the window, and a slow pagination can be
  // cancelled and superseded). transitionDirection is consumed on the first
  // repaginate, so the "land the beam on the last sentence" intent is parked
  // here — keyed to the target spine — and honoured by the first focus-mode bind
  // of that chapter, whichever repagination gets there. Without it, a later bind
  // falls back to the stale, debounced restorePosition echo and drops the beam
  // mid-chapter. Single-use: cleared as soon as a bind for that spine consumes it.
  private var pendingFocusLandAtEndSpine: Int? = null
  // A chapter switch whose layout hasn't landed yet, with its direction. The
  // neighbour prefetch re-sends the window right after a chapter turn; that
  // layout cancels and supersedes the turn's own, and must still land as a
  // turn. Without this it bound as an in-chapter relayout: the focus beam kept
  // the old chapter's sentence number (mid-chapter in the new one) and the
  // scroll kept the old offset.
  private var pendingChapterSwitch: String? = null
  private var focusSpanCount = 1
  private var focusSwipeEnabled = false
  private var lastFocusNavToken: String? = null
  private var lastFocusMoveAtMs = 0L
  // The dictionary panel's height, and how far the surface is lifted for it
  // (0 when the focused sentence already sits clear of the panel).
  private var focusPanelHeightPx = 0f
  private var focusPanelLiftPx = 0f
  // Scroll and paged modes: the lookup panel's height, the tapped word's top
  // and bottom in its page's coordinates, and how far the page is slid up to
  // keep the word above the panel (see revealTappedWord).
  private var lookupPanelHeightPx = 0f
  private var revealWordExtent: Pair<Float, Float>? = null
  private var wordRevealLiftPx = 0f
  private var focusScrollAnimator: ValueAnimator? = null
  // Where the beam's last anchor scroll is headed (the real scrollY lags while
  // it animates or waits for its post).
  private var focusScrollTarget = 0
  private var focusScrollPending = false
  // The tapped word's top and bottom in content coordinates, while its lookup
  // may be open: kept on screen and clear of the panel (null otherwise).
  private var focusWordExtent: Pair<Int, Int>? = null
  // Where the chapter's text starts in focus mode's content (see rebuildFocusSentences).
  private var focusContentTop = 0

  // Song mode (see setSongLine).
  private var songLineBlockIds: List<String> = emptyList()
  private var songLineFollowToken = 0
  private var songLastUserScrollAt = 0L
  private var songScrollAnimator: ValueAnimator? = null
  private var suppressContinuousScrollEvents = false
  // The reader's controls (header, scrubber) lie over the reader instead of
  // resizing it, so coming and going never lays the text out again. Scroll
  // mode starts and ends a chapter's text clear of them and lets it pass
  // under them in between; paged mode is given its room by the JS layout.
  private var chromeTopPx = 0
  private var chromeBottomPx = 0
  // Which way the reader is moving the text, for the controls: 1 reading on,
  // -1 going back, 0 not yet this gesture. Reported once per change.
  private var reportedReadingDirection = 0
  private var readingDirectionTravel = 0
  private var lastReadingPositionPx = Int.MIN_VALUE
  private val readingDirectionTravelPx = dp(READING_DIRECTION_TRAVEL_DP)
  // Whether the controls are away (full screen); paged mode's progress thumb
  // shows only then.
  private var readerFullscreen = false
  // Listening in paged mode: the chapter's sentences, read in turn, the page
  // following the voice. Steps through the same focusNav / onFocusSentenceChange
  // contract as focus mode, with focusIndex and focusSpanCount.
  private var pagedFocusEnabled = false
  private var pagedFocusSentences: List<PagedFocusSentence> = emptyList()
  private var pagedFocusSpine: Int? = null
  // Paged mode's chapter progress thumb along the bottom (see dispatchDraw).
  private var pagerThumbFraction = 0f
  private var pagerThumbPageCount = 0
  private var pagerThumbAlpha = 0f
  private var pagerThumbFadeAnimator: ValueAnimator? = null
  private val pagerThumbFadeRunnable = Runnable { fadePagerThumb() }
  private val pagerThumbPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  private val pagerThumbRect = android.graphics.RectF()
  private val continuousScrollDispatchRunnable = Runnable {
    dispatchContinuousPageChange(includeSavedHighlights = false)
  }

  init {
    setReaderBackgroundColors()

    viewPager.orientation = ViewPager2.ORIENTATION_HORIZONTAL
    viewPager.offscreenPageLimit = 1
    viewPager.setPageTransformer(PageTurnTransformer(pageTurnLook) { above ->
      getLocationInWindow(above)
      above[1]
    })
    // Pages that go in while nothing moves (a chapter's, after a refill) come
    // without a place: the pager only gives one while it scrolls.
    recyclerView()?.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> placeRestingPages() }
    viewPager.setBackgroundColor(readerBackgroundColor())
    viewPager.registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
      override fun onPageScrollStateChanged(state: Int) {
        if (state == ViewPager2.SCROLL_STATE_DRAGGING) {
          userDraggedPager = true
          dragStartItem = viewPager.currentItem
          startReadingGesture()
          // Turning the page leaves the looked-up word behind: its panel
          // closes (fading, on the JS side) and its sentence's wash fades out.
          clearActiveSelection(dispatchEvent = true)
        }

        if (state == ViewPager2.SCROLL_STATE_SETTLING && userDraggedPager) {
          val page = pages.getOrNull(viewPager.currentItem)
          Log.d(
            TAG,
            "page turn animation start: displayPage=${viewPager.currentItem} " +
              "spine=${page?.spineIndex ?: "unknown"} chapterPage=${page?.chapterPageIndex ?: -1}"
          )
        }

        if (state == ViewPager2.SCROLL_STATE_IDLE) {
          flushPendingEdgeNavigation()
          flushChapterCommitIfNeeded()
          finishChapterTransitionIfNeeded()
          runPendingPagedInstall()
        }
      }

      override fun onPageScrolled(position: Int, positionOffset: Float, positionOffsetPixels: Int) {
        updatePagerThumb(position, positionOffset)
        // Only the reader's own drag says which way they're going; the settle
        // after it (or a snap back) is the pager's.
        if (viewPager.scrollState == ViewPager2.SCROLL_STATE_DRAGGING) {
          trackReadingDirection(position * (if (pagerUpright) viewPager.height else viewPager.width) + positionOffsetPixels)
        }
      }

      override fun onPageSelected(position: Int) {
        if (suppressPageEvents) {
          return
        }

        // A flick can leave the drag after a frame or two, before its travel
        // counts; the page it turns to still says which way it went.
        if (userDraggedPager && dragStartItem >= 0 && position != dragStartItem) {
          reportReadingDirection(if (position > dragStartItem) 1 else -1)
        }
        // Listening, the reader turned the page themselves: the voice goes
        // there too.
        if (userDraggedPager && isPagedFocus()) {
          pagedFocusToPage(position - pagePositionOffset)
        }

        // Any page turn leaves the held spot behind.
        stickyAnchor = null
        stickyAnchorBlocks = null
        val total = pages.size
        val logicalPage = pages.getOrNull(position)?.chapterPageIndex
          ?: logicalPageForDisplayPosition(position)
        dispatchPageChange(position, total)

        previousPageIndex = logicalPage
        userDraggedPager = false
      }
    })
    (viewPager.getChildAt(0) as? RecyclerView)?.setOnTouchListener { _, event ->
      trackEdgeSwipe(event)
      false
    }

    continuousScrollView.visibility = View.GONE
    continuousScrollView.isFillViewport = true
    continuousScrollView.setBackgroundColor(readerBackgroundColor())
    continuousScrollView.onVerticalDragIntercepted = {
      endWordReveal()
      clearActiveSelection(dispatchEvent = true, forceEvent = true)
    }
    continuousScrollView.onSwipeNavigate = { direction ->
      // Swiping on through the sentences is reading on: the controls go (and
      // come back on a swipe back), as in the other modes.
      reportReadingDirection(direction)
      moveFocus(direction, byReader = true)
    }
    continuousScrollView.onScrollPositionChanged = { y ->
      if (continuousScrollView.userDriven) {
        // The reader scrolled by hand: song mode stops following for a while.
        songLastUserScrollAt = SystemClock.uptimeMillis()
        songScrollAnimator?.cancel()
      }
      handleContinuousScrollChanged()
      if (
        readerRenderMode == "continuous" &&
        !suppressContinuousScrollEvents &&
        continuousScrollView.userDriven &&
        SystemClock.uptimeMillis() - volumeScrollAtMs > VOLUME_SCROLL_SETTLE_MS
      ) {
        trackReadingDirection(y)
      } else {
        lastReadingPositionPx = y
      }
    }
    continuousScrollView.onPullStarted = { direction -> reportReadingDirection(direction) }
    continuousScrollView.onEdgePull = { direction -> handleContinuousEdgePull(direction) }
    continuousPageView.tapProgress = ::levelTapProgress
    continuousPageView.levelReveal = ::levelRevealState
    continuousPageView.savedFade = ::savedFadeProgress
    continuousPageView.noteIconTapped = ::handleNoteIconTapped
    continuousPageView.selectionTouch = ::handleSelectionTouch
    continuousPageView.highlightMotion = ::highlightMotionFor
    continuousScrollView.addView(
      continuousPageView,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )

    addView(
      viewPager,
      ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )
    addView(
      continuousScrollView,
      ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )
    updateRenderModeVisibility()
    // Called for keys no view took, before the window's own volume handling.
    // Anything in a window of its own (a menu, the contents list) gets the
    // keys instead of the page, so the volume works as usual there.
    ViewCompat.addOnUnhandledKeyEventListener(this) { _, event -> handleVolumeKey(event) }
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)

    val width = right - left
    val height = bottom - top
    if (width != layoutWidth || height != layoutHeight) {
      layoutWidth = width
      layoutHeight = height
      if (chapterBlocks.isNotEmpty()) {
        repaginate(resetToFirstPage = pageAdapter == null)
      }
    }
  }

  override fun onDetachedFromWindow() {
    // Leaving the reader never leaves the phone's bars hidden.
    if (systemBarsHidden) applySystemBars(hidden = false)
    paginationGeneration += 1
    paginationTask?.cancel(true)
    ScreenCrossfade.layoutSettled(this)
    uncoverPage(0L)
    focusScrollAnimator?.cancel()
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) selectionLens?.cancel()
    removeCallbacks(pagerThumbFadeRunnable)
    pagerThumbFadeAnimator?.cancel()
    mainHandler.removeCallbacks(continuousScrollDispatchRunnable)
    // The last unit of a session is never followed by another page/beam move, so
    // settle it here or it goes uncredited. Continuous mode already emitted each
    // block as it scrolled past, so nothing is buffered there to flush.
    flushExposureUnit()
    super.onDetachedFromWindow()
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      startReadingGesture()
    }
    return super.dispatchTouchEvent(event)
  }

  // ===== Reading direction (the controls come and go with it) =====

  // A new touch starts over: its first move one way is reported even if the
  // last gesture went the same way (a tap may have brought the controls back
  // in between). Its first position is taken as it comes, not assumed: a
  // drag can catch a page still settling from the last turn.
  private fun startReadingGesture() {
    reportedReadingDirection = 0
    readingDirectionTravel = 0
    lastReadingPositionPx = Int.MIN_VALUE
  }

  private fun trackReadingDirection(positionPx: Int) {
    val previous = lastReadingPositionPx
    lastReadingPositionPx = positionPx
    if (previous == Int.MIN_VALUE) return
    val delta = positionPx - previous
    if (delta == 0) return
    if (readingDirectionTravel != 0 && (delta > 0) != (readingDirectionTravel > 0)) {
      readingDirectionTravel = 0
    }
    readingDirectionTravel += delta
    if (abs(readingDirectionTravel) >= readingDirectionTravelPx) {
      reportReadingDirection(if (readingDirectionTravel > 0) 1 else -1)
    }
  }

  private fun reportReadingDirection(direction: Int) {
    if (direction == 0 || direction == reportedReadingDirection) return
    reportedReadingDirection = direction
    onReadingDirection(mapOf("direction" to if (direction > 0) "forward" else "back"))
  }

  // ===== Volume buttons =====
  //
  // Down reads on and up goes back, one press at a time: a page in paged
  // mode, a screenful in scroll mode, a sentence in focus mode. At a
  // chapter's edge the next press goes into the chapter beside it.
  // Only in full screen: otherwise the buttons are the volume (JS says when).
  // So a press never reports which way the reader is going: going back would
  // bring the controls back, and the next press would change the volume.

  private var volumeKeysTurnPages = false
  private var volumeScrollTarget = 0
  private var volumeScrollAtMs = 0L

  fun setVolumeKeysTurnPages(enabled: Boolean) {
    volumeKeysTurnPages = enabled
  }

  private fun handleVolumeKey(event: KeyEvent): Boolean {
    val direction = when (event.keyCode) {
      KeyEvent.KEYCODE_VOLUME_DOWN -> 1
      KeyEvent.KEYCODE_VOLUME_UP -> -1
      else -> return false
    }
    if (!volumeKeysTurnPages || pages.isEmpty() || !isShown) return false
    // The repeats of a held button and its release are taken too, or the
    // volume would change after all.
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
      // A press is a gesture of its own, like a new touch.
      startReadingGesture()
      when {
        isFocusMode() -> stepFocusByKey(direction)
        readerRenderMode == "continuous" -> scrollScreenByKey(direction)
        else -> turnPageByKey(direction)
      }
    }
    return true
  }

  private fun turnPageByKey(direction: Int) {
    if (isChapterTransitionAnimating || viewPager.scrollState == ViewPager2.SCROLL_STATE_DRAGGING) return
    val target = viewPager.currentItem + direction
    if (target in pages.indices) {
      clearActiveSelection(dispatchEvent = true)
      viewPager.setCurrentItem(target, true)
      return
    }
    // Past the chapters laid out here. While the last turn is still settling
    // its chapter isn't reported yet, and JS would open the wrong one.
    if (viewPager.scrollState != ViewPager2.SCROLL_STATE_IDLE) return
    clearActiveSelection(dispatchEvent = true)
    if (direction > 0) onChapterEnd(mapOf<String, Any>()) else onChapterStart(mapOf<String, Any>())
  }

  private fun scrollScreenByKey(direction: Int) {
    val now = SystemClock.uptimeMillis()
    // Pressed again mid-scroll: go on from where that scroll was headed.
    val from = if (now - volumeScrollAtMs < VOLUME_SCROLL_SETTLE_MS) volumeScrollTarget else continuousScrollView.scrollY
    val maxScroll = ((continuousPageView.layoutParams?.height ?: 0) - layoutHeight).coerceAtLeast(0)
    // The empty pull space after the text has nothing to read in it.
    val pullSpace = if (continuousScrollView.pullNextEnabled) continuousScrollView.pullSpacePx else 0
    val textEnd = (maxScroll - pullSpace).coerceAtLeast(0)

    clearActiveSelection(dispatchEvent = true, forceEvent = true)
    val atEdge = if (direction > 0) from >= textEnd else from <= 0
    if (atEdge) {
      volumeScrollAtMs = 0L
      handleContinuousEdgePull(direction)
      return
    }

    val covered = if (readerFullscreen) 0 else chromeTopPx + chromeBottomPx
    // The last line or so stays on screen to read on from.
    val lineHeight = readerFontSizeSp * readerLineHeightMultiplier * resources.displayMetrics.scaledDensity
    val step = (layoutHeight - covered - lineHeight * VOLUME_SCROLL_OVERLAP_LINES)
      .roundToInt()
      .coerceAtLeast(layoutHeight / 3)
    val target = (from + step * direction).coerceIn(0, textEnd)
    volumeScrollTarget = target
    volumeScrollAtMs = now
    continuousScrollView.userDriven = true
    continuousScrollView.smoothScrollTo(0, target)
  }

  private fun stepFocusByKey(direction: Int) {
    // A sentence taller than the screen is read through before moving on.
    val bounds = continuousScrollView.focusScrollBounds
    val scroll = currentFocusScroll()
    val moreToRead = bounds != null && (if (direction > 0) scroll < bounds.last else scroll > bounds.first)
    if (bounds != null && moreToRead) {
      val step = (focusWindowBottom(withPanel = true) - focusWindowTop()) * FOCUS_KEY_SCROLL_RATIO
      focusScrollAnimator?.cancel()
      continuousScrollView.smoothScrollTo(
        0,
        (scroll + step * direction).roundToInt().coerceIn(bounds.first, bounds.last)
      )
      return
    }
    moveFocus(direction, byReader = true)
  }

  // ===== Paged mode's progress thumb =====
  //
  // Where the page is in its chapter: a short thumb sliding along the very
  // bottom edge as the page turns (following the finger), with no track
  // behind it. Full screen only: otherwise the scrubber shows where you are.
  // It fades once the page has settled, like scroll mode's thumb.

  private fun updatePagerThumb(position: Int, offset: Float) {
    val adapter = pageAdapter ?: return
    val page = adapter.pageAt(position) ?: return
    val count = page.chapterPageCount
    val index = page.chapterPageIndex
    if (count <= 1 || index < 0) {
      pagerThumbPageCount = 0
      invalidate()
      return
    }
    // Into the next page of the same chapter, the thumb follows; across a
    // chapter boundary it holds at the end until the turn lands.
    val next = adapter.pageAt(position + 1)
    val sameChapter = next != null && next.spineIndex == page.spineIndex && offset > 0f
    val progress = index + if (sameChapter) offset else 0f
    pagerThumbFraction = (progress / (count - 1)).coerceIn(0f, 1f)
    pagerThumbPageCount = count
    pagerThumbFadeAnimator?.cancel()
    pagerThumbAlpha = 1f
    removeCallbacks(pagerThumbFadeRunnable)
    postDelayed(pagerThumbFadeRunnable, SCROLLBAR_LINGER_MS)
    invalidate()
  }

  private fun fadePagerThumb() {
    pagerThumbFadeAnimator?.cancel()
    pagerThumbFadeAnimator = ValueAnimator.ofFloat(pagerThumbAlpha, 0f).apply {
      duration = SCROLLBAR_FADE_MS
      addUpdateListener { animator ->
        pagerThumbAlpha = animator.animatedValue as Float
        invalidate()
      }
      start()
    }
  }

  override fun dispatchDraw(canvas: android.graphics.Canvas) {
    super.dispatchDraw(canvas)
    drawPagerThumb(canvas)
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
      selectionLens?.draw(
        canvas,
        page = readerBackgroundColor(),
        dark = Color.luminance(themePalette.backgroundColor) < 0.4f
      ) { inside -> super.dispatchDraw(inside) }
    }
  }

  private fun drawPagerThumb(canvas: android.graphics.Canvas) {
    if (readerRenderMode != "paged" || pagerBySentence || !readerFullscreen || pagerThumbAlpha <= 0.01f || pagerThumbPageCount <= 1) return
    val trackLeft = pagePaddingH.toFloat()
    val trackLength = width - pagePaddingH * 2f
    if (trackLength <= 0f) return
    val thickness = dp(3f).toFloat()
    val thumbLength = (trackLength / pagerThumbPageCount).coerceIn(dp(28f).toFloat(), trackLength)
    val left = trackLeft + (trackLength - thumbLength) * pagerThumbFraction
    val bottom = height - dp(3f).toFloat()
    pagerThumbRect.set(left, bottom - thickness, left + thumbLength, bottom)
    pagerThumbPaint.color = themePalette.bodyTextColor
    pagerThumbPaint.alpha = (SCROLLBAR_THUMB_ALPHA * pagerThumbAlpha * 255).roundToInt().coerceIn(0, 255)
    canvas.drawRoundRect(pagerThumbRect, thickness / 2f, thickness / 2f, pagerThumbPaint)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (pages.isEmpty() && chapterBlocks.isNotEmpty() && layoutWidth > 0 && layoutHeight > 0) {
      repaginate(resetToFirstPage = pageAdapter == null)
    }
  }

  fun setBookManifest(manifest: Map<String, Any?>) {
    val previousEdgeStateEnabled = readerEdgeStateEnabled
    manifest.booleanValue("readerEdgeStateEnabled")?.let { enabled ->
      readerEdgeStateEnabled = enabled
    }
    manifest.stringValue("renderMode")?.let { mode ->
      setReaderRenderMode(mode)
    }
    manifest.stringValue("chapterTransitionDirection")?.let { direction ->
      setChapterTransitionDirection(direction)
    }
    bookManifest = manifest
    manifest.intValue("currentSpineIndex")?.let { spineIndex ->
      committedSpineIndex = spineIndex
    }
    if (previousEdgeStateEnabled != readerEdgeStateEnabled && pages.isNotEmpty()) {
      chapterTransitionDirection = "none"
      repaginate(resetToFirstPage = false)
    }
  }

  fun setChapterBlocks(blocks: List<Any?>) {
    val nextSignature = signatureForBlocks(blocks)

    if (chapterBlocksSignature == nextSignature) {
      chapterBlocks = blocks
      return
    }

    chapterBlocks = blocks
    chapterBlocksSignature = nextSignature
    if (chapterWindow.isNotEmpty()) {
      return
    }
    Log.d(TAG, "native blocks received: count=${blocks.size} signature=$nextSignature")
    repaginate(resetToFirstPage = true)
  }

  fun setChapterResources(resources: List<Any?>) {
    chapterResources = resources
  }

  fun setChapterWindow(chapters: List<Any?>) {
    val nextWindow = chapters.mapNotNull { raw ->
      val chapter = raw.asMap() ?: return@mapNotNull null
      val spineIndex = chapter.intValue("spineIndex") ?: return@mapNotNull null
      val blocks = chapter.listValue("blocks")
      if (blocks.isEmpty()) {
        return@mapNotNull null
      }

      ChapterWindowItem(
        role = chapter.stringValue("role") ?: "adjacent",
        spineIndex = spineIndex,
        href = chapter.stringValue("href") ?: "",
        path = chapter.stringValue("path") ?: "",
        title = chapter.stringValue("title")
          ?: chapter.stringValue("label")
          ?: "",
        blocks = blocks,
        resources = chapter.listValue("resources"),
        signature = signatureForBlocks(blocks)
      )
    }.sortedBy { it.spineIndex }

    val nextSignature = nextWindow.joinToString("|") { chapter ->
      "${chapter.role}:${chapter.spineIndex}:${chapter.href}:${chapter.path}:${chapter.title}:${chapter.signature}"
    }

    if (chapterWindowSignature == nextSignature) {
      chapterWindow = nextWindow
      return
    }

    val previousCurrentSignature = currentWindowItemSignature(chapterWindow)
    val nextCurrentSignature = currentWindowItemSignature(nextWindow)
    chapterWindow = nextWindow
    chapterWindowSignature = nextSignature

    val currentChapter = currentWindowItem(nextWindow)
    if (currentChapter != null) {
      chapterBlocks = currentChapter.blocks
      chapterResources = currentChapter.resources
      chapterBlocksSignature = currentChapter.signature
    }

    Log.d(
      TAG,
      "native chapter window received: chapters=${nextWindow.size} " +
        "current=${currentChapter?.spineIndex ?: "none"} signature=$nextSignature"
    )
    repaginate(resetToFirstPage = previousCurrentSignature != nextCurrentSignature)
  }

  fun setRestorePosition(position: Map<String, Any?>) {
    val nextSignature = signatureForRestorePosition(position)
    // A seek token marks a deliberate jump (tapping a checkpoint) as distinct
    // from the position echo JS pushes on every page event. Only a jump is
    // allowed to move the reader to a spot it already resolves to — which in
    // continuous mode is every in-chapter jump, since a "page" there is a whole
    // chapter.
    val nextSeekToken = position.stringValue("seekToken")?.takeIf { it.isNotBlank() } ?: ""
    val isSeek = nextSeekToken.isNotEmpty() && nextSeekToken != restoreSeekToken
    restoreSeekToken = nextSeekToken

    if (restorePositionSignature == nextSignature && !isSeek) {
      restorePosition = position
      return
    }

    restorePosition = position
    restorePositionSignature = nextSignature

    if (pages.isNotEmpty()) {
      post {
        applyRestorePositionToCurrentPagesIfPossible(force = isSeek)
      }
    }
  }

  fun setChapterTransitionDirection(direction: String) {
    chapterTransitionDirection = when (direction.lowercase().substringBefore(":")) {
      "next" -> "next"
      "previous" -> "previous"
      else -> "none"
    }
  }

  fun setReaderFontSize(fontSize: Double) {
    val nextFontSize = fontSize.toFloat().coerceIn(12f, 30f)
    if (readerFontSizeSp == nextFontSize) {
      return
    }

    readerFontSizeSp = nextFontSize
    chapterTransitionDirection = "none"
    repaginate(resetToFirstPage = false)
  }

  fun setReaderFont(spec: Map<String, Any?>?) {
    val nextFont = ReaderFont.from(spec)
    if (readerFont?.key == nextFont?.key) {
      return
    }

    readerFont = nextFont
    chapterTransitionDirection = "none"
    repaginate(resetToFirstPage = false)
  }

  fun setReaderLineHeight(lineHeight: Double) {
    val nextLineHeight = lineHeight.toFloat().coerceIn(1f, 2.6f)
    if (readerLineHeightMultiplier == nextLineHeight) {
      return
    }

    readerLineHeightMultiplier = nextLineHeight
    chapterTransitionDirection = "none"
    repaginate(resetToFirstPage = false)
  }

  fun setReaderTheme(theme: String) {
    val nextTheme = if (theme.lowercase() == "dark") "dark" else "light"
    if (readerTheme == nextTheme) {
      return
    }

    readerTheme = nextTheme
    themePalette = readerThemePaletteFromTokens(readerThemeTokens, readerTheme == "dark")
    setReaderBackgroundColors()
    updateHighlightColorsForTheme()
    chapterTransitionDirection = "none"
    repaginate(resetToFirstPage = false)
  }

  fun setThemeTokens(tokens: Map<String, Any?>) {
    readerThemeTokens = tokens
    val nextPalette = readerThemePaletteFromTokens(tokens, readerTheme == "dark")
    if (themePalette == nextPalette) {
      return
    }

    themePalette = nextPalette
    setReaderBackgroundColors()
    updateHighlightColorsForTheme()
    chapterTransitionDirection = "none"
    repaginate(resetToFirstPage = false)
  }

  fun setReaderRenderMode(mode: String) {
    val nextMode = when (mode.lowercase()) {
      "continuous", "vertical", "scroll", "scrolling" -> "continuous"
      "focus", "beam" -> "focus"
      else -> "paged"
    }
    if (readerRenderMode == nextMode) {
      return
    }

    val wasFocus = isFocusMode()
    noteFocusLeft()
    if (wasFocus || nextMode == "focus") coverPage(FOCUS_COVER_FADE_MS)
    focusEntering = nextMode == "focus" && !reduceMotion
    readerRenderMode = nextMode
    updateRenderModeVisibility()
    applyPageTurnStyle()
    chapterTransitionDirection = "none"
    clearActiveSelection(dispatchEvent = false)
    focusScrollAnimator?.cancel()
    continuousPageView.focusPanelOpen = false
    continuousPageView.spokenRange = null
    continuousScrollView.swipeNavigationEnabled = isFocusMode() && focusSwipeEnabled
    continuousScrollView.focusScrollBounds = null
    continuousScrollView.edgePullEnabled = readerRenderMode == "continuous"
    updateFocusLift(animated = false)
    revealWordExtent = null
    wordRevealLiftPx = 0f
    viewPager.animate().cancel()
    viewPager.translationY = 0f
    // JS refreshes restorePosition on every page event, so resetting through
    // the restore path re-lands the reader at the current position in the new
    // mode's geometry (page for paged, scroll offset for continuous).
    repaginate(resetToFirstPage = true)
  }

  // ===== Song mode =====
  // A song playing with timed lyrics: the line being sung is lit (the others
  // dimmed, EpubPageView.songLitBlockIds) and kept a third of the way down.
  // After a scroll by hand the view waits a few seconds before following
  // again, unless `follow` changes (the back / next buttons), which follows
  // at once.
  fun setSongLine(line: Map<String, Any?>) {
    val enabled = line.isNotEmpty()
    val ids = (line["blockIds"] as? List<*>)?.mapNotNull { it as? String }.orEmpty()
    val follow = (line["follow"] as? Number)?.toInt() ?: 0
    continuousPageView.songLitBlockIds = if (enabled) ids.toSet() else null
    val forced = follow != songLineFollowToken
    songLineFollowToken = follow
    val changed = ids != songLineBlockIds
    songLineBlockIds = ids
    if (!enabled || ids.isEmpty() || readerRenderMode != "continuous") return
    if (!changed && !forced) return
    if (!forced && SystemClock.uptimeMillis() - songLastUserScrollAt < SONG_RESUME_FOLLOW_MS) return
    if (forced) songLastUserScrollAt = 0L
    scrollToSongLine()
  }

  /** The scroll that keeps the sung line a third of the way down; null with no line on. */
  private fun songLineScrollTarget(page: ReaderPage, maxScroll: Int): Int? {
    val ids = songLineBlockIds.toSet()
    if (ids.isEmpty()) return null
    var top: Int? = null
    var bottom: Int? = null
    var y = continuousTextTop()
    for (block in page.blocks) {
      y += block.marginTop
      val height = if (block.type == "image") block.imageHeight else block.textLayout?.height ?: 0
      if (block.blockId in ids) {
        top = minOf(top ?: y, y)
        bottom = maxOf(bottom ?: (y + height), y + height)
      }
      y += height + block.marginBottom
    }
    if (top == null || bottom == null) return null
    return ((top + bottom) / 2 - layoutHeight / 3).coerceIn(0, maxScroll)
  }

  private fun scrollToSongLine() {
    val page = pages.getOrNull(continuousPageIndex) ?: return
    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    val target = songLineScrollTarget(page, (contentHeight - layoutHeight).coerceAtLeast(0)) ?: return
    val from = continuousScrollView.scrollY
    songScrollAnimator?.cancel()
    if (abs(target - from) < 2) return
    // This scroll is the reader's own, not the reader's hand (a touch since
    // left userDriven on).
    continuousScrollView.userDriven = false
    songScrollAnimator = ValueAnimator.ofInt(from, target).apply {
      duration = FOCUS_SCROLL_DURATION_MS
      interpolator = PathInterpolator(0.33f, 1f, 0.68f, 1f)
      addUpdateListener { animator ->
        continuousScrollView.scrollTo(0, animator.animatedValue as Int)
      }
      start()
    }
  }

  private fun isFocusMode(): Boolean {
    return readerRenderMode == "focus"
  }

  // Both continuous and focus modes lay the chapter out as one vertical scroll.
  private fun isVerticalLayoutMode(): Boolean {
    return readerRenderMode == "continuous" || readerRenderMode == "focus"
  }

  fun setInterfaceStrings(strings: Map<String, Any?>) {
    val language = strings["language"] as? String
    val changed = ReaderText.setStrings(context, language, strings - "language")
    if (changed) {
      ListenSessionService.refreshStrings(context)
    }
    // Only the book-finished page draws ReaderText inside the view, and its
    // chapter fallback is baked in at pagination, so repaginate when it shows.
    if (changed && readerEdgeStateEnabled && pages.isNotEmpty()) {
      chapterTransitionDirection = "none"
      repaginate(resetToFirstPage = false)
    }
  }

  fun setReaderEdgeStateEnabled(enabled: Boolean) {
    if (readerEdgeStateEnabled == enabled) {
      return
    }

    readerEdgeStateEnabled = enabled
    chapterTransitionDirection = "none"
    if (pages.isNotEmpty()) {
      repaginate(resetToFirstPage = false)
    }
  }

  fun setHighlightTerms(terms: List<Any?>) {
    val nextTerms = normalizeHighlightTerms(terms)
    if (highlightTerms == nextTerms) {
      return
    }

    highlightTerms = nextTerms
    highlightMatcher = HighlightMatcher(nextTerms)
    rebuildSavedHighlightRanges()
    refreshEdgeStatesForCurrentPages()
  }

  fun setHighlightStrengths(strengths: Map<String, Any?>) {
    val next = strengths.mapNotNull { (term, value) ->
      val strength = (value as? Number)?.toFloat() ?: return@mapNotNull null
      term.trim().takeIf { it.isNotEmpty() }?.let { it to strength.coerceIn(0f, 1f) }
    }.toMap()
    if (next == highlightStrengths) {
      return
    }
    // A word whose strength dropped loses pixels from where it was drawn; one
    // that came back (looked up again) is simply drawn in full.
    val now = System.currentTimeMillis()
    next.forEach { (term, strength) ->
      val drawn = highlightStrengths[term] ?: 1f
      if (strength < drawn - 0.001f) savedFadeFrom[term] = drawn to now
    }
    savedFadeFrom.keys.retainAll { term -> next.containsKey(term) }
    highlightStrengths = next
    rebuildSavedHighlightRanges()
  }

  // A saved box still losing pixels: (strength it is leaving, progress 0..1).
  private fun savedFadeProgress(range: TextRange): Pair<Float, Float>? {
    val term = range.term ?: return null
    val (from, at) = savedFadeFrom[term] ?: return null
    val progress = (System.currentTimeMillis() - at) / SAVED_FADE_MS
    if (progress >= 1f) return null
    return from to progress.coerceAtLeast(0f)
  }

  fun setLevelTerms(terms: List<Any?>) {
    val nextTerms = normalizeLevelTerms(terms)
    if (levelTerms == nextTerms) {
      return
    }

    levelTerms = nextTerms
    levelMatcher = HighlightMatcher(nextTerms.map { it.text })
    levelWeights = FloatArray(nextTerms.size) { index -> nextTerms[index].weight }
    levelPinyins = Array(nextTerms.size) { index -> nextTerms[index].pinyin }
    levelGlosses = Array(nextTerms.size) { index -> nextTerms[index].gloss }
    levelAnnotationOnlyFlags = BooleanArray(nextTerms.size) { index -> nextTerms[index].annotationOnly }
    levelReinforcedFlags = BooleanArray(nextTerms.size) { index -> nextTerms[index].reinforced }
    rebuildLevelUnderlineRanges()
  }

  fun setExposureTerms(terms: List<Any?>) {
    val nextTerms = terms
      .mapNotNull { entry -> (entry as? String)?.trim()?.takeIf { it.isNotEmpty() } }
      .distinct()
      .sortedWith(compareByDescending<String> { it.length }.thenBy { it })
    if (exposureTerms == nextTerms) {
      return
    }
    exposureTerms = nextTerms
    exposureMatcher = HighlightMatcher(nextTerms)
    rebuildExposureRanges(pages)
  }

  private fun rebuildExposureRanges(sourcePages: List<ReaderPage>) {
    val built = buildHighlightRanges(sourcePages, exposureMatcher, "exposure")
    // A sampled word inside a phrase the level terms mark ("gave" in "gave
    // up", underlined or not) was read as part of the phrase: not credited.
    val hasPhrases = levelTerms.any { isPhraseTerm(it.text) }
    if (!hasPhrases) {
      exposureRangesByPage = built.rangesByPage
      exposureTermsByPage = built.termsByPage
      return
    }
    val rangesByPage = built.rangesByPage.mapValues { (pageIndex, ranges) ->
      withoutRangesInsidePhrases(
        ranges,
        levelRangesByPage[pageIndex].orEmpty().filter { isPhraseTerm(it.term) },
        blockOf = { it.blockId },
        startOf = { it.sourceStartOffset },
        endOf = { it.sourceEndOffset }
      )
    }.filterValues { it.isNotEmpty() }
    exposureRangesByPage = rangesByPage
    exposureTermsByPage = rangesByPage.mapValues { (_, ranges) ->
      ranges.mapNotNull { it.term }.distinct()
    }
  }

  // Toggle pinyin annotations above underlined words. Repaginate so the line
  // spacing reserves (or releases) the ruby row of space above each line.
  fun setShowPinyin(enabled: Boolean) {
    if (showPinyin == enabled) {
      return
    }
    coverPage()
    showPinyin = enabled
    // The adapter is reused across repaginations (only created when null), so its
    // own flags won't pick up the change unless we push them here.
    pageAdapter?.setAnnotations(showPinyin, showGloss)
    repaginate(resetToFirstPage = false)
  }

  // Pinyin or translations coming or going moves every line: the page as it
  // was fades off the new one instead of flipping to it.
  private var pageCover: ViewCover? = null
  private val dropPageCover = Runnable { uncoverPage(0L) }
  private var pageCoverFadeMs = PAGE_COVER_FADE_MS

  private fun coverPage(fadeMs: Long = PAGE_COVER_FADE_MS) {
    pageCoverFadeMs = fadeMs
    if (reduceMotion || pages.isEmpty() || !isShown || ScreenCrossfade.isActive || pageCover != null) return
    pageCover = ViewCover.over(this)
    if (pageCover != null) mainHandler.postDelayed(dropPageCover, PAGE_COVER_TIMEOUT_MS)
  }

  private fun uncoverPage(durationMs: Long) {
    val cover = pageCover ?: return
    pageCover = null
    mainHandler.removeCallbacks(dropPageCover)
    if (durationMs > 0L) cover.fadeOut(durationMs) else cover.remove()
  }

  fun setTappedTerms(terms: List<Any?>) {
    val next = mutableMapOf<String, Long>()
    terms.forEach { item ->
      val map = item as? Map<*, *>
      val text = ((map?.get("text") ?: item) as? String)?.trim()?.takeIf { it.isNotEmpty() } ?: return@forEach
      val at = (map?.get("at") as? Number)?.toLong() ?: 0L
      next[text] = maxOf(next[text] ?: 0L, at)
    }
    if (next == tappedTerms) return
    tappedTerms = next
    invalidateVisiblePageHighlights()
  }

  // How far a level underline has dissolved: 0 untapped, rising to 1 over
  // TAP_DISSOLVE_MS after the tap, then staying dotted.
  fun setReduceMotion(enabled: Boolean) {
    if (reduceMotion == enabled) return
    reduceMotion = enabled
    applyPageTurnStyle()
    if (enabled && levelRevealKind != RevealKind.NONE) {
      levelRevealKind = RevealKind.NONE
      invalidateVisiblePageHighlights()
    }
  }

  // Play the word-help wave on the page in front of the reader. It starts on
  // that page's next frame, so a page still being laid out doesn't miss it.
  private fun armLevelReveal(kind: RevealKind) {
    if (kind == RevealKind.NONE || reduceMotion) return
    // A full wave already under way isn't cut back to annotations only.
    val running = levelRevealState()
    levelRevealKind = if (running?.underlines == true) RevealKind.FULL else kind
    levelRevealArmedAt = SystemClock.uptimeMillis()
    levelRevealStartedAt = 0L
  }

  // The running wave, or null when there is none (or it has ended). Page views
  // call this as they draw level marks.
  private fun levelRevealState(): LevelReveal? {
    val kind = levelRevealKind
    if (kind == RevealKind.NONE || reduceMotion) return null
    val now = SystemClock.uptimeMillis()
    if (levelRevealStartedAt == 0L) {
      if (now - levelRevealArmedAt > RevealWave.ARM_TIMEOUT_MS) {
        levelRevealKind = RevealKind.NONE
        return null
      }
      levelRevealStartedAt = now
    }
    val reveal = LevelReveal(now - levelRevealStartedAt, underlines = kind == RevealKind.FULL)
    if (RevealWave.isDone(reveal)) {
      levelRevealKind = RevealKind.NONE
      return null
    }
    return reveal
  }

  // The level marks on the page in front of the reader (the whole chapter
  // in the vertical modes), for deciding whether a change plays the wave.
  private fun visibleLevelMarks(rangesByPage: Map<Int, List<TextRange>>): List<RevealWave.Mark> {
    val page = if (isVerticalLayoutMode()) {
      pages.getOrNull(continuousPageIndex)
    } else {
      pageAdapter?.pageAt(viewPager.currentItem)
    } ?: return emptyList()
    return rangesByPage[page.pageIndex].orEmpty().map { range ->
      RevealWave.Mark(
        key = "${range.spineIndex}|${range.blockId}|${range.sourceStartOffset}|${range.sourceEndOffset}",
        weight = range.levelWeight,
        reinforced = range.levelReinforced,
        underlined = !range.annotationOnly,
        annotated = (showPinyin && !range.pinyin.isNullOrBlank()) || (showGloss && !range.gloss.isNullOrBlank())
      )
    }
  }

  private fun levelTapProgress(range: TextRange): Float {
    val term = range.term ?: return 0f
    val at = tappedTerms[term] ?: return 0f
    val elapsed = System.currentTimeMillis() - at
    return (elapsed.toFloat() / TAP_DISSOLVE_MS).coerceIn(0f, 1f)
  }

  // Toggle short translations under annotated words. Repaginate so the line
  // spacing reserves (or releases) the row of space below each line.
  // Mark the sentence of the tapped word while its translation shows in the
  // panel; it fades with the lookup (clearActiveSelection). Off clears the mark.
  private var showContextSentence = false
  private var contextSentence: ContextSentence? = null

  fun setShowContextSentence(enabled: Boolean) {
    if (showContextSentence == enabled) return
    showContextSentence = enabled
    if (!enabled) applyContextSentence(null)
  }

  private fun applyContextSentence(sentence: ContextSentence?) {
    if (contextSentence == sentence) return
    val wasShowing = contextSentence != null
    val runningFade = contextSentenceFadeAnimator
    contextSentenceFadeAnimator = null
    runningFade?.cancel()
    contextSentenceFadeIn?.cancel()
    contextSentenceFadeIn = null
    contextSentence = sentence
    pageAdapter?.updateContextSentence(recyclerView(), sentence)
    continuousPageView.contextSentence = sentence
    // The rest of the page steps back over a moment rather than at once; a
    // sentence that takes over from another (or from one fading out) carries
    // on from where the fade stood.
    val from = if (wasShowing) contextSentenceFadeValue else 0f
    if (sentence == null || from >= 1f) {
      setContextSentenceFade(1f)
      return
    }
    setContextSentenceFade(from)
    contextSentenceFadeIn = ValueAnimator.ofFloat(from, 1f).apply {
      duration = (180L * (1f - from)).toLong().coerceAtLeast(1L)
      addUpdateListener { setContextSentenceFade(it.animatedValue as Float) }
      start()
    }
  }

  // Fades the focus out, then drops the sentence. A new sentence (another word
  // tapped) cancels the fade and comes back to full strength.
  private var contextSentenceFadeAnimator: ValueAnimator? = null
  private var contextSentenceFadeIn: ValueAnimator? = null
  private var contextSentenceFadeValue = 1f

  private fun fadeOutContextSentence() {
    if (contextSentence == null || contextSentenceFadeAnimator != null) return
    contextSentenceFadeIn?.cancel()
    contextSentenceFadeIn = null
    val animator = ValueAnimator.ofFloat(contextSentenceFadeValue, 0f).apply {
      duration = 260L
      addUpdateListener { setContextSentenceFade(it.animatedValue as Float) }
    }
    animator.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (contextSentenceFadeAnimator !== animator) return
        contextSentenceFadeAnimator = null
        applyContextSentence(null)
      }
    })
    contextSentenceFadeAnimator = animator
    animator.start()
  }

  private fun setContextSentenceFade(fade: Float) {
    contextSentenceFadeValue = fade
    pageAdapter?.updateContextSentenceFade(recyclerView(), fade)
    continuousPageView.contextSentenceFade = fade
  }

  fun setShowGloss(enabled: Boolean) {
    if (showGloss == enabled) {
      return
    }
    coverPage()
    showGloss = enabled
    pageAdapter?.setAnnotations(showPinyin, showGloss)
    repaginate(resetToFirstPage = false)
  }

  fun setClearSelectionToken(token: Int) {
    if (lastClearSelectionToken == token) {
      return
    }

    lastClearSelectionToken = token
    clearActiveSelection(dispatchEvent = false)
  }

  private fun repaginate(resetToFirstPage: Boolean) {
    val windowSnapshot = chapterWindow.takeIf { it.isNotEmpty() }
      ?: currentChapterWindowFromBlocks()

    if (layoutWidth <= 0 || layoutHeight <= 0 || windowSnapshot.isEmpty()) {
      return
    }

    val generation = paginationGeneration + 1
    paginationGeneration = generation
    paginationTask?.cancel(true)
    ScreenCrossfade.layoutStarted(this)

    val layoutWidthSnapshot = layoutWidth
    val layoutHeightSnapshot = layoutHeight
    val pagedChromeBottomSnapshot = chromeBottomPx
    val fontSizeSnapshot = readerFontSizeSp
    val lineHeightSnapshot = readerLineHeightMultiplier
    val fontSnapshot = readerFont
    val isDarkSnapshot = readerTheme == "dark"
    val appContext = context.applicationContext ?: context
    // Room between lines for the annotation rows (pinyin above a line, gloss
    // below it), scaled to the body font. 0 when both are off.
    val rubySpaceSnapshot = annotationSpacePx(
      fontSizeSnapshot * resources.displayMetrics.density,
      showPinyin,
      showGloss
    )
    val textLocaleSnapshot = when (bookManifest.stringValue("language")?.lowercase()?.take(2)) {
      "ko" -> Locale.KOREAN
      "zh" -> Locale.CHINESE
      "en" -> Locale.ENGLISH
      else -> null
    }
    val previousPages = pages
    // The page showing now. Scroll and focus modes show one chapter at
    // continuousPageIndex; the pager's item is paged mode's and stays at 0
    // there. Reading it in focus mode sent a relayout right after a chapter
    // turn (the neighbour prefetch adding the next chapter) back to the
    // window's first chapter.
    val shownIndex = if (isVerticalLayoutMode()) continuousPageIndex else viewPager.currentItem
    val previousPage = pages.getOrNull(shownIndex)
    val previousLogicalPage = logicalPageForDisplayPosition(shownIndex)
    val switchPending = pendingChapterSwitch
    val chapterSwitch = resetToFirstPage || switchPending != null
    val transitionDirection = chapterTransitionDirection.takeIf { it != "none" } ?: switchPending ?: "none"
    val backgroundColor = readerBackgroundColor()
    val themePaletteSnapshot = themePalette
    val renderModeSnapshot = readerRenderMode
    val sentencePagesSnapshot = sentencePages
    chapterTransitionDirection = "none"
    pendingChapterSwitch = if (chapterSwitch) transitionDirection else null

    // Park (or clear) the backward-entry intent here, synchronously, so it
    // survives even if this pagination's background task is cancelled and
    // superseded before applyPaginatedPages runs — and so a later repagination in
    // the same transition (the async prefetch window refill, which no longer
    // carries transitionDirection) still lands the beam on the chapter's last
    // sentence. Only a chapter switch (resetToFirstPage) touches it; in-chapter
    // rebinds (font, theme, prefetch refill) leave a parked intent intact.
    if (chapterSwitch) {
      pendingFocusLandAtEndSpine = if (renderModeSnapshot == "focus" && transitionDirection == "previous") {
        currentWindowItem(windowSnapshot)?.spineIndex
      } else {
        null
      }
    }

    paginationTask = paginationExecutor.submit {
      val startedAt = SystemClock.elapsedRealtime()
      val paginationResult = try {
        val paginator = EpubPaginator(
          pageWidth = layoutWidthSnapshot,
          pageHeight = layoutHeightSnapshot,
          paddingH = pagePaddingH,
          paddingV = pagePaddingV,
          fontSizeSp = fontSizeSnapshot,
          lineHeightMult = lineHeightSnapshot,
          isDark = isDarkSnapshot,
          readerTextColor = themePaletteSnapshot.bodyTextColor,
          context = appContext,
          readerMutedTextColor = themePaletteSnapshot.mutedTextColor,
          rubySpacePx = rubySpaceSnapshot,
          textLocale = textLocaleSnapshot,
          // Paged: the bottom controls' room below the page margin (the top's
          // is left by the JS layout).
          paddingBottom = if (renderModeSnapshot == "paged") dp(16f) + pagedChromeBottomSnapshot else pagePaddingV,
          readerFont = fontSnapshot
        )
        val layoutKey = listOf(
          renderModeSnapshot, sentencePagesSnapshot, layoutWidthSnapshot, layoutHeightSnapshot, pagedChromeBottomSnapshot,
          fontSizeSnapshot, lineHeightSnapshot, isDarkSnapshot, themePaletteSnapshot.bodyTextColor,
          themePaletteSnapshot.mutedTextColor,
          rubySpaceSnapshot, textLocaleSnapshot, fontSnapshot?.key
        ).joinToString("|")
        if (renderModeSnapshot == "continuous" || renderModeSnapshot == "focus") {
          buildContinuousChapterWindow(paginator, windowSnapshot, layoutKey)
        } else {
          paginateChapterWindow(paginator, windowSnapshot, layoutKey, sentencePagesSnapshot)
        }
      } catch (_: CancellationException) {
        return@submit
      }
      val elapsed = SystemClock.elapsedRealtime() - startedAt
      Log.d(
        TAG,
        "pagination done: generation=$generation chapters=${paginationResult.chapterCount} " +
          "pages=${paginationResult.pages.size} elapsedMs=$elapsed"
      )

      mainHandler.post {
        if (generation != paginationGeneration) {
          return@post
        }

        val install = {
          pendingChapterSwitch = null
          applyPaginatedPages(
            paginationResult = paginationResult,
            previousPages = previousPages,
            previousPage = previousPage,
            previousLogicalPage = previousLogicalPage,
            resetToFirstPage = chapterSwitch,
            transitionDirection = transitionDirection,
            backgroundColor = backgroundColor,
            themePaletteSnapshot = themePaletteSnapshot
          )
          // Once the new pages have had a frame to be drawn in.
          postOnAnimation {
            ScreenCrossfade.layoutSettled(this@NativeEpubReaderView)
            uncoverPage(pageCoverFadeMs)
          }
          Unit
        }
        // Swapping the pages under a page turn stops it part-way. Wait for
        // the pager to rest (see onPageScrollStateChanged).
        if (
          renderModeSnapshot == "paged" &&
          pageAdapter != null &&
          viewPager.scrollState != ViewPager2.SCROLL_STATE_IDLE
        ) {
          pendingPagedInstall = generation to install
        } else {
          pendingPagedInstall = null
          install()
        }
      }
    }
  }

  private fun runPendingPagedInstall() {
    val (generation, install) = pendingPagedInstall ?: return
    pendingPagedInstall = null
    if (generation == paginationGeneration && viewPager.scrollState == ViewPager2.SCROLL_STATE_IDLE) {
      install()
    }
  }

  // A chapter's laid-out pages: from the cache when this chapter was laid out
  // with the same settings before.
  private fun cachedChapterLayout(
    layoutKey: String,
    chapter: ChapterWindowItem,
    build: () -> List<ReaderPage>
  ): List<ReaderPage> {
    val key = "$layoutKey|${chapter.spineIndex}|${chapter.signature}"
    chapterLayoutCache[key]?.let { return it }
    val built = build()
    chapterLayoutCache[key] = built
    return built
  }

  private fun paginateChapterWindow(
    paginator: EpubPaginator,
    chapters: List<ChapterWindowItem>,
    layoutKey: String,
    bySentence: Boolean
  ): PaginationResult {
    val nextPages = mutableListOf<ReaderPage>()
    val ranges = mutableListOf<ChapterPageRange>()
    val totalSpineItems = bookManifest.intValue("totalSpineItems")
      ?: (chapters.maxOfOrNull { chapter -> chapter.spineIndex }?.plus(1) ?: 0)

    chapters.forEach { chapter ->
      val chapterPages = attachEdgeStateToChapterPages(
        pages = cachedChapterLayout(layoutKey, chapter) {
          if (bySentence) paginator.paginateSentences(chapter.blocks) else paginator.paginate(chapter.blocks)
        },
        edgeState = edgeStateForChapter(chapter, totalSpineItems)
      )
      val pageCount = chapterPages.size
      val startIndex = nextPages.size

      chapterPages.forEachIndexed { localIndex, page ->
        nextPages.add(
          page.copy(
            pageIndex = nextPages.size,
            spineIndex = chapter.spineIndex,
            href = chapter.href,
            path = chapter.path,
            chapterPageIndex = localIndex,
            chapterPageCount = pageCount
          )
        )
      }

      ranges.add(
        ChapterPageRange(
          spineIndex = chapter.spineIndex,
          href = chapter.href,
          path = chapter.path,
          startIndex = startIndex,
          pageCount = pageCount
        )
      )
    }

    return PaginationResult(
      pages = nextPages.ifEmpty { listOf(ReaderPage(0, emptyList())) },
      ranges = ranges,
      chapterCount = chapters.size
    )
  }

  private fun buildContinuousChapterWindow(
    paginator: EpubPaginator,
    chapters: List<ChapterWindowItem>,
    layoutKey: String
  ): PaginationResult {
    val nextPages = mutableListOf<ReaderPage>()
    val ranges = mutableListOf<ChapterPageRange>()
    val totalSpineItems = bookManifest.intValue("totalSpineItems")
      ?: (chapters.maxOfOrNull { chapter -> chapter.spineIndex }?.plus(1) ?: 0)

    chapters.forEach { chapter ->
      val continuousPage = cachedChapterLayout(layoutKey, chapter) {
        listOf(paginator.buildContinuousPage(chapter.blocks))
      }
        .first()
        .copy(edgeState = edgeStateForChapter(chapter, totalSpineItems))
      val startIndex = nextPages.size

      nextPages.add(
        continuousPage.copy(
          pageIndex = startIndex,
          spineIndex = chapter.spineIndex,
          href = chapter.href,
          path = chapter.path,
          chapterPageIndex = 0,
          chapterPageCount = 1
        )
      )

      ranges.add(
        ChapterPageRange(
          spineIndex = chapter.spineIndex,
          href = chapter.href,
          path = chapter.path,
          startIndex = startIndex,
          pageCount = 1
        )
      )
    }

    return PaginationResult(
      pages = nextPages.ifEmpty { listOf(ReaderPage(0, emptyList())) },
      ranges = ranges,
      chapterCount = chapters.size
    )
  }

  private fun attachEdgeStateToChapterPages(
    pages: List<ReaderPage>,
    edgeState: ReaderEdgeState?
  ): List<ReaderPage> {
    if (edgeState == null || pages.isEmpty()) {
      return pages
    }

    val lastPage = pages.last()
    val shouldUseSeparateEdgePage = (
      lastPage.blocks.isNotEmpty() &&
        renderedContentBottom(lastPage) > edgeContentTopLimit()
      )

    return if (shouldUseSeparateEdgePage) {
      pages + ReaderPage(
        pageIndex = pages.size,
        blocks = emptyList(),
        edgeState = edgeState
      )
    } else {
      pages.dropLast(1) + lastPage.copy(edgeState = edgeState)
    }
  }

  private fun edgeStateForChapter(
    chapter: ChapterWindowItem,
    totalSpineItems: Int
  ): ReaderEdgeState? {
    if (!readerEdgeStateEnabled) {
      return null
    }

    if (totalSpineItems <= 0) {
      return null
    }

    val isLastChapter = chapter.spineIndex >= totalSpineItems - 1
    if (!isLastChapter) {
      return null
    }

    val chapterTitle = chapter.title.ifBlank { ReaderText.chapterNumber(chapter.spineIndex + 1) }
    val bookTitle = bookManifest.stringValue("title")
      ?: bookManifest.stringValue("currentBookTitle")
      ?: ""

    return ReaderEdgeState(
      kind = ReaderEdgeKind.BOOK_FINISHED,
      chapterTitle = chapterTitle,
      bookTitle = bookTitle.ifBlank { chapterTitle },
      chapterCount = totalSpineItems,
      savedWordCount = highlightTerms.size
    )
  }

  private fun renderedContentBottom(page: ReaderPage): Int {
    var yOffset = pagePaddingV

    page.blocks.forEach { block ->
      yOffset += block.marginTop
      yOffset += if (block.type == "image") {
        block.imageHeight
      } else {
        block.textLayout?.height ?: 0
      }
      yOffset += block.marginBottom
    }

    return yOffset
  }

  private fun edgeContentTopLimit(): Int {
    return (layoutHeight - dp(300f)).coerceAtLeast(pagePaddingV + dp(160f))
  }

  private fun currentChapterWindowFromBlocks(): List<ChapterWindowItem> {
    if (chapterBlocks.isEmpty()) {
      return emptyList()
    }

    val spineIndex = bookManifest.intValue("currentSpineIndex") ?: 0
    return listOf(
      ChapterWindowItem(
        role = "current",
        spineIndex = spineIndex,
        href = bookManifest.stringValue("currentSpineHref") ?: "",
        path = bookManifest.stringValue("currentSpinePath") ?: "",
        title = bookManifest.stringValue("currentChapterTitle")
          ?: bookManifest.stringValue("currentSpineTitle")
          ?: "",
        blocks = chapterBlocks.toList(),
        resources = chapterResources.toList(),
        signature = chapterBlocksSignature.ifBlank { signatureForBlocks(chapterBlocks) }
      )
    )
  }

  private fun currentWindowItem(chapters: List<ChapterWindowItem>): ChapterWindowItem? {
    return chapters.firstOrNull { chapter -> chapter.role == "current" }
      ?: bookManifest.intValue("currentSpineIndex")?.let { spineIndex ->
        chapters.firstOrNull { chapter -> chapter.spineIndex == spineIndex }
      }
  }

  private fun currentWindowItemSignature(chapters: List<ChapterWindowItem>): String {
    val current = currentWindowItem(chapters) ?: return ""
    return "${current.spineIndex}:${current.href}:${current.path}:${current.title}:${current.signature}"
  }

  private fun firstDisplayIndexForCurrentChapter(candidatePages: List<ReaderPage>): Int? {
    val currentSpineIndex = bookManifest.intValue("currentSpineIndex")
    if (currentSpineIndex != null) {
      candidatePages.indexOfFirst { page -> page.spineIndex == currentSpineIndex }
        .takeIf { it >= 0 }
        ?.let { return it }
    }

    return candidatePages.indices.firstOrNull()
  }

  private fun pageIndexForPreviousPage(
    candidatePages: List<ReaderPage>,
    previousPage: ReaderPage?,
    previousLogicalPage: Int
  ): Int {
    if (candidatePages.isEmpty()) {
      return 0
    }

    val previousSpineIndex = previousPage?.spineIndex
    if (previousSpineIndex != null) {
      val sameChapterPage = candidatePages.indexOfFirst { page ->
        page.spineIndex == previousSpineIndex &&
          page.chapterPageIndex == previousPage.chapterPageIndex
      }
      if (sameChapterPage >= 0) {
        return sameChapterPage
      }

      val firstBlockId = previousPage.blocks.firstOrNull()?.blockId
      if (!firstBlockId.isNullOrBlank()) {
        val blockMatch = candidatePages.indexOfFirst { page ->
          page.spineIndex == previousSpineIndex &&
            page.blocks.any { block -> block.blockId == firstBlockId }
        }
        if (blockMatch >= 0) {
          return blockMatch
        }
      }
    }

    val currentSpineIndex = bookManifest.intValue("currentSpineIndex")
    if (currentSpineIndex != null) {
      val sameLogicalPage = candidatePages.indexOfFirst { page ->
        page.spineIndex == currentSpineIndex &&
          page.chapterPageIndex == previousLogicalPage
      }
      if (sameLogicalPage >= 0) {
        return sameLogicalPage
      }
    }

    return previousLogicalPage.coerceIn(0, candidatePages.lastIndex)
  }

  // The index into `pages` of a pager position (they differ only while a
  // chapter transition is animating over the old and new pages together).
  private fun logicalDisplayIndex(position: Int): Int =
    if (isChapterTransitionAnimating) position - pagePositionOffset else position

  // Where the page showing sits in the new pages, when it is a page of the
  // open chapter and the new pages hold that same laid-out page (the window
  // moved on a chapter, or a neighbour came in). The reader stays on it.
  private fun displayIndexOfSameLayout(candidatePages: List<ReaderPage>, showing: ReaderPage?): Int? {
    val spineIndex = showing?.spineIndex ?: return null
    if (showing.blocks.isEmpty() || spineIndex != bookManifest.intValue("currentSpineIndex")) {
      return null
    }
    return candidatePages.indexOfFirst { page ->
      page.spineIndex == spineIndex &&
        page.chapterPageIndex == showing.chapterPageIndex &&
        page.blocks === showing.blocks
    }.takeIf { it >= 0 }
  }

  private fun applyPaginatedPages(
    paginationResult: PaginationResult,
    previousPages: List<ReaderPage>,
    previousPage: ReaderPage?,
    previousLogicalPage: Int,
    resetToFirstPage: Boolean,
    transitionDirection: String,
    backgroundColor: Int,
    themePaletteSnapshot: ReaderThemePalette
  ) {
    val nextPages = paginationResult.pages
    // Paged: the page showing now. The reader may have turned on while these
    // pages were being laid out, so where they were when it started (and the
    // position JS last sent) can be a page or two behind.
    val showingPage = if (isVerticalLayoutMode() || pageAdapter == null) {
      null
    } else {
      pages.getOrNull(logicalDisplayIndex(viewPager.currentItem))
    }
    val sameLayoutPage = displayIndexOfSameLayout(nextPages, showingPage)
    val restorePage = sameLayoutPage ?: pageIndexForRestorePosition(nextPages)
    // Where the reader is right now, to the character (the old pages are
    // still the ones showing): a relayout that keeps the chapter (font size,
    // line height, theme, size) lands back on it. It beats restorePosition
    // when that only echoes the page already showing, whose page number is
    // from the old layout. A position that names somewhere else is a jump
    // still on its way, and wins.
    val anchor = if (resetToFirstPage) null else currentReadingAnchor()
    val restoreNamesShownPage = showingPage != null &&
      restorePosition.intValue("spineIndex") == showingPage.spineIndex &&
      restorePosition.intValue("pageIndex") == showingPage.chapterPageIndex
    val anchorPage = if (
      anchor != null &&
      sameLayoutPage == null &&
      !isVerticalLayoutMode() &&
      (restorePage == null || restoreNamesShownPage)
    ) {
      pageIndexForAnchor(nextPages, anchor.spineIndex, anchor.blockId, anchor.offset)
    } else {
      null
    }
    // Focus mode was just left: back to the sentence it was on.
    val leftFocus = focusLeft?.takeIf { SystemClock.uptimeMillis() - it.leftAtMs < FOCUS_EXIT_LANDING_MS && !isFocusMode() }
    val leftSentence = leftFocus?.sentences?.firstOrNull()
    val leftFocusPage = leftSentence?.let {
      pageIndexForAnchor(nextPages, it.spineIndex, it.blockId, it.sourceStartOffset)
    }
    val targetPage = leftFocusPage
      ?: anchorPage
      ?: restorePage
      ?: if (resetToFirstPage) {
        firstDisplayIndexForCurrentChapter(nextPages) ?: 0
      } else {
        pageIndexForPreviousPage(
          nextPages,
          showingPage ?: previousPage,
          showingPage?.chapterPageIndex ?: previousLogicalPage
        )
      }
    previousPageIndex = nextPages.getOrNull(targetPage)?.chapterPageIndex ?: targetPage
    userDraggedPager = false
    pageRanges = paginationResult.ranges
    val previousActiveSelectionRanges = activeSelectionRanges
    activeSelectionRanges = remapSelectionRangesForPages(activeSelectionRanges, nextPages)
    if (activeSelectionRanges.isEmpty()) {
      activeSelectionKind = null
    }
    val didDropActiveSelection = previousActiveSelectionRanges.isNotEmpty() && activeSelectionRanges.isEmpty()
    val savedHighlights = buildHighlightRanges(
      sourcePages = nextPages,
      matcher = highlightMatcher,
      label = "saved",
      collectContexts = true,
      strengthForTerm = ::savedStrengthForTerm
    )
    savedHighlightRangesByPage = withUserHighlights(savedHighlights.rangesByPage, nextPages)
    savedHighlightContextsByPage = savedHighlights.contextsByPage
    savedTermsByPage = savedHighlights.termsByPage
    val levelHighlights = buildHighlightRanges(
      nextPages,
      levelMatcher,
      "level",
      weightForPriority = ::levelWeightForPriority,
      pinyinForPriority = ::levelPinyinForPriority,
      reinforcedForPriority = ::levelReinforcedForPriority,
      glossForPriority = ::levelGlossForPriority,
      annotationOnlyForPriority = ::levelAnnotationOnlyForPriority
    )
    levelRangesByPage = levelHighlights.rangesByPage
    levelTermsByPage = levelHighlights.termsByPage
    rebuildExposureRanges(nextPages)
    // The book's first layout with its word help already in: play the wave
    // as the page first shows. Later layouts (a chapter turn, a font change)
    // show the marks at once.
    if (previousPages.none { it.blocks.isNotEmpty() } && levelHighlights.rangesByPage.isNotEmpty()) {
      armLevelReveal(RevealKind.FULL)
    }

    // New content is binding: close the unit from the old layout, and forget the
    // continuous block-visibility ledger — it's keyed to blocks that no longer
    // exist. Both are cheap and idempotent.
    flushExposureUnit()
    resetContinuousExposureTracking()

    if (isVerticalLayoutMode()) {
      pages = nextPages
      pagePositionOffset = 0
      continuousPageIndex = targetPage.coerceIn(0, pages.lastIndex.coerceAtLeast(0))
      bindContinuousPage(
        continuousPageIndex,
        backgroundColor,
        resetScroll = resetToFirstPage,
        scrollTarget = leftFocusPage?.let { leftFocusScrollTarget(pages[it], leftFocus) },
        landFocusAtEnd = isFocusMode() && resetToFirstPage && transitionDirection == "previous",
        anchor = anchor
      )
      pulseLeftFocus()
      if (isFocusMode()) {
        dispatchFocusPageChange()
        beginFocusExposureUnit()
      } else {
        // Continuous mode: seed first-seen timestamps for whatever is on screen
        // now, so the first blocks scrolled past aren't dropped for lack of a
        // start time.
        creditContinuousExposure()
      }
      // Continuous mode dispatches from scrollContinuousTo once the restored
      // scroll offset has been applied, so no page event is emitted here.
      if (didDropActiveSelection) {
        onSelectionCleared(mapOf<String, Any>())
      }
      return
    }

    val pagerTurned = turnPagerToSuitPages()
    val adapter = pageAdapter
    if (adapter == null) {
      pages = nextPages
      pagePositionOffset = 0
      pageAdapter = EpubPageAdapter(
        pages,
        pagePaddingH,
        pagePaddingV,
        readerLineHeightMultiplier,
        backgroundColor,
        themePaletteSnapshot,
        activeSelectionRanges,
        activeSelectionKind,
        savedHighlightRangesByPage,
        levelRangesByPage,
        showPinyin,
        showGloss,
        activeHighlightColor,
        textSelectionHighlightColor,
        savedHighlightColor,
        savedHighlightTextColor,
        levelUnderlineEasyColor,
        levelUnderlineMidColor,
        levelUnderlineHardColor,
        ::handlePageWordSelected,
        ::handlePageTextSelected,
        ::handlePageSelectionCleared,
        ::handlePageSelectionDragStateChanged,
        ::handlePageEdgeAction
      )
      pageAdapter?.tapProgress = ::levelTapProgress
      pageAdapter?.levelReveal = ::levelRevealState
      pageAdapter?.savedFade = ::savedFadeProgress
      pageAdapter?.noteIconTapped = ::handleNoteIconTapped
      pageAdapter?.selectionTouch = ::handleSelectionTouch
      pageAdapter?.highlightMotion = ::highlightMotionFor
      viewPager.adapter = pageAdapter
    } else {
      val canAnimateChapterTransition = (
        resetToFirstPage &&
        chapterWindow.isEmpty() &&
        previousPages.isNotEmpty() &&
        nextPages.isNotEmpty() &&
        (transitionDirection == "next" || transitionDirection == "previous")
      )

      if (canAnimateChapterTransition) {
        pages = nextPages
        adapter.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
        adapter.updateSavedHighlightRanges(savedHighlightRangesByPage)
        adapter.updateLevelUnderlineRanges(levelRangesByPage)
        adapter.updateThemePalette(themePaletteSnapshot)
        adapter.updateHighlightColors(
          activeHighlightColor,
          textSelectionHighlightColor,
          savedHighlightColor,
          savedHighlightTextColor,
          levelUnderlineEasyColor,
          levelUnderlineMidColor,
          levelUnderlineHardColor
        )
        animateChapterTransition(
          adapter,
          previousPages,
          nextPages,
          transitionDirection,
          backgroundColor
        )
        if (didDropActiveSelection) {
          onSelectionCleared(mapOf<String, Any>())
        }
        return
      }

      pages = nextPages
      pagePositionOffset = 0
      adapter.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
      adapter.updateSavedHighlightRanges(savedHighlightRangesByPage)
      adapter.updateLevelUnderlineRanges(levelRangesByPage)
      adapter.updateThemePalette(themePaletteSnapshot)
      adapter.updateHighlightColors(
        activeHighlightColor,
        textSelectionHighlightColor,
        savedHighlightColor,
        savedHighlightTextColor,
        levelUnderlineEasyColor,
        levelUnderlineMidColor,
        levelUnderlineHardColor
      )
      adapter.updateRenderConfig(readerLineHeightMultiplier, backgroundColor)
      if (leftSentence != null && leftFocusPage != null) {
        // Held, so focus mode opened again on this page is back on it.
        holdAnchorOnPage(
          ReadingAnchor(leftSentence.spineIndex, leftSentence.blockId, leftSentence.sourceStartOffset),
          pages.getOrNull(targetPage),
          marked = false
        )
      } else if (sameLayoutPage == null) {
        holdAnchorOnPage(anchor.takeIf { anchorPage != null }, pages.getOrNull(targetPage))
      }
      adapter.updatePages(pages)
    }

    // Not a page turn, which would let go of the spot held above; the new
    // place is reported once, below.
    val wasSuppressed = suppressPageEvents
    suppressPageEvents = true
    viewPager.setCurrentItem(targetPage, false)
    suppressPageEvents = wasSuppressed
    if (pagerTurned) recyclerView()?.scrollToPosition(targetPage)
    dispatchPageChange(targetPage, pages.size)
    if (didDropActiveSelection) {
      onSelectionCleared(mapOf<String, Any>())
    }
    forcePagerRefresh()
    refreshPagedFocus()
    pulseLeftFocus()
  }

  // ===== Leaving focus mode =====
  // The sentence it was on, and how far down the screen it was: the page that
  // takes over shows that sentence, and it pulses there.
  private class FocusLeft(val sentences: List<ContextSentence>, val screenTop: Int?, val leftAtMs: Long) {
    var pulse: FocusPulse? = null
  }

  private var focusLeft: FocusLeft? = null
  private var focusEntering = false

  // Called before the mode changes. Lone sentences are pages of their own, so
  // the page showing is the sentence.
  private fun noteFocusLeft() {
    val now = SystemClock.uptimeMillis()
    if (isFocusMode()) {
      if (focusSentences.isEmpty()) return
      val page = pages.getOrNull(continuousPageIndex) ?: return
      val start = focusIndex.coerceIn(0, focusSentences.lastIndex)
      val lit = focusSentences.subList(start, focusSpanEnd(start)).map { sentence ->
        val from = page.blocks.firstOrNull { it.blockId == sentence.blockId }?.sourceStartOffset ?: 0
        ContextSentence(page.spineIndex, sentence.blockId, from + sentence.startOffset, from + sentence.endOffset)
      }
      focusLeft = FocusLeft(lit, focusSpanExtent()?.let { it.first - currentFocusScroll() }, now)
    } else if (readerRenderMode == "paged" && sentencePages) {
      val page = pages.getOrNull(logicalDisplayIndex(viewPager.currentItem)) ?: return
      val lit = page.blocks.filter { it.type != "image" && it.plainText.isNotEmpty() }.map { block ->
        ContextSentence(
          page.spineIndex, block.blockId, block.sourceStartOffset, block.sourceStartOffset + block.plainText.length
        )
      }
      if (lit.isNotEmpty()) focusLeft = FocusLeft(lit, null, now)
    }
  }

  // Scroll mode: the sentence stays as far down the screen as it was.
  private fun leftFocusScrollTarget(page: ReaderPage, left: FocusLeft?): Int? {
    val sentence = left?.sentences?.firstOrNull() ?: return null
    val (top, _) = textExtent(
      page, continuousTextTop(), sentence.blockId, sentence.sourceStartOffset, sentence.sourceEndOffset, source = true
    ) ?: return null
    return top - (left.screenTop ?: (layoutHeight * FOCUS_ANCHOR_RATIO).roundToInt())
  }

  private fun pulseLeftFocus() {
    val left = focusLeft?.takeIf { SystemClock.uptimeMillis() - it.leftAtMs < FOCUS_EXIT_LANDING_MS }
    val shown = !isFocusMode() && !sentencePages && !pagedFocusEnabled
    if (left != null && left.pulse == null && shown) {
      // Once the new page has come through the old one.
      left.pulse = FocusPulse(left.sentences, SystemClock.uptimeMillis() + FOCUS_COVER_FADE_MS / 2)
    }
    val pulse = left?.pulse?.takeIf { shown }
    if (isFocusMode() || sentencePages) focusLeft = null
    pageAdapter?.updateFocusPulse(recyclerView(), pulse)
    continuousPageView.focusPulse = pulse
  }

  private fun animateChapterTransition(
    adapter: EpubPageAdapter,
    previousPages: List<ReaderPage>,
    nextPages: List<ReaderPage>,
    direction: String,
    backgroundColor: Int
  ) {
    val previousIndex = viewPager.currentItem
    val currentPageWasAtBoundary = when (direction) {
      "next" -> previousIndex >= previousPages.lastIndex
      "previous" -> previousIndex <= 0
      else -> false
    }

    if (!currentPageWasAtBoundary) {
      pagePositionOffset = 0
      adapter.updateRenderConfig(readerLineHeightMultiplier, backgroundColor)
      adapter.updatePages(nextPages)
      viewPager.setCurrentItem(0, false)
      forcePagerRefresh()
      return
    }

    val combinedPages: List<ReaderPage>
    val anchorPosition: Int
    val targetPosition: Int

    if (direction == "next") {
      combinedPages = previousPages + nextPages
      pagePositionOffset = previousPages.size
      anchorPosition = previousPages.lastIndex
      targetPosition = previousPages.size
    } else {
      combinedPages = nextPages + previousPages
      pagePositionOffset = 0
      anchorPosition = nextPages.size
      targetPosition = nextPages.lastIndex
    }

    Log.d(
      TAG,
      "chapter transition animation start: direction=$direction " +
        "previousPages=${previousPages.size} nextPages=${nextPages.size}"
    )
    isChapterTransitionAnimating = true
    suppressPageEvents = true
    adapter.updateRenderConfig(readerLineHeightMultiplier, backgroundColor)
    adapter.updatePages(combinedPages)
    viewPager.setCurrentItem(anchorPosition, false)
    suppressPageEvents = false

    post {
      viewPager.setCurrentItem(targetPosition, true)
      forcePagerRefresh()
    }
  }

  private fun forcePagerRefresh() {
    val currentItem = viewPager.currentItem
    viewPager.post {
      val initialRecyclerView = viewPager.getChildAt(0) as? RecyclerView

      if (
        layoutWidth > 0 &&
        layoutHeight > 0 &&
        (initialRecyclerView == null || initialRecyclerView.childCount == 0)
      ) {
        viewPager.measure(
          MeasureSpec.makeMeasureSpec(layoutWidth, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(layoutHeight, MeasureSpec.EXACTLY)
        )
        viewPager.layout(0, 0, layoutWidth, layoutHeight)
      }

      val recyclerView = viewPager.getChildAt(0) as? RecyclerView
      pageAdapter?.rebindVisiblePages(recyclerView, currentItem)
    }
  }

  // Mirrors forcePagerRefresh for the continuous/focus scroll view: measure and
  // lay it out to the reader bounds so the ScrollView measures its content child
  // to the full (taller-than-viewport) height, establishing a real scroll range.
  private fun forceContinuousRefresh() {
    if (layoutWidth <= 0 || layoutHeight <= 0) {
      return
    }
    continuousScrollView.measure(
      MeasureSpec.makeMeasureSpec(layoutWidth, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(layoutHeight, MeasureSpec.EXACTLY)
    )
    continuousScrollView.layout(0, 0, layoutWidth, layoutHeight)
  }

  private fun bindContinuousPage(
    position: Int,
    backgroundColor: Int,
    resetScroll: Boolean,
    scrollTarget: Int? = null,
    // Set when this chapter is being entered by swiping backward off the top of
    // the following chapter. The focus beam then lands on the last sentence
    // instead of the first, so the reader resumes where they left off.
    landFocusAtEnd: Boolean = false,
    onScrollComplete: (() -> Unit)? = null,
    // Where the reader was before a relayout that keeps the chapter: the
    // scroll goes back to that line instead of staying at the same pixel,
    // which is other text once the font size has changed.
    anchor: ReadingAnchor? = null
  ) {
    val page = pages.getOrNull(position) ?: ReaderPage(0, emptyList())
    continuousPageIndex = position
    // From here until the next touch, the scroll moves are this bind's.
    continuousScrollView.userDriven = false
    continuousScrollView.pullNextEnabled = canPullToNextChapter(page)
    continuousScrollView.pullPreviousEnabled = canPullToPreviousChapter(page)
    continuousScrollView.setPullColors(themePalette.bodyTextColor, themePalette.ruleColor)
    val focusEnabled = isFocusMode()
    val focusTopInset = if (focusEnabled) (layoutHeight * FOCUS_TOP_INSET_RATIO).roundToInt() else 0
    val focusBottomInset = if (focusEnabled) (layoutHeight * FOCUS_BOTTOM_INSET_RATIO).roundToInt() else 0
    val contentHeight = (continuousContentHeightForPage(page) + focusTopInset + focusBottomInset)
      .coerceAtLeast(layoutHeight)
    continuousPageView.layoutParams = FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      contentHeight
    )
    continuousPageView.minimumHeight = contentHeight
    // ExpoView doesn't lay out our children when only visibility/content changes,
    // so the continuous scroll view can be left unmeasured — its content child
    // never grows past the viewport and the scroll range stays 0 (up-swipes then
    // read as an edge pull → chapter end). Force a measure+layout here so vertical
    // scrolling and focus anchoring work without needing an external size change.
    forceContinuousRefresh()
    Log.d(
      TAG,
      "continuous render: page=$position blocks=${page.blocks.size} " +
        "contentHeight=$contentHeight viewportHeight=$layoutHeight focus=$focusEnabled"
    )
    continuousPageView.bind(
      page = page,
      paddingH = pagePaddingH,
      paddingV = continuousTextTop() + focusTopInset,
      lineHeightMult = readerLineHeightMultiplier,
      backgroundColor = backgroundColor,
      themePalette = themePalette,
      activeSelectionRanges = activeSelectionRanges,
      activeSelectionKind = activeSelectionKind,
      savedHighlightRanges = savedHighlightRangesByPage[page.pageIndex].orEmpty(),
      levelRanges = levelRangesByPage[page.pageIndex].orEmpty(),
      activeHighlightColor = activeHighlightColor,
      textSelectionHighlightColor = textSelectionHighlightColor,
      savedHighlightColor = savedHighlightColor,
      savedHighlightTextColor = savedHighlightTextColor,
      levelUnderlineEasyColor = levelUnderlineEasyColor,
      levelUnderlineMidColor = levelUnderlineMidColor,
      levelUnderlineHardColor = levelUnderlineHardColor,
      onWordSelected = ::handlePageWordSelected,
      onTextSelected = ::handlePageTextSelected,
      onSelectionCleared = ::handlePageSelectionCleared,
      onSelectionDragStateChanged = ::handlePageSelectionDragStateChanged,
      onEdgeAction = ::handlePageEdgeAction,
      focusModeEnabled = focusEnabled,
      onFocusTextTapped = ::handleFocusTextTapped,
      showPinyin = showPinyin,
      showGloss = showGloss
    )

    if (focusEnabled) {
      // Honour a parked backward-entry intent (set on an earlier repagination of
      // this same transition) even when this particular bind wasn't itself flagged.
      val landAtEnd = landFocusAtEnd ||
        (page.spineIndex != null && pendingFocusLandAtEndSpine == page.spineIndex)
      // When landing at the end, ignore any preserved anchor: the anchor and the
      // debounced restorePosition echo both point at where the beam last sat,
      // which is exactly what we're overriding.
      // A sentence of another chapter (the beam's old one, when a chapter turn
      // binds before the old sentences are rebuilt) is no place to keep.
      val preservedAnchor = if (resetScroll || landAtEnd) null else focusSentences.getOrNull(focusIndex)
        ?.takeIf { sentence -> page.blocks.any { it.blockId == sentence.blockId } }
      rebuildFocusSentences(page, pagePaddingV + focusTopInset)
      focusIndex = when {
        focusSentences.isEmpty() -> 0
        preservedAnchor != null -> (
          focusSentenceIndexAt(preservedAnchor.blockId, preservedAnchor.startOffset)
            ?: focusIndex.coerceIn(0, focusSentences.lastIndex)
        )
        // Backward chapter entry: start the beam on the final span so a
        // down-swipe off the top of the next chapter returns to the previous
        // chapter's last sentence rather than its top.
        landAtEnd -> focusMaxIndex()
        else -> focusUnitStart(initialFocusIndexFromRestorePosition())
      }
      // The intent is single-use: once a bind for the target chapter has placed
      // the beam, later in-chapter rebinds (font, theme, prefetch refill) must
      // preserve position normally rather than snap back to the end.
      if (page.spineIndex != null && pendingFocusLandAtEndSpine == page.spineIndex) {
        pendingFocusLandAtEndSpine = null
      }
      continuousScrollView.swipeNavigationEnabled = focusSwipeEnabled
      applyFocusHighlightToView(animate = false)
      anchorScrollToFocus(animated = false)
      if (focusEntering) {
        focusEntering = false
        continuousPageView.dimAroundFocus()
      }
      dispatchFocusState()
      return
    }

    focusSentences = emptyList()
    continuousScrollView.swipeNavigationEnabled = false
    continuousScrollView.focusScrollBounds = null
    val maxScroll = (contentHeight - layoutHeight).coerceAtLeast(0)
    val resolvedScrollTarget = when {
      scrollTarget != null -> scrollTarget.coerceIn(0, maxScroll)
      // A song's lyrics laid out again (their translations came in) stay at the sung line.
      resetScroll -> songLineScrollTarget(page, maxScroll) ?: continuousRestoreScrollTarget(page, maxScroll) ?: 0
      anchor != null && anchor.spineIndex == page.spineIndex ->
        continuousAnchorScrollTarget(page, anchor.blockId, anchor.offset, anchor.lineFraction)
          ?.coerceIn(0, maxScroll)
      else -> null
    }
    scrollContinuousTo(
      target = resolvedScrollTarget,
      // Chapter entries carry the saved-word contexts (mirrors the paged
      // dispatch); in-chapter rebinds (font size, highlights) skip them so
      // vocab exposure isn't recorded repeatedly.
      includeSavedHighlightsInDispatch = resetScroll || scrollTarget != null,
      onComplete = onScrollComplete
    )
  }

  // Applies a continuous-mode scroll offset once the freshly bound content has
  // been laid out (the height set in bindContinuousPage lands a layout pass
  // later), then reports the resulting position. This is the single source of
  // continuous-mode page events after a bind.
  private fun scrollContinuousTo(
    target: Int?,
    includeSavedHighlightsInDispatch: Boolean,
    onComplete: (() -> Unit)? = null,
    attempt: Int = 0
  ) {
    continuousScrollView.post {
      val expectedHeight = continuousPageView.layoutParams?.height ?: 0
      val childHeight = continuousScrollView.getChildAt(0)?.height ?: 0
      if (target != null && target > 0 && childHeight < expectedHeight && attempt < 3) {
        scrollContinuousTo(target, includeSavedHighlightsInDispatch, onComplete, attempt + 1)
        return@post
      }

      if (target != null) {
        val maxScroll = (childHeight.coerceAtLeast(expectedHeight) - layoutHeight).coerceAtLeast(0)
        suppressContinuousScrollEvents = true
        continuousScrollView.scrollTo(0, target.coerceIn(0, maxScroll))
        suppressContinuousScrollEvents = false
      }
      dispatchContinuousPageChange(includeSavedHighlightsInDispatch)
      onComplete?.invoke()
    }
  }

  // Maps a saved reader position onto a continuous-mode scroll offset. The
  // block anchor is preferred (stable across font size and render mode
  // changes); the page fraction is a coarse fallback for positions saved
  // without one.
  private fun continuousRestoreScrollTarget(page: ReaderPage, maxScroll: Int): Int? =
    continuousRestoreScrollTargetFor(restorePosition, page, maxScroll)

  private fun continuousRestoreScrollTargetFor(
    source: Map<String, Any?>,
    page: ReaderPage,
    maxScroll: Int
  ): Int? {
    val restoreSpineIndex = source.intValue("spineIndex") ?: return null
    if (restoreSpineIndex != page.spineIndex) {
      return null
    }

    val pageIndex = source.intValue("pageIndex")
    val pagesInChapter = source.intValue("pagesInChapter")
    if (
      pageIndex != null &&
      pagesInChapter != null &&
      pagesInChapter > 1 &&
      pageIndex >= pagesInChapter - 1
    ) {
      // Saved at the very end of the chapter (e.g. a backwards chapter pull).
      return maxScroll
    }

    // The exact line, when the position carries one.
    source.stringValue("anchorBlockId")?.takeIf { it.isNotBlank() }?.let { blockId ->
      continuousAnchorScrollTarget(page, blockId, source.intValue("anchorOffset") ?: 0, 0f)?.let { lineTop ->
        return lineTop.coerceIn(0, maxScroll)
      }
    }

    source.stringValue("firstBlockId")?.takeIf { it.isNotBlank() }?.let { blockId ->
      continuousBlockScrollTarget(page, blockId)?.let { blockTop ->
        return blockTop.coerceIn(0, maxScroll)
      }
    }

    // A point in the chapter from the scrubber (0..1).
    source.doubleValue("chapterFraction")?.let { fraction ->
      return (fraction.coerceIn(0.0, 1.0) * maxScroll).roundToInt().coerceIn(0, maxScroll)
    }

    if (pageIndex != null && pagesInChapter != null && pagesInChapter > 1) {
      val fraction = pageIndex.toFloat() / (pagesInChapter - 1)
      return (fraction * maxScroll).roundToInt().coerceIn(0, maxScroll)
    }

    return null
  }

  // ===== Focus (sentence beam) mode =====

  private fun rebuildFocusSentences(page: ReaderPage, topPadding: Int) {
    val sentences = mutableListOf<FocusSentenceInfo>()
    focusContentTop = topPadding
    // Laid out again: a word still selected is found in the new layout.
    focusWordExtent = focusSelectionExtent(activeSelectionRanges)
    var yOffset = topPadding

    page.blocks.forEach { block ->
      yOffset += block.marginTop

      if (block.type == "image") {
        yOffset += block.imageHeight
      } else {
        val layout = block.textLayout
        if (layout != null) {
          val textLength = block.plainText.length
          block.sentenceRanges.forEach { range ->
            val start = range.first.coerceIn(0, textLength)
            val endExclusive = (range.last + 1).coerceIn(start, textLength)
            if (start < endExclusive) {
              val startLine = layout.getLineForOffset(start)
              val endLine = layout.getLineForOffset((endExclusive - 1).coerceAtLeast(start))
              sentences.add(
                FocusSentenceInfo(
                  blockId = block.blockId,
                  startOffset = start,
                  endOffset = endExclusive,
                  topY = yOffset + layout.getLineTop(startLine),
                  bottomY = yOffset + layout.getLineBottom(endLine)
                )
              )
            }
          }
          yOffset += layout.height
        }
      }

      yOffset += block.marginBottom
    }

    focusSentences = joinContinuedSentences(page, sentences)
    Log.d(TAG, "focus sentences rebuilt: count=${sentences.size}")
  }

  // Marks each paragraph's last sentence that ends mid-sentence and goes on in
  // the very next paragraph (body text on both sides, nothing between them).
  private fun joinContinuedSentences(
    page: ReaderPage,
    sentences: List<FocusSentenceInfo>
  ): List<FocusSentenceInfo> {
    if (sentences.size < 2) return sentences
    val blockIndex = HashMap<String, Int>(page.blocks.size)
    page.blocks.forEachIndexed { index, block -> blockIndex[block.blockId] = index }
    val joinable = { block: PageBlock ->
      block.type != "image" && !block.inert && !FOCUS_HEADING_TAG_RE.matches(block.tag)
    }
    val continues = sentences.mapIndexed { index, sentence ->
      val next = sentences.getOrNull(index + 1) ?: return@mapIndexed false
      val fromIndex = blockIndex[sentence.blockId] ?: return@mapIndexed false
      val toIndex = blockIndex[next.blockId] ?: return@mapIndexed false
      val from = page.blocks[fromIndex]
      toIndex == fromIndex + 1 && joinable(from) && joinable(page.blocks[toIndex]) &&
        endsMidSentence(from.plainText, sentence.endOffset.coerceAtMost(from.plainText.length))
    }
    val joins = capFocusJoins(continues)
    return sentences.mapIndexed { index, sentence ->
      if (joins[index]) sentence.copy(joinsNext = true) else sentence
    }
  }

  // The first sentence of the beam step holding `index`: a sentence carried
  // on from the paragraph before is lit with it.
  private fun focusUnitStart(index: Int): Int {
    if (focusSentences.isEmpty()) return 0
    var start = index.coerceIn(0, focusSentences.lastIndex)
    while (start > 0 && focusSentences[start - 1].joinsNext) start--
    return start
  }

  // Where the span from `start` ends (exclusive): focusSpanCount sentences,
  // and on through any it carries on into.
  private fun focusSpanEnd(start: Int): Int {
    var end = (start + focusSpanCount).coerceAtMost(focusSentences.size)
    while (end in 1 until focusSentences.size && focusSentences[end - 1].joinsNext) end++
    return end
  }

  // The step after the one starting at `start`.
  private fun focusNextStart(start: Int): Int {
    var next = start + 1
    while (next < focusSentences.size && focusSentences[next - 1].joinsNext) next++
    return next
  }

  // The last place a span can start and still be whole.
  private fun focusMaxIndex(): Int = focusUnitStart((focusSentences.size - focusSpanCount).coerceAtLeast(0))

  private fun focusSentenceIndexAt(blockId: String, localOffset: Int): Int? {
    val containing = focusSentences.indexOfFirst { sentence ->
      sentence.blockId == blockId &&
        localOffset >= sentence.startOffset &&
        localOffset < sentence.endOffset
    }
    if (containing >= 0) {
      return containing
    }

    return focusSentences.indexOfFirst { it.blockId == blockId }.takeIf { it >= 0 }
  }

  private fun initialFocusIndexFromRestorePosition(): Int {
    val page = pages.getOrNull(continuousPageIndex)
    // The sentence holding the exact character, when the position carries one.
    restorePosition.stringValue("anchorBlockId")?.takeIf { it.isNotBlank() }?.let { anchorBlockId ->
      focusSentenceIndexAt(anchorBlockId, restorePosition.intValue("anchorOffset") ?: 0)?.let { return it }
      page?.let { focusSentenceIndexFrom(it, anchorBlockId) }?.let { return it }
    }
    val blockId = restorePosition.stringValue("firstBlockId")?.takeIf { it.isNotBlank() }
      ?: return 0
    focusSentences.indexOfFirst { it.blockId == blockId }.takeIf { it >= 0 }?.let { return it }
    return page?.let { focusSentenceIndexFrom(it, blockId) } ?: 0
  }

  // The first sentence at or after a block with none of its own (the spot was
  // an illustration or a blank block at the top of the screen): the beam
  // starts there, not back at the chapter's first sentence.
  private fun focusSentenceIndexFrom(page: ReaderPage, blockId: String): Int? {
    val from = page.blocks.indexOfFirst { it.blockId == blockId }.takeIf { it >= 0 } ?: return null
    val order = HashMap<String, Int>(page.blocks.size)
    page.blocks.forEachIndexed { index, block -> order[block.blockId] = index }
    return focusSentences.indexOfFirst { (order[it.blockId] ?: -1) >= from }.takeIf { it >= 0 }
  }

  private fun handleFocusTextTapped(blockId: String, localOffset: Int, wordTap: Boolean) {
    if (!isFocusMode() || focusSentences.isEmpty()) {
      return
    }

    val index = focusSentenceIndexAt(blockId, localOffset) ?: return
    // A word tap (its lookup follows, see handlePageWordSelected) keeps the
    // word on screen; a tap on blank space has no word to keep.
    focusWordExtent = if (wordTap) focusTextExtent(blockId, localOffset, localOffset + 1) else null
    // A tap inside the lit sentence leaves it where the reader has it (a long
    // one may be scrolled to its end); only another sentence is moved to.
    if (index in focusIndex until focusSpanEnd(focusIndex)) {
      if (wordTap && focusPanelHeightPx > 0f) applyFocusLift(currentFocusScroll(), animated = true)
      return
    }
    focusTo(index, animate = true, jump = true)
  }

  // What of a selection must stay in view: all of it when it fits above the
  // panel, else its first line.
  private fun focusSelectionExtent(ranges: List<TextRange>): Pair<Int, Int>? {
    if (!isFocusMode()) return null
    val first = ranges.firstOrNull() ?: return null
    val last = ranges.last()
    val top = focusTextExtent(first.blockId, first.sourceStartOffset, first.sourceStartOffset + 1, source = true)
      ?: return null
    val bottom = focusTextExtent(last.blockId, last.sourceEndOffset - 1, last.sourceEndOffset, source = true)?.second
      ?: top.second
    val room = focusWindowBottom(withPanel = true) - focusWindowTop()
    return top.first to if (bottom - top.first <= room) bottom else top.second
  }

  // Top and bottom, in focus mode's content coordinates, of the lines holding
  // [start, end) of a block: offsets into its plain text, or into its source
  // text when `source`.
  private fun focusTextExtent(blockId: String, start: Int, end: Int, source: Boolean = false): Pair<Int, Int>? {
    val page = pages.getOrNull(continuousPageIndex) ?: return null
    return textExtent(page, focusContentTop, blockId, start, end, source)
  }

  private fun textExtent(
    page: ReaderPage, top: Int, blockId: String, start: Int, end: Int, source: Boolean
  ): Pair<Int, Int>? {
    var yOffset = top
    page.blocks.forEach { block ->
      yOffset += block.marginTop
      if (block.type == "image") {
        yOffset += block.imageHeight
      } else {
        val layout = block.textLayout
        if (layout != null) {
          if (block.blockId == blockId) {
            val length = block.plainText.length
            if (length == 0) return null
            val shift = if (source) block.sourceStartOffset else 0
            val first = (start - shift).coerceIn(0, length - 1)
            val last = (end - shift - 1).coerceIn(first, length - 1)
            return (yOffset + layout.getLineTop(layout.getLineForOffset(first))) to
              (yOffset + layout.getLineBottom(layout.getLineForOffset(last)))
          }
          yOffset += layout.height
        }
      }
      yOffset += block.marginBottom
    }
    return null
  }

  private fun focusTo(index: Int, animate: Boolean, fast: Boolean = false, jump: Boolean = false) {
    if (focusSentences.isEmpty()) {
      return
    }

    // The beam is leaving the current span for a new one — that span's dwell is
    // now known, so close its exposure unit before the index moves.
    flushExposureUnit()
    focusIndex = focusUnitStart(index)
    applyFocusHighlightToView(animate, fast)
    anchorScrollToFocus(animated = animate, fast = fast)
    dispatchFocusState(jump)
    dispatchFocusPageChange()
    beginFocusExposureUnit()
  }

  // Step the beam. Returns what happened, for the focusNav command: the new
  // sentence (same payload as the onFocusSentenceChange event) or the edge
  // that was hit. View events wait for a screen frame, which never comes
  // while the screen is off; listen mode reads the next sentence from this
  // return value instead, so it keeps going on a locked phone. `byReader`: the
  // reader swiped (see dispatchFocusState), rather than listen mode stepping.
  private fun moveFocus(direction: Int, byReader: Boolean = false): Map<String, Any> {
    if (isPagedFocus()) {
      return movePagedFocus(direction, byReader)
    }
    if (!isFocusMode() || focusSentences.isEmpty()) {
      return mapOf("moved" to false)
    }

    val maxIndex = focusMaxIndex()
    val next = if (direction > 0) focusNextStart(focusIndex) else if (focusIndex > 0) focusUnitStart(focusIndex - 1) else -1
    if (next < 0) {
      onChapterStart(mapOf<String, Any>())
      return mapOf("moved" to false, "atStart" to true)
    }
    if (next > maxIndex) {
      onChapterEnd(mapOf<String, Any>())
      return mapOf("moved" to false, "atEnd" to true)
    }

    val now = SystemClock.uptimeMillis()
    val rapid = now - lastFocusMoveAtMs < FOCUS_RAPID_NAV_WINDOW_MS
    lastFocusMoveAtMs = now

    // Close an open lookup with the step; with nothing open, no event (each
    // one costs the reader a round of state updates on every sentence).
    clearActiveSelection(dispatchEvent = true, forceEvent = continuousPageView.focusPanelOpen)
    focusWordExtent = null
    focusTo(next, animate = true, fast = rapid, jump = byReader)
    return focusStatePayload() + mapOf("moved" to true)
  }

  // The focused span's text and graded words, plus (one level deep) the span
  // the beam would step to next: listen mode starts reading it the moment the
  // current one ends instead of asking the view, which only answers on the
  // busy UI thread.
  private fun focusStatePayload(index: Int = focusIndex, withNext: Boolean = true): Map<String, Any> {
    val paged = isPagedFocus()
    val sentenceCount = if (paged) pagedFocusSentences.size else focusSentences.size
    val event = mutableMapOf<String, Any>(
      "index" to index,
      "count" to if (paged) focusSpanCount else (focusSpanEnd(index) - index).coerceAtLeast(1),
      "total" to sentenceCount
    )
    (if (paged) pagedFocusSpanText(index) else focusSpanText(index))?.let { (text, words, segments) ->
      event["text"] = text
      event["levelWords"] = words
      event["segments"] = segments
    }
    if (withNext) {
      val maxIndex = if (paged) pagedFocusMaxIndex() else focusMaxIndex()
      val nextIndex = if (paged) pagedFocusStep(index, 1) else focusNextStart(index)
      event["next"] = if (nextIndex <= maxIndex) {
        focusStatePayload(nextIndex, withNext = false) + mapOf("moved" to true)
      } else {
        mapOf("moved" to false, "atEnd" to true)
      }
    }
    return event
  }

  fun extendSelection(direction: String): Boolean {
    val step = when (direction.lowercase()) {
      "next" -> 1
      "prev", "previous" -> -1
      else -> return false
    }
    val view = if (isVerticalLayoutMode()) {
      continuousPageView
    } else {
      (recyclerView()?.findViewHolderForAdapterPosition(viewPager.currentItem) as? EpubPageAdapter.PageHolder)?.view
    } ?: return false
    return view.extendSelectionBySentence(step)
  }

  // The page being read, as the view that draws it.
  private fun visiblePageView(): EpubPageView? = if (isVerticalLayoutMode()) {
    continuousPageView
  } else {
    (recyclerView()?.findViewHolderForAdapterPosition(viewPager.currentItem) as? EpubPageAdapter.PageHolder)?.view
  }

  // A rect of one of our views as JS measures the window, in dp: on screen,
  // less the visible window's top-left (the status bar).
  private fun windowRect(view: View, rect: android.graphics.RectF): Map<String, Double> {
    val location = IntArray(2)
    view.getLocationOnScreen(location)
    val visibleFrame = android.graphics.Rect()
    view.getWindowVisibleDisplayFrame(visibleFrame)
    val density = resources.displayMetrics.density
    return mapOf(
      "x" to ((location[0] - visibleFrame.left + rect.left) / density).toDouble(),
      "y" to ((location[1] - visibleFrame.top + rect.top) / density).toDouble(),
      "width" to (rect.width() / density).toDouble(),
      "height" to (rect.height() / density).toDouble()
    )
  }

  // The selection's box and the lens's, for the menu that grows out of them.
  private fun selectionPlaces(): Map<String, Any> {
    val places = mutableMapOf<String, Any>()
    val view = visiblePageView()
    val bounds = view?.selectionBounds()
    if (view != null && bounds != null) places["box"] = windowRect(view, bounds)
    return places
  }

  private fun handleSelectionTouch(touch: SelectionTouch?) {
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) return
    val lens = selectionLens ?: return
    if (touch == null) {
      lens.dismiss()
      return
    }
    val here = IntArray(2)
    val there = IntArray(2)
    getLocationInWindow(here)
    touch.view.getLocationInWindow(there)
    lens.moveTo(
      x = touch.x + there[0] - here[0],
      y = touch.y + there[1] - here[1],
      lineCenterY = touch.lineCenterY + there[1] - here[1],
      minTop = if (isVerticalLayoutMode() && !readerFullscreen) chromeTopPx.toFloat() else 0f
    )
  }

  fun tutorialTargets(): Map<String, Any> {
    val vertical = isVerticalLayoutMode()
    val view = visiblePageView() ?: return emptyMap()
    // The continuous page is one tall view inside a scroller: only the part
    // in view counts.
    val visibleTop = if (vertical) continuousScrollView.scrollY.toFloat() else 0f
    val visibleBottom = if (vertical) {
      (continuousScrollView.scrollY + continuousScrollView.height).toFloat()
    } else {
      view.height.toFloat()
    }
    return view.tutorialTargets(visibleTop, visibleBottom).mapValues { (_, target) ->
      windowRect(view, target.rect) + ("text" to target.text)
    }
  }

  fun focusNav(direction: String): Map<String, Any> {
    return when (direction.lowercase()) {
      "next" -> moveFocus(1)
      "prev", "previous" -> moveFocus(-1)
      else -> mapOf("moved" to false)
    }
  }

  // Jump to a saved checkpoint. Resolves the target from the supplied position
  // rather than the restorePosition field, so nothing about the passive
  // position-echo plumbing can suppress it. Logs each decision under the TAG so
  // a failed jump can be read straight out of logcat.
  fun seekToPosition(position: Map<String, Any?>) {
    val spineIndex = position.intValue("spineIndex")
    val chapterPageIndex = position.intValue("pageIndex") ?: 0
    val blockId = position.stringValue("firstBlockId")?.takeIf { it.isNotBlank() }

    if (spineIndex == null || pages.isEmpty()) {
      Log.d(TAG, "seek: ignored spineIndex=$spineIndex pages=${pages.size}")
      return
    }

    // Pages of the target chapter, in display order. Index N of this list is the
    // chapter's Nth page, which is exactly what a bookmark stores.
    val chapterPages = pages.withIndex().filter { (_, page) -> page.spineIndex == spineIndex }
    if (chapterPages.isEmpty()) {
      Log.d(TAG, "seek: chapter $spineIndex not in the current window (pages=${pages.size})")
      return
    }

    // A block id (a contents entry inside the chapter, a bookmark) wins over the
    // page number: pages move when the font or layout changes, blocks don't.
    // (A block split across pages keeps the requested page when it holds it.)
    val blockDisplayIndex = blockId?.let { id ->
      val requested = chapterPages.getOrNull(chapterPageIndex)
      if (requested != null && requested.value.blocks.any { block -> block.blockId == id }) {
        requested.index
      } else {
        chapterPages.firstOrNull { (_, page) -> page.blocks.any { block -> block.blockId == id } }?.index
      }
    }
    // The scrubber asks for a point in the chapter (0..1): its page count
    // isn't known until the chapter is laid out here.
    val fractionDisplayIndex = position.doubleValue("chapterFraction")?.let { fraction ->
      val pageIndex = (fraction.coerceIn(0.0, 1.0) * (chapterPages.size - 1)).roundToInt()
      chapterPages.getOrNull(pageIndex)?.index
    }
    val targetDisplayIndex = blockDisplayIndex
      ?: fractionDisplayIndex
      ?: chapterPages.getOrNull(chapterPageIndex)?.index
      ?: chapterPages.last().index

    Log.d(
      TAG,
      "seek: spine=$spineIndex chapterPage=$chapterPageIndex -> display=$targetDisplayIndex " +
        "chapterPages=${chapterPages.size} vertical=${isVerticalLayoutMode()} block=$blockId"
    )

    if (isVerticalLayoutMode()) {
      // Continuous mode scrolls within one bound chapter, so bind the chapter
      // then resolve the block anchor to a pixel offset.
      val page = pages.getOrNull(targetDisplayIndex) ?: return
      val contentHeight = continuousContentHeightForPage(page).coerceAtLeast(layoutHeight)
      val maxScroll = (contentHeight - layoutHeight).coerceAtLeast(0)
      val scrollTarget = blockId
        ?.let { continuousBlockScrollTarget(page, it)?.coerceIn(0, maxScroll) }
        ?: continuousRestoreScrollTargetFor(position, page, maxScroll)
      bindContinuousPage(
        targetDisplayIndex,
        readerBackgroundColor(),
        resetScroll = false,
        scrollTarget = scrollTarget ?: 0
      )
      if (isFocusMode()) {
        dispatchFocusPageChange()
      }
      return
    }

    isChapterTransitionAnimating = false
    suppressPageEvents = true
    previousPageIndex = pages.getOrNull(targetDisplayIndex)?.chapterPageIndex ?: targetDisplayIndex
    viewPager.setCurrentItem(targetDisplayIndex, false)
    suppressPageEvents = false

    // setCurrentItem(..., smoothScroll = false) delegates to
    // RecyclerView.scrollToPosition, which only becomes visible on the next
    // layout pass — and this ExpoView does not lay its children out when just
    // the content changes, so on a settled pager that pass never comes and the
    // old page stays on screen. Force measure+layout, then rebind the visible
    // holder to the page we actually landed on.
    viewPager.post {
      if (layoutWidth > 0 && layoutHeight > 0) {
        viewPager.measure(
          MeasureSpec.makeMeasureSpec(layoutWidth, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(layoutHeight, MeasureSpec.EXACTLY)
        )
        viewPager.layout(0, 0, layoutWidth, layoutHeight)
      }

      val settled = viewPager.currentItem
      val recyclerView = viewPager.getChildAt(0) as? RecyclerView
      pageAdapter?.rebindVisiblePages(recyclerView, settled)
      Log.d(
        TAG,
        "seek: settled display=$settled requested=$targetDisplayIndex " +
          "children=${recyclerView?.childCount ?: -1} items=${pageAdapter?.itemCount ?: -1}"
      )
      dispatchPageChange(settled, pages.size)
      if (sentencePages) refreshPagedFocus()
    }
  }

  private fun applyFocusHighlightToView(animate: Boolean, fast: Boolean = false) {
    if (focusSentences.isEmpty()) {
      continuousPageView.setFocusHighlight(emptyList(), animate = false)
      return
    }

    val start = focusIndex.coerceIn(0, focusSentences.lastIndex)
    val end = focusSpanEnd(start)
    val ranges = focusSentences.subList(start, end).map { sentence ->
      FocusRange(sentence.blockId, sentence.startOffset, sentence.endOffset)
    }
    continuousPageView.setFocusHighlight(ranges, animate, fast)
  }

  // The part of the screen a focused span can be read in: below the header
  // and above the scrubber while they're up (they lie over the reader; full
  // screen takes them away), and above the dictionary panel when it's open.
  private fun focusChromeTopPx(): Int = if (readerFullscreen) 0 else chromeTopPx

  private fun focusChromeBottomPx(): Int = if (readerFullscreen) 0 else chromeBottomPx

  private fun focusWindowTop(): Float =
    max(focusSpanTopMarginPx(), focusChromeTopPx() + focusSpanBottomMarginPx())

  private fun focusWindowBottom(withPanel: Boolean): Float {
    val panel = if (withPanel) focusPanelHeightPx else 0f
    return layoutHeight - max(focusChromeBottomPx().toFloat(), panel) - focusSpanBottomMarginPx()
  }

  // Content extent of the whole highlighted beam, first sentence's top through
  // the last one's bottom, so multi-sentence spans anchor on what is actually
  // lit rather than on their opening sentence alone.
  private fun focusSpanExtent(): Pair<Int, Int>? {
    val start = focusSentences.getOrNull(focusIndex) ?: return null
    val lastIndex = (focusSpanEnd(focusIndex) - 1).coerceAtMost(focusSentences.lastIndex)
    val end = focusSentences.getOrNull(lastIndex) ?: start
    return start.topY to end.bottomY.coerceAtLeast(start.topY)
  }

  private fun focusSpanTopMarginPx(): Float =
    FOCUS_SPAN_TOP_MARGIN_DP * resources.displayMetrics.density

  private fun focusSpanBottomMarginPx(): Float =
    FOCUS_SPAN_BOTTOM_MARGIN_DP * resources.displayMetrics.density

  // Where the beam is, or is about to be once its anchor scroll lands.
  private fun currentFocusScroll(): Int =
    if (focusScrollPending || focusScrollAnimator?.isRunning == true) focusScrollTarget
    else continuousScrollView.scrollY

  // The span rests with its top at FOCUS_ANCHOR_RATIO of the screen; one too
  // tall to fit below that line ends at the window's bottom instead, and one
  // taller than the window starts at its top (the reader scrolls down it, see
  // applyFocusLift). A tapped word is kept inside the window whatever that
  // takes.
  private fun anchorScrollToFocus(animated: Boolean, fast: Boolean = false) {
    val extent = focusSpanExtent()
    if (extent == null || layoutHeight <= 0) {
      applyFocusLift(continuousScrollView.scrollY, animated)
      return
    }
    val (spanTop, spanBottom) = extent
    val windowTop = focusWindowTop()
    val windowBottom = focusWindowBottom(withPanel = false)
    val topOnScreen = max(min(layoutHeight * FOCUS_ANCHOR_RATIO, windowBottom - (spanBottom - spanTop)), windowTop)
    var target = spanTop - topOnScreen
    focusWordExtent?.let { (wordTop, wordBottom) ->
      target = max(target, wordBottom - windowBottom).coerceAtMost(wordTop - windowTop)
    }
    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    val maxScroll = (contentHeight - layoutHeight).coerceAtLeast(0)
    val scrollTarget = target.roundToInt().coerceIn(0, maxScroll)
    focusScrollTarget = scrollTarget

    applyFocusLift(scrollTarget, animated)

    focusScrollAnimator?.cancel()
    if (!animated) {
      focusScrollPending = true
      continuousScrollView.post {
        focusScrollPending = false
        continuousScrollView.scrollTo(0, scrollTarget)
      }
      return
    }

    val from = continuousScrollView.scrollY
    if (abs(scrollTarget - from) < 2) {
      continuousScrollView.scrollTo(0, scrollTarget)
      return
    }

    focusScrollAnimator = ValueAnimator.ofInt(from, scrollTarget).apply {
      duration = if (fast) FOCUS_SCROLL_FAST_DURATION_MS else FOCUS_SCROLL_DURATION_MS
      interpolator = PathInterpolator(0.33f, 1f, 0.68f, 1f)
      addUpdateListener { animator ->
        continuousScrollView.scrollTo(0, animator.animatedValue as Int)
      }
      start()
    }
  }

  // With the span at `scroll`: lifts the surface (a transform, so the scroll
  // stays put and comes back when the panel goes) just far enough for the span
  // to end above the open panel, without its first line leaving the window —
  // and always far enough for a tapped word to show above the panel. Then sets
  // the range the reader can drag a span through when it is taller than the
  // window: from its top at the window's top to its end at the window's
  // bottom. Swipes at either end of that range step the beam.
  private fun applyFocusLift(scroll: Int, animated: Boolean) {
    val extent = focusSpanExtent()
    if (!isFocusMode() || extent == null || layoutHeight <= 0) {
      continuousScrollView.focusScrollBounds = null
      if (focusPanelLiftPx != 0f) {
        focusPanelLiftPx = 0f
        updateFocusLift(animated)
      }
      return
    }
    val (spanTop, spanBottom) = extent
    val windowTop = focusWindowTop()
    val windowBottom = focusWindowBottom(withPanel = true)
    var lift = 0f
    if (focusPanelHeightPx > 0f) {
      val topOnScreen = (spanTop - scroll).toFloat()
      lift = (topOnScreen + (spanBottom - spanTop) - windowBottom)
        .coerceIn(0f, (topOnScreen - windowTop).coerceAtLeast(0f))
      focusWordExtent?.let { (wordTop, wordBottom) ->
        val low = wordBottom - scroll - windowBottom
        val high = wordTop - scroll - windowTop
        lift = if (low <= high) lift.coerceIn(low, high) else low
      }
    }
    if (lift != focusPanelLiftPx) {
      focusPanelLiftPx = lift
      updateFocusLift(animated)
    }

    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    val maxScroll = (contentHeight - layoutHeight).coerceAtLeast(0)
    val topAligned = (spanTop - lift - windowTop).roundToInt().coerceIn(0, maxScroll)
    val bottomAligned = (spanBottom - lift - windowBottom).roundToInt().coerceIn(0, maxScroll)
    continuousScrollView.focusScrollBounds = if (bottomAligned > topAligned) {
      topAligned..bottomAligned
    } else {
      null
    }
  }

  // The window changed (the controls came or went): same scroll, new lift and
  // drag range.
  private fun refreshFocusWindow() {
    if (isFocusMode() && focusSentences.isNotEmpty()) {
      applyFocusLift(currentFocusScroll(), animated = true)
    }
  }

  // `jump` marks a move the reader made by hand (a swipe, a tap on another
  // sentence): listen mode follows it even backwards, where it otherwise takes
  // an earlier sentence for a late event from before the screen went off.
  private fun dispatchFocusState(jump: Boolean = false) {
    onFocusSentenceChange(if (jump) focusStatePayload() + mapOf("jump" to true) else focusStatePayload())
  }

  // The focused sentences' text and the graded (underlined) words inside
  // them, in reading order: what listen mode reads aloud and may stop on.
  // Segments place each sentence in that text ({ blockId, start, end, at }:
  // block-local offsets, `at` where it begins in the text), so the word the
  // voice reports can be lit in the view.
  private fun focusSpanText(
    fromIndex: Int = focusIndex
  ): Triple<String, List<Map<String, Any>>, List<Map<String, Any>>>? {
    val sentences = focusSentences
    if (sentences.isEmpty()) return null
    val page = pages.getOrNull(continuousPageIndex) ?: return null
    val start = fromIndex.coerceIn(0, sentences.lastIndex)
    val end = focusSpanEnd(start)
    val levelRanges = levelRangesByPage[page.pageIndex].orEmpty()
    val parts = ArrayList<String>()
    val words = ArrayList<Map<String, Any>>()
    val segments = ArrayList<Map<String, Any>>()
    var at = 0
    sentences.subList(start, end).forEach { sentence ->
      val block = page.blocks.firstOrNull { it.blockId == sentence.blockId } ?: return@forEach
      val text = block.plainText
      val localStart = sentence.startOffset.coerceIn(0, text.length)
      val localEnd = sentence.endOffset.coerceIn(localStart, text.length)
      if (localStart >= localEnd) return@forEach
      parts.add(text.substring(localStart, localEnd))
      segments.add(mapOf("blockId" to block.blockId, "start" to localStart, "end" to localEnd, "at" to at))
      // Parts are joined with one space.
      at += localEnd - localStart + 1
      val sourceStart = block.sourceStartOffset + localStart
      val sourceEnd = block.sourceStartOffset + localEnd
      levelRanges.forEach { range ->
        if (range.blockId != block.blockId || range.annotationOnly) return@forEach
        if (range.sourceStartOffset < sourceStart || range.sourceEndOffset > sourceEnd) return@forEach
        val wordStart = range.sourceStartOffset - block.sourceStartOffset
        val wordEnd = range.sourceEndOffset - block.sourceStartOffset
        if (wordStart < 0 || wordEnd > text.length || wordStart >= wordEnd) return@forEach
        val word = mutableMapOf<String, Any>(
          "text" to text.substring(wordStart, wordEnd),
          "blockId" to block.blockId,
          "sourceStartOffset" to range.sourceStartOffset,
          "sourceEndOffset" to range.sourceEndOffset
        )
        range.gloss?.let { word["gloss"] = it }
        range.pinyin?.let { word["pinyin"] = it }
        words.add(word)
      }
    }
    if (parts.isEmpty()) return null
    return Triple(parts.joinToString(" "), words.sortedBy { it["sourceStartOffset"] as Int }, segments)
  }

  // Listen mode highlights the word it is explaining with the word-selection
  // highlight; no lookup event is sent, so no panel opens.
  fun setSpokenWord(word: Map<String, Any?>) {
    val blockId = word["blockId"] as? String
    val start = (word["sourceStartOffset"] as? Number)?.toInt()
    val end = (word["sourceEndOffset"] as? Number)?.toInt()
    if (blockId == null || start == null || end == null) {
      clearActiveSelection(dispatchEvent = false)
      return
    }
    val page = if (isPagedFocus()) {
      pageIndexContaining(blockId, start)?.let { pages.getOrNull(it) }
    } else {
      pages.getOrNull(continuousPageIndex)
    } ?: return
    activeSelectionRanges = listOf(
      TextRange(
        pageIndex = page.pageIndex,
        spineIndex = page.spineIndex,
        blockId = blockId,
        sourceStartOffset = start,
        sourceEndOffset = end
      )
    )
    activeSelectionKind = ActiveSelectionKind.WORD
    pageAdapter?.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
    invalidateVisiblePageHighlights()
  }

  fun setSpokenRange(range: Map<String, Any?>) {
    val blockId = range["blockId"] as? String
    val start = (range["start"] as? Number)?.toInt()
    val end = (range["end"] as? Number)?.toInt()
    val spoken = if (blockId != null && start != null && end != null && start < end) {
      FocusRange(blockId = blockId, startOffset = start, endOffset = end)
    } else {
      null
    }
    continuousPageView.spokenRange = spoken
    pageAdapter?.updateSpokenRange(recyclerView(), spoken)
    // A sentence running over onto the next page: turn when the voice does.
    if (spoken != null && isPagedFocus()) {
      pageIndexContaining(spoken.blockId, spoken.startOffset)?.let { showPagedFocusPage(it) }
    }
  }

  // ===== Listening in paged mode =====

  // Focus mode's full screen hides the status and navigation bars too. Only
  // their visibility changes (the window keeps its edge-to-edge layout, so
  // nothing is laid out again); a swipe from the edge shows them for a moment.
  private var systemBarsHidden = false

  fun setSystemBarsHidden(hidden: Boolean) {
    if (systemBarsHidden == hidden) return
    systemBarsHidden = hidden
    applySystemBars(hidden)
  }

  private fun applySystemBars(hidden: Boolean) {
    val window = appContext.currentActivity?.window ?: return
    post {
      WindowCompat.getInsetsController(window, window.decorView).apply {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (hidden) {
          hide(WindowInsetsCompat.Type.systemBars())
        } else {
          show(WindowInsetsCompat.Type.systemBars())
        }
      }
    }
  }

  fun setFullscreen(enabled: Boolean) {
    if (readerFullscreen == enabled) return
    readerFullscreen = enabled
    refreshFocusWindow()
    invalidate()
  }

  fun setPagedFocus(enabled: Boolean) {
    if (pagedFocusEnabled == enabled) return
    pagedFocusEnabled = enabled
    pagedFocusSentences = emptyList()
    pagedFocusSpine = null
    focusIndex = 0
    if (enabled) {
      refreshPagedFocus()
    } else {
      pageAdapter?.updateListenSentences(recyclerView(), emptyList())
      pageAdapter?.updateSpokenRange(recyclerView(), null)
    }
  }

  private fun isPagedFocus(): Boolean = pagedFocusEnabled && readerRenderMode == "paged"

  // The chapter's sentences, each listed on the page it starts on.
  private fun buildPagedFocusSentences(spineIndex: Int?): List<PagedFocusSentence> {
    val sentences = ArrayList<PagedFocusSentence>()
    val seen = HashSet<String>()
    pages.forEachIndexed { pageIndex, page ->
      if (page.spineIndex != spineIndex) return@forEachIndexed
      page.blocks.forEach { block ->
        if (block.type == "image") return@forEach
        val source = block.sourceText.ifEmpty { block.plainText }
        val sliceStart = block.sourceStartOffset
        val sliceEnd = sliceStart + block.plainText.length
        block.sentenceRanges.forEach { range ->
          val start = range.first.coerceIn(0, source.length)
          val end = (range.last + 1).coerceIn(start, source.length)
          if (start >= end || start < sliceStart || start >= sliceEnd) return@forEach
          if (!seen.add("${block.blockId}:$start")) return@forEach
          sentences.add(PagedFocusSentence(block.blockId, start, end, pageIndex, source))
        }
      }
    }
    return sentences
  }

  // The first sentence starting on a page; on a page that is all one long
  // sentence, that sentence.
  private fun pagedFocusIndexForPage(pageIndex: Int): Int {
    val sentences = pagedFocusSentences
    val starting = sentences.indexOfFirst { it.pageIndex == pageIndex }
    if (starting >= 0) return starting
    return sentences.indexOfLast { it.pageIndex < pageIndex }.coerceAtLeast(0)
  }

  // After the pages were laid out (again) or listening began: the sentences of
  // the chapter on screen. Within the same chapter the voice keeps its
  // sentence; a new chapter (or the start) begins on the page in view and is
  // announced, which is what starts the voice there.
  private fun refreshPagedFocus() {
    if (!isPagedFocus() || pages.isEmpty()) return
    val pageIndex = (viewPager.currentItem - pagePositionOffset).coerceIn(0, pages.lastIndex)
    val spineIndex = pages[pageIndex].spineIndex
    val previous = pagedFocusSentences.getOrNull(focusIndex)
    val sameChapter = previous != null && pagedFocusSpine == spineIndex
    pagedFocusSentences = buildPagedFocusSentences(spineIndex)
    pagedFocusSpine = spineIndex
    // A page of its own per sentence: the page says which one it is.
    focusIndex = if (sameChapter && !sentencePages) {
      pagedFocusSentences.indexOfFirst {
        it.blockId == previous!!.blockId && it.startOffset == previous.startOffset
      }.takeIf { it >= 0 } ?: pagedFocusIndexForPage(pageIndex)
    } else {
      pagedFocusIndexForPage(pageIndex)
    }
    applyPagedFocusHighlight()
    if ((!sameChapter || sentencePages) && pagedFocusSentences.isNotEmpty()) {
      dispatchFocusState()
    }
  }

  // The reader turned to a page while listening: read on from there.
  private fun pagedFocusToPage(pageIndex: Int) {
    val page = pages.getOrNull(pageIndex) ?: return
    if (page.spineIndex != pagedFocusSpine) {
      pagedFocusSentences = buildPagedFocusSentences(page.spineIndex)
      pagedFocusSpine = page.spineIndex
    }
    if (pagedFocusSentences.isEmpty()) return
    focusIndex = pagedFocusIndexForPage(pageIndex)
    applyPagedFocusHighlight()
    // `jump`: listen mode takes it up even when it lies behind the sentence
    // being read.
    onFocusSentenceChange(focusStatePayload() + mapOf("jump" to true))
  }

  // Listening steps a sentence at a time. Where pages hold a sentence each, a
  // step is a page: one that runs on into the next paragraph shares its page
  // with the one that ends it, and the two go together.
  private fun pagedFocusSpanEnd(start: Int): Int {
    val sentences = pagedFocusSentences
    val page = sentences.getOrNull(start)?.pageIndex
    if (!sentencePages || page == null) return (start + focusSpanCount).coerceAtMost(sentences.size)
    var end = start + 1
    while (end < sentences.size && sentences[end].pageIndex == page) end += 1
    return end
  }

  private fun pagedFocusStep(from: Int, direction: Int): Int {
    if (!sentencePages) return from + direction
    if (direction > 0) return pagedFocusSpanEnd(from)
    val before = pagedFocusSentences.getOrNull(from - 1) ?: return -1
    return pagedFocusSentences.indexOfFirst { it.pageIndex == before.pageIndex }
  }

  private fun pagedFocusMaxIndex(): Int =
    (pagedFocusSentences.size - if (sentencePages) 1 else focusSpanCount).coerceAtLeast(0)

  private fun movePagedFocus(direction: Int, byReader: Boolean = false): Map<String, Any> {
    if (pagedFocusSentences.isEmpty()) {
      return mapOf("moved" to false)
    }
    val maxIndex = pagedFocusMaxIndex()
    val next = pagedFocusStep(focusIndex, direction)
    if (next < 0) {
      onChapterStart(mapOf<String, Any>())
      return mapOf("moved" to false, "atStart" to true)
    }
    if (next > maxIndex) {
      onChapterEnd(mapOf<String, Any>())
      return mapOf("moved" to false, "atEnd" to true)
    }
    clearActiveSelection(dispatchEvent = true)
    focusIndex = next
    applyPagedFocusHighlight()
    pagedFocusSentences.getOrNull(focusIndex)?.let { showPagedFocusPage(it.pageIndex) }
    dispatchFocusState(byReader)
    return focusStatePayload() + mapOf("moved" to true)
  }

  private fun applyPagedFocusHighlight() {
    val sentences = pagedFocusSentences
    val lit = if (sentences.isEmpty() || sentencePages) {
      emptyList()
    } else {
      val start = focusIndex.coerceIn(0, sentences.lastIndex)
      sentences.subList(start, (start + focusSpanCount).coerceAtMost(sentences.size)).map {
        ContextSentence(pagedFocusSpine, it.blockId, it.startOffset, it.endOffset)
      }
    }
    pageAdapter?.updateListenSentences(recyclerView(), lit)
  }

  // Turns to the page (an index into `pages`) the voice has reached, unless
  // the reader has a page in hand.
  private fun showPagedFocusPage(pageIndex: Int) {
    val target = pageIndex + pagePositionOffset
    if (
      target == viewPager.currentItem ||
      isChapterTransitionAnimating ||
      // (A lone sentence is the one being read, so its page keeps up with
      // quick steps.)
      viewPager.scrollState != ViewPager2.SCROLL_STATE_IDLE &&
      !(sentencePages && viewPager.scrollState == ViewPager2.SCROLL_STATE_SETTLING)
    ) {
      return
    }
    viewPager.setCurrentItem(target, true)
  }

  // The page (index into `pages`) of the listened chapter whose slice of the
  // block holds the offset.
  private fun pageIndexContaining(blockId: String, sourceOffset: Int): Int? {
    pages.forEachIndexed { pageIndex, page ->
      if (pagedFocusSpine != null && page.spineIndex != pagedFocusSpine) return@forEachIndexed
      val block = page.blocks.firstOrNull { it.blockId == blockId } ?: return@forEachIndexed
      val sliceStart = block.sourceStartOffset
      if (sourceOffset >= sliceStart && sourceOffset < sliceStart + block.plainText.length) {
        return pageIndex
      }
    }
    return null
  }

  // pagedFocusSpanText mirrors focusSpanText: the lit sentences' text, their
  // graded words, and segments placing each sentence in the text (offsets
  // into the whole block, as setSpokenRange takes them back).
  private fun pagedFocusSpanText(
    fromIndex: Int = focusIndex
  ): Triple<String, List<Map<String, Any>>, List<Map<String, Any>>>? {
    val sentences = pagedFocusSentences
    if (sentences.isEmpty()) return null
    val start = fromIndex.coerceIn(0, sentences.lastIndex)
    val end = pagedFocusSpanEnd(start)
    val chapterLevelRanges = pages
      .filter { it.spineIndex == pagedFocusSpine }
      .flatMap { levelRangesByPage[it.pageIndex].orEmpty() }
    val parts = ArrayList<String>()
    val words = ArrayList<Map<String, Any>>()
    val segments = ArrayList<Map<String, Any>>()
    val seenWords = HashSet<String>()
    var at = 0
    sentences.subList(start, end).forEach { sentence ->
      val text = sentence.sourceText
      parts.add(text.substring(sentence.startOffset, sentence.endOffset))
      segments.add(
        mapOf("blockId" to sentence.blockId, "start" to sentence.startOffset, "end" to sentence.endOffset, "at" to at)
      )
      // Parts are joined with one space.
      at += sentence.endOffset - sentence.startOffset + 1
      chapterLevelRanges.forEach { range ->
        if (range.blockId != sentence.blockId || range.annotationOnly) return@forEach
        if (range.sourceStartOffset < sentence.startOffset || range.sourceEndOffset > sentence.endOffset) return@forEach
        if (range.sourceEndOffset > text.length || range.sourceStartOffset >= range.sourceEndOffset) return@forEach
        if (!seenWords.add("${range.blockId}:${range.sourceStartOffset}")) return@forEach
        val word = mutableMapOf<String, Any>(
          "text" to text.substring(range.sourceStartOffset, range.sourceEndOffset),
          "blockId" to sentence.blockId,
          "sourceStartOffset" to range.sourceStartOffset,
          "sourceEndOffset" to range.sourceEndOffset
        )
        range.gloss?.let { word["gloss"] = it }
        range.pinyin?.let { word["pinyin"] = it }
        words.add(word)
      }
    }
    if (parts.isEmpty()) return null
    return Triple(parts.joinToString(" "), words.sortedBy { it["sourceStartOffset"] as Int }, segments)
  }

  fun setFocusTapsInSpanOnly(enabled: Boolean) {
    continuousPageView.focusTapsInSpanOnly = enabled
  }

  // Reading-progress event for focus mode: sentence index stands in for the
  // page and the focused sentence's block anchors position restore across
  // render modes.
  private fun dispatchFocusPageChange() {
    val page = pages.getOrNull(continuousPageIndex)
    val sentence = focusSentences.getOrNull(focusIndex)
    val href = page?.href?.takeIf { it.isNotBlank() }
      ?: page?.path?.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpineHref")?.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpinePath")
      ?: ""
    val event = mutableMapOf<String, Any>(
      "page" to focusIndex,
      "total" to focusSentences.size.coerceAtLeast(1),
      "globalPage" to continuousPageIndex,
      "globalTotal" to pages.size,
      "href" to href,
      "firstBlockId" to (sentence?.blockId ?: page?.blocks?.firstOrNull()?.blockId ?: ""),
      "savedHighlights" to (page?.pageIndex?.let { savedHighlightContextsByPage[it] }.orEmpty())
    )
    if (sentence != null) {
      event["anchorBlockId"] = sentence.blockId
      event["anchorOffset"] = sentence.startOffset
    }

    (page?.spineIndex ?: bookManifest.intValue("currentSpineIndex"))?.let { spineIndex ->
      event["spineIndex"] = spineIndex
    }
    onPageChange(event)
  }

  fun setFocusSentenceCount(count: Int) {
    val next = count.coerceIn(1, 5)
    if (focusSpanCount == next) {
      return
    }

    focusSpanCount = next
    if (isFocusMode() && focusSentences.isNotEmpty()) {
      focusIndex = focusIndex.coerceAtMost(focusMaxIndex())
      applyFocusHighlightToView(animate = true)
      anchorScrollToFocus(animated = true)
      dispatchFocusState()
    }
  }

  fun setFocusSwipeEnabled(enabled: Boolean) {
    focusSwipeEnabled = enabled
    continuousScrollView.swipeNavigationEnabled = enabled && isFocusMode()
  }

  fun setFocusNavToken(token: String) {
    if (token == lastFocusNavToken) {
      return
    }

    // The first token delivered is the mount-time prop value; acting on it
    // would replay a stale navigation after a view remount.
    val isInitialToken = lastFocusNavToken == null
    lastFocusNavToken = token
    if (isInitialToken) {
      return
    }

    when (token.substringBefore(":").lowercase()) {
      "next" -> moveFocus(1)
      "prev", "previous" -> moveFocus(-1)
    }
  }

  fun setChromeInsets(topDp: Double, bottomDp: Double) {
    val top = dp(topDp.toFloat()).coerceAtLeast(0)
    val bottom = dp(bottomDp.toFloat()).coerceAtLeast(0)
    if (top == chromeTopPx && bottom == chromeBottomPx) {
      return
    }
    val topShift = top - chromeTopPx
    val bottomChanged = bottom != chromeBottomPx
    chromeTopPx = top
    chromeBottomPx = bottom
    continuousScrollView.setScrollbarInsets(top, bottom)
    refreshFocusWindow()
    // Paged pages leave the bottom room below their text, so they're laid out
    // again; also when the first layout is still under way without it.
    val paginating = paginationTask?.isDone == false
    if (readerRenderMode == "paged" && bottomChanged && (pages.isNotEmpty() || paginating)) {
      repaginate(resetToFirstPage = pages.isEmpty())
      return
    }
    if (readerRenderMode != "continuous" || pages.isEmpty()) {
      return
    }
    // The text moves down by the change at the top: scroll with it so the
    // same line stays where it was on screen.
    bindContinuousPage(
      continuousPageIndex,
      readerBackgroundColor(),
      resetScroll = false,
      scrollTarget = (continuousScrollView.scrollY + topShift).coerceAtLeast(0)
    )
  }

  private fun continuousChromeTop(): Int = if (readerRenderMode == "continuous") chromeTopPx else 0

  private fun continuousChromeBottom(): Int = if (readerRenderMode == "continuous") chromeBottomPx else 0

  // Where a chapter's text starts in scroll mode: the page margin, below the
  // header's room.
  private fun continuousTextTop(): Int = pagePaddingV + continuousChromeTop()

  fun setFocusPanelHeight(heightDp: Double) {
    val nextPanelPx = (heightDp * resources.displayMetrics.density).toFloat().coerceAtLeast(0f)
    continuousPageView.focusPanelOpen = isFocusMode() && nextPanelPx > 0f
    if (focusPanelHeightPx == nextPanelPx) {
      return
    }

    focusPanelHeightPx = nextPanelPx
    liftPages(animated = true)
    // The span stays where it is (a long one where the reader scrolled it);
    // only the lift changes, to clear the panel and keep the tapped word in view.
    if (isFocusMode() && focusSentences.isNotEmpty()) {
      applyFocusLift(currentFocusScroll(), animated = true)
    } else {
      focusPanelLiftPx = 0f
      updateFocusLift(animated = true)
    }
  }

  // Lifts the reading surface so the anchored sentence clears the dictionary
  // panel; the scroll position itself stays put, matching the design's
  // transform-based lift.
  private fun updateFocusLift(animated: Boolean) {
    slideTo(continuousPageView, if (isFocusMode()) -focusPanelLiftPx else 0f, animated)
  }

  // ===== The tapped word above the panel (scroll and paged modes) =====
  // The page slides up, as a transform, just far enough for the word to end
  // above the lookup panel, and never so far that the word goes under the
  // header. It only ever moves when it has to: another word that is already in
  // the clear, or a panel that gets shorter, leaves it where it is. When the
  // panel goes, a page goes back down; scroll mode takes the slide over as its
  // scroll position instead, so the text stays under the reader's eye (and
  // under the finger, when a drag is what closed the panel).

  fun setLookupPanelHeight(heightDp: Double) {
    lookupPanelHeightPx = (heightDp * resources.displayMetrics.density).toFloat().coerceAtLeast(0f)
    if (lookupPanelHeightPx > 0f) revealTappedWord() else endWordReveal()
  }

  private fun revealTappedWord() {
    val (wordTop, wordBottom) = revealWordExtent ?: return
    if (isFocusMode() || lookupPanelHeightPx <= 0f || height <= 0) return
    // Pages that turn upward make their own room for the panel (liftPages).
    if (readerRenderMode == "paged" && pagerUpright) return
    val scrolls = readerRenderMode == "continuous"
    val scroll = if (scrolls) continuousScrollView.scrollY else 0
    // A paged view starts below the header already.
    val windowTop = if (scrolls) focusWindowTop() else focusSpanBottomMarginPx()
    val windowBottom = height - lookupPanelHeightPx - focusSpanBottomMarginPx()
    val most = (wordTop - scroll - windowTop).coerceAtLeast(0f)
    val lift = max(wordRevealLiftPx, wordBottom - scroll - windowBottom).coerceIn(0f, most)
    if (lift == wordRevealLiftPx) return
    wordRevealLiftPx = lift
    slideTo(if (scrolls) continuousPageView else viewPager, -lift, animated = !reduceMotion)
  }

  private fun endWordReveal() {
    revealWordExtent = null
    wordRevealLiftPx = 0f
    if (isFocusMode()) return
    if (readerRenderMode != "continuous") {
      if (viewPager.translationY != 0f) slideTo(viewPager, 0f, animated = !reduceMotion)
      return
    }
    // What is on screen now, which a slide still under way hasn't finished.
    val shown = -continuousPageView.translationY
    if (shown <= 0f) return
    continuousPageView.animate().cancel()
    val from = continuousScrollView.scrollY
    val byReader = continuousScrollView.userDriven
    // Not the reader's own scrolling: it must not send the controls away.
    continuousScrollView.userDriven = false
    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    continuousScrollView.scrollTo(
      0, (from + shown.roundToInt()).coerceIn(0, (contentHeight - layoutHeight).coerceAtLeast(0))
    )
    continuousScrollView.userDriven = byReader
    // At the end of a chapter there may be less left to scroll than that.
    val rest = shown - (continuousScrollView.scrollY - from)
    continuousPageView.translationY = -rest
    slideTo(continuousPageView, 0f, animated = rest > 1f && !reduceMotion)
  }

  private fun slideTo(view: View, target: Float, animated: Boolean) {
    view.animate().cancel()
    if (!animated) {
      view.translationY = target
      return
    }

    view.animate()
      .translationY(target)
      .setDuration(FOCUS_PANEL_LIFT_DURATION_MS)
      .setInterpolator(PathInterpolator(0.22f, 0.61f, 0.36f, 1f))
      .start()
  }

  private fun continuousContentHeightForPage(page: ReaderPage): Int {
    var contentHeight = pagePaddingV * 2 + continuousChromeTop() + continuousChromeBottom()

    page.blocks.forEach { block ->
      contentHeight += block.marginTop
      contentHeight += if (block.type == "image") {
        block.imageHeight
      } else {
        block.textLayout?.height ?: 0
      }
      contentHeight += block.marginBottom
    }

    if (page.edgeState != null) {
      contentHeight = contentHeight.coerceAtLeast(layoutHeight + dp(220f))
    }

    if (canPullToNextChapter(page)) {
      contentHeight += continuousScrollView.pullSpacePx
    }

    return contentHeight
  }

  // Scroll mode's chapter pull: forward unless this is the book's last chapter
  // (its "book finished" card takes over), back unless it's the first.
  private fun canPullToNextChapter(page: ReaderPage): Boolean {
    if (readerRenderMode != "continuous" || isFocusMode() || page.edgeState != null) return false
    val spineIndex = page.spineIndex ?: return true
    val total = bookManifest.intValue("totalSpineItems") ?: return true
    return spineIndex < total - 1
  }

  private fun canPullToPreviousChapter(page: ReaderPage): Boolean {
    if (readerRenderMode != "continuous" || isFocusMode()) return false
    return (page.spineIndex ?: 0) > 0
  }

  // ===== Continuous (vertical scroll) mode =====

  private fun handleContinuousScrollChanged() {
    if (readerRenderMode != "continuous" || suppressContinuousScrollEvents || pages.isEmpty()) {
      return
    }

    mainHandler.removeCallbacks(continuousScrollDispatchRunnable)
    mainHandler.postDelayed(continuousScrollDispatchRunnable, CONTINUOUS_SCROLL_DISPATCH_DELAY_MS)
  }

  private fun handleContinuousEdgePull(direction: Int) {
    if (readerRenderMode != "continuous" || pages.isEmpty()) {
      return
    }

    val targetIndex = continuousPageIndex + direction
    val targetPage = pages.getOrNull(targetIndex)
    if (targetPage == null) {
      // No adjacent chapter in the window: let JS decide what comes next
      // (load a chapter outside the window, or finish the book).
      if (direction > 0) {
        onChapterEnd(mapOf<String, Any>())
      } else {
        onChapterStart(mapOf<String, Any>())
      }
      return
    }

    Log.d(
      TAG,
      "continuous edge pull: direction=$direction targetSpine=${targetPage.spineIndex ?: -1}"
    )
    clearActiveSelection(dispatchEvent = true, forceEvent = true)
    bindContinuousPage(
      position = targetIndex,
      backgroundColor = readerBackgroundColor(),
      resetScroll = false,
      // Land at the top when moving forward, at the end when moving back.
      scrollTarget = if (direction > 0) 0 else Int.MAX_VALUE,
      onScrollComplete = { flushContinuousChapterCommit(direction) }
    )
  }

  private fun flushContinuousChapterCommit(direction: Int) {
    val page = pages.getOrNull(continuousPageIndex) ?: return
    val nextSpineIndex = page.spineIndex ?: return
    if (committedSpineIndex == nextSpineIndex) {
      return
    }

    committedSpineIndex = nextSpineIndex
    Log.d(TAG, "continuous chapter commit: direction=$direction spine=$nextSpineIndex")
    onChapterCommit(
      mapOf(
        "spineIndex" to nextSpineIndex,
        "href" to page.href,
        "path" to page.path,
        "pageIndex" to continuousVirtualPageIndex(),
        "pagesInChapter" to continuousVirtualPageCount(),
        "firstBlockId" to firstVisibleBlockId(page, continuousScrollView.scrollY),
        "direction" to if (direction > 0) "next" else "previous"
      ) + anchorEventFields(continuousAnchorAt(page, continuousScrollView.scrollY))
    )
  }

  // Continuous mode has no fixed pages, so scroll progress is reported as
  // virtual viewport-height pages. JS consumes them exactly like paged-mode
  // page numbers for the progress bar, cloud sync, and position restore.
  private fun continuousVirtualPageCount(): Int {
    if (layoutHeight <= 0) {
      return 1
    }
    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    return ceil(contentHeight.toDouble() / layoutHeight).toInt().coerceAtLeast(1)
  }

  private fun continuousVirtualPageIndex(): Int {
    val contentHeight = continuousPageView.layoutParams?.height ?: 0
    val maxScroll = (contentHeight - layoutHeight).coerceAtLeast(0)
    val pageCount = continuousVirtualPageCount()
    if (maxScroll <= 0 || pageCount <= 1) {
      return 0
    }

    val fraction = continuousScrollView.scrollY.toFloat() / maxScroll
    return (fraction * (pageCount - 1)).roundToInt().coerceIn(0, pageCount - 1)
  }

  private fun dispatchContinuousPageChange(includeSavedHighlights: Boolean) {
    if (readerRenderMode != "continuous") {
      return
    }

    val page = pages.getOrNull(continuousPageIndex) ?: return

    // A scroll has settled: some blocks may now sit fully above the viewport.
    creditContinuousExposure()

    val href = page.href.takeIf { it.isNotBlank() }
      ?: page.path.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpineHref")?.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpinePath")
      ?: ""
    val savedHighlights = if (includeSavedHighlights) {
      savedHighlightContextsByPage[page.pageIndex].orEmpty()
    } else {
      emptyList()
    }
    val event = mutableMapOf<String, Any>(
      "page" to continuousVirtualPageIndex(),
      "total" to continuousVirtualPageCount(),
      "globalPage" to continuousPageIndex,
      "globalTotal" to pages.size,
      "href" to href,
      "firstBlockId" to firstVisibleBlockId(page, continuousScrollView.scrollY),
      "savedHighlights" to savedHighlights
    )
    event.putAll(anchorEventFields(continuousAnchorAt(page, continuousScrollView.scrollY)))

    (page.spineIndex ?: bookManifest.intValue("currentSpineIndex"))?.let { spineIndex ->
      event["spineIndex"] = spineIndex
    }
    onPageChange(event)
  }

  // Topmost block still visible at the given scroll offset — the position
  // anchor for continuous mode, mirroring what the first block of a paged
  // page provides. Visible means below the header's room, where a restore
  // puts the block back (see continuousBlockScrollTarget).
  private fun firstVisibleBlockId(page: ReaderPage, scrollY: Int): String {
    val readingTop = scrollY + continuousChromeTop()
    var yOffset = continuousTextTop()
    for (block in page.blocks) {
      yOffset += block.marginTop
      val blockHeight = if (block.type == "image") {
        block.imageHeight
      } else {
        block.textLayout?.height ?: 0
      }
      if (yOffset + blockHeight > readingTop) {
        return block.blockId
      }
      yOffset += blockHeight
      yOffset += block.marginBottom
    }

    return page.blocks.firstOrNull()?.blockId ?: ""
  }

  // ─── Reading anchor ─────────────────────────────────────────────────────────
  //
  // Positions name the first block on screen, which is only as fine as the
  // book's paragraphs: a long one runs over several pages, and some books are
  // one block per chapter. The anchor adds the character offset, so a layout
  // with different pages (another font size) can find the same text again.

  // The first visible line at a scroll offset, and how far into it the top of
  // the reading area sits.
  private fun continuousAnchorAt(page: ReaderPage, scrollY: Int): ReadingAnchor? {
    val readingTop = scrollY + continuousChromeTop()
    var yOffset = continuousTextTop()
    for (block in page.blocks) {
      yOffset += block.marginTop
      val layout = block.textLayout
      val blockHeight = if (block.type == "image") block.imageHeight else layout?.height ?: 0
      if (yOffset + blockHeight > readingTop) {
        val into = readingTop - yOffset
        if (block.type == "image" || layout == null || layout.lineCount <= 0) {
          val fraction = if (blockHeight > 0) into.toFloat() / blockHeight else 0f
          return ReadingAnchor(page.spineIndex, block.blockId, block.sourceStartOffset, fraction.coerceIn(-4f, 1f))
        }
        val line = if (into <= 0) 0 else layout.getLineForVertical(into)
        val lineTop = layout.getLineTop(line)
        val lineHeight = (layout.getLineBottom(line) - lineTop).coerceAtLeast(1)
        return ReadingAnchor(
          page.spineIndex,
          block.blockId,
          block.sourceStartOffset + layout.getLineStart(line),
          ((into - lineTop).toFloat() / lineHeight).coerceIn(-4f, 1f)
        )
      }
      yOffset += blockHeight
      yOffset += block.marginBottom
    }
    return null
  }

  // The scroll offset that puts an anchor's line back where continuousAnchorAt
  // found it. With lineFraction 0 the line sits just below the header's room.
  private fun continuousAnchorScrollTarget(
    page: ReaderPage,
    blockId: String,
    offset: Int,
    lineFraction: Float
  ): Int? {
    var yOffset = continuousTextTop()
    for (block in page.blocks) {
      yOffset += block.marginTop
      val layout = block.textLayout
      val blockHeight = if (block.type == "image") block.imageHeight else layout?.height ?: 0
      if (block.blockId == blockId) {
        val into = if (block.type == "image" || layout == null || layout.lineCount <= 0) {
          lineFraction * blockHeight
        } else {
          val textLength = layout.text.length
          val line = layout.getLineForOffset((offset - block.sourceStartOffset).coerceIn(0, textLength))
          val lineTop = layout.getLineTop(line)
          lineTop + lineFraction * (layout.getLineBottom(line) - lineTop)
        }
        return yOffset + into.roundToInt() - continuousChromeTop()
      }
      yOffset += blockHeight
      yOffset += block.marginBottom
    }
    return null
  }

  // The page holding an anchor's character: the last one whose slice of the
  // block starts at or before it.
  private fun pageIndexForAnchor(
    candidatePages: List<ReaderPage>,
    spineIndex: Int?,
    blockId: String,
    offset: Int
  ): Int? {
    var match: Int? = null
    var firstWithBlock: Int? = null
    candidatePages.forEachIndexed { index, page ->
      if (page.spineIndex != spineIndex) return@forEachIndexed
      page.blocks.forEach { block ->
        if (block.blockId == blockId) {
          if (firstWithBlock == null) firstWithBlock = index
          if (block.sourceStartOffset <= offset) match = index
        }
      }
    }
    return match ?: firstWithBlock
  }

  // Where the reader is now, to the character.
  private fun currentReadingAnchor(): ReadingAnchor? {
    if (isFocusMode()) {
      // The beam keeps its own sentence across a relayout.
      return null
    }
    if (isVerticalLayoutMode()) {
      val page = pages.getOrNull(continuousPageIndex) ?: return null
      return continuousAnchorAt(page, continuousScrollView.scrollY)
    }
    if (pageAdapter == null) return null
    val page = pages.getOrNull(logicalDisplayIndex(viewPager.currentItem)) ?: return null
    return pagedAnchorFor(page)
  }

  // A page's anchor: the held one while it is the page showing it, otherwise
  // the page's first character.
  private fun pagedAnchorFor(page: ReaderPage): ReadingAnchor? {
    stickyAnchor?.let { held -> if (stickyAnchorBlocks === page.blocks) return held }
    val first = page.blocks.firstOrNull() ?: return null
    return ReadingAnchor(page.spineIndex, first.blockId, first.sourceStartOffset)
  }

  // After a relayout landed on the anchor's page: keep hold of the anchor
  // while that page shows, and mark its line when it is no longer the first
  // one, so the eye finds where it was.
  private fun holdAnchorOnPage(anchor: ReadingAnchor?, page: ReaderPage?, marked: Boolean = true) {
    stickyAnchor = null
    stickyAnchorBlocks = null
    var mark: ResumeMark? = null
    val first = page?.blocks?.firstOrNull()
    if (anchor != null && page != null && first != null) {
      val atPageTop = first.blockId == anchor.blockId && (
        first.type == "image" ||
          (first.textLayout?.let { layout ->
            layout.getLineForOffset((anchor.offset - first.sourceStartOffset).coerceIn(0, layout.text.length))
          } ?: 0) == 0
        )
      if (first.blockId != anchor.blockId || first.sourceStartOffset != anchor.offset) {
        stickyAnchor = anchor.copy(lineFraction = 0f)
        stickyAnchorBlocks = page.blocks
      }
      if (!atPageTop && marked) {
        mark = ResumeMark(anchor.blockId, anchor.offset, SystemClock.uptimeMillis())
      }
    }
    pageAdapter?.updateResumeMark(viewPager.getChildAt(0) as? RecyclerView, mark)
  }

  private fun anchorEventFields(anchor: ReadingAnchor?): Map<String, Any> {
    if (anchor == null || anchor.blockId.isBlank()) return emptyMap()
    return mapOf("anchorBlockId" to anchor.blockId, "anchorOffset" to anchor.offset)
  }

  // ─── Exposure emission ──────────────────────────────────────────────────────
  //
  // An "exposure" is a graded word the reader was SHOWN and moved past. Native
  // owns this because only native knows what was actually on screen and for how
  // long, and the answer differs per render mode:
  //
  //   paged      — the unit is the page; it ends when the page turns.
  //   focus      — the unit is the focused sentence span; it ends when the beam
  //                advances. The cleanest of the three: the reader tells us
  //                exactly what they were reading and when they left it.
  //   continuous — there is no page. One bound ReaderPage is the WHOLE chapter
  //                and the page index in onPageChange is a synthetic scroll
  //                fraction, so the unit has to be the block, credited when it
  //                scrolls off the top of the viewport.
  //
  // JS applies the intent filters it owns (looked-up, saved, per-unit cap) and
  // the dwell-plausibility gate, using `chars` to scale it to the unit's size.
  // `savedTerms` are the saved-word highlights in the unit, which fade each
  // time the reader passes them without looking them up.

  private fun emitExposure(terms: List<String>, savedTerms: List<String>, chars: Int, dwellMs: Long) {
    if ((terms.isEmpty() && savedTerms.isEmpty()) || dwellMs <= 0L) {
      return
    }
    onExposure(
      mapOf(
        "terms" to terms,
        "savedTerms" to savedTerms,
        "chars" to chars,
        "dwellMs" to dwellMs.toDouble()
      )
    )
  }

  /**
   * Graded terms lying fully inside one block's [localStart, localEnd) window.
   * Resolved back to their surface text from the block's plain text, since a
   * TextRange stores offsets rather than the term it matched.
   */
  private fun gradedTermsIn(
    page: ReaderPage,
    blockId: String,
    localStart: Int,
    localEnd: Int,
    rangesByPage: Map<Int, List<TextRange>> = levelRangesByPage
  ): List<String> {
    val block = page.blocks.firstOrNull { it.blockId == blockId } ?: return emptyList()
    val text = block.plainText.ifEmpty { block.styledText?.toString() ?: "" }
    if (text.isEmpty()) return emptyList()

    val terms = linkedSetOf<String>()
    rangesByPage[page.pageIndex].orEmpty().forEach { range ->
      if (range.blockId != blockId || range.annotationOnly || range.userColor != null) return@forEach
      val start = range.sourceStartOffset - block.sourceStartOffset
      val end = range.sourceEndOffset - block.sourceStartOffset
      if (start >= localStart && end <= localEnd && start in 0 until end && end <= text.length) {
        // A phrase reads as its term ("gave up"), whatever space is between.
        terms.add(collapsePhraseSpaces(text.substring(start, end)))
      }
    }
    return terms.toList()
  }

  private fun blockTextLength(block: PageBlock): Int {
    if (block.type != "text" || block.inert) return 0
    return block.plainText.ifEmpty { block.styledText?.toString() ?: "" }.length
  }

  /** Ends the open paged/focus exposure unit, emitting it if it earned anything. */
  private fun flushExposureUnit() {
    val terms = exposureUnitTerms
    val savedTerms = exposureUnitSavedTerms
    if (terms.isEmpty() && savedTerms.isEmpty()) {
      exposureUnitKey = null
      return
    }
    emitExposure(terms, savedTerms, exposureUnitChars, SystemClock.uptimeMillis() - exposureUnitEnteredAtMs)
    exposureUnitKey = null
    exposureUnitTerms = emptyList()
    exposureUnitSavedTerms = emptyList()
    exposureUnitChars = 0
  }

  /**
   * Opens a new paged/focus exposure unit, closing any previous one. Re-entering
   * the SAME key is a no-op: native re-dispatches for the same position on
   * rebinds and highlight refreshes, and restarting the clock on those would
   * quietly starve the signal.
   */
  private fun beginExposureUnit(key: String, terms: List<String>, savedTerms: List<String>, chars: Int) {
    if (exposureUnitKey == key) {
      return
    }
    flushExposureUnit()
    exposureUnitKey = key
    exposureUnitTerms = terms
    exposureUnitSavedTerms = savedTerms
    exposureUnitChars = chars
    exposureUnitEnteredAtMs = SystemClock.uptimeMillis()
    scheduleSavedTermsShown(key, savedTerms)
  }

  /**
   * The saved words in a page or focus span that has just come on screen.
   * Once it has stayed put for SAVED_SHOWN_HOLD_MS (not flicked past), JS
   * fades each a step and the box loses pixels while the reader watches.
   */
  private fun scheduleSavedTermsShown(key: String, savedTerms: List<String>) {
    mainHandler.removeCallbacks(savedShownRunnable)
    pendingSavedShown = if (savedTerms.isEmpty()) null else key to savedTerms
    if (pendingSavedShown != null) {
      mainHandler.postDelayed(savedShownRunnable, SAVED_SHOWN_HOLD_MS)
    }
  }

  private fun emitSavedTermsShown() {
    val (key, terms) = pendingSavedShown ?: return
    pendingSavedShown = null
    // Scrolled blocks are keyed on their own; pages and spans must still be current.
    if (!key.startsWith("block:") && exposureUnitKey != key) return
    onSavedTermsShown(mapOf("terms" to terms, "unitKey" to key))
  }

  private fun beginPagedExposureUnit(page: ReaderPage?) {
    if (page == null || readerRenderMode != "paged") return
    beginExposureUnit(
      key = "paged:${page.spineIndex}:${page.pageIndex}",
      terms = levelTermsByPage[page.pageIndex].orEmpty() + exposureTermsByPage[page.pageIndex].orEmpty(),
      savedTerms = savedTermsByPage[page.pageIndex].orEmpty(),
      chars = page.blocks.sumOf { blockTextLength(it) }
    )
  }

  private fun beginFocusExposureUnit() {
    if (!isFocusMode() || focusSentences.isEmpty()) return
    val page = pages.getOrNull(continuousPageIndex) ?: return
    val lastIndex = (focusSpanEnd(focusIndex) - 1).coerceAtMost(focusSentences.lastIndex)
    if (focusIndex > lastIndex) return

    val span = focusSentences.subList(focusIndex, lastIndex + 1)
    val terms = linkedSetOf<String>()
    val savedTerms = linkedSetOf<String>()
    var chars = 0
    span.forEach { sentence ->
      terms.addAll(gradedTermsIn(page, sentence.blockId, sentence.startOffset, sentence.endOffset))
      terms.addAll(
        gradedTermsIn(page, sentence.blockId, sentence.startOffset, sentence.endOffset, exposureRangesByPage)
      )
      savedTerms.addAll(
        gradedTermsIn(page, sentence.blockId, sentence.startOffset, sentence.endOffset, savedHighlightRangesByPage)
      )
      chars += (sentence.endOffset - sentence.startOffset).coerceAtLeast(0)
    }

    beginExposureUnit(
      key = "focus:${page.spineIndex}:$focusIndex:$focusSpanCount",
      terms = terms.toList(),
      savedTerms = savedTerms.toList(),
      chars = chars
    )
  }

  /**
   * Continuous mode: credit blocks that have scrolled fully above the viewport.
   *
   * A block is "seen" the first time any part of it is on screen, and "read past"
   * once its bottom clears the top of the viewport — the vertical analogue of a
   * page turn. Dwell is the span between those two moments. Each block is emitted
   * at most once per bound chapter, so scrolling back up doesn't re-credit it.
   */
  private fun creditContinuousExposure() {
    if (readerRenderMode != "continuous") return
    val page = pages.getOrNull(continuousPageIndex) ?: return

    val scrollY = continuousScrollView.scrollY
    val viewportBottom = scrollY + layoutHeight
    val now = SystemClock.uptimeMillis()

    var yOffset = continuousTextTop()
    for (block in page.blocks) {
      yOffset += block.marginTop
      val height = if (block.type == "image") {
        block.imageHeight
      } else {
        block.textLayout?.height ?: 0
      }
      val top = yOffset
      val bottom = yOffset + height
      yOffset = bottom + block.marginBottom

      if (block.type != "text" || block.inert || exposedBlockIds.contains(block.blockId)) {
        continue
      }

      if (bottom > scrollY && top < viewportBottom) {
        if (blockFirstSeenAtMs.putIfAbsent(block.blockId, now) == null) {
          val saved = gradedTermsIn(page, block.blockId, 0, blockTextLength(block), savedHighlightRangesByPage)
          if (saved.isNotEmpty()) {
            scheduleSavedTermsShown("block:${page.spineIndex}:${block.blockId}", saved)
          }
        }
        continue
      }

      // Fully above the viewport: the reader has moved past it.
      if (bottom <= scrollY) {
        val seenAt = blockFirstSeenAtMs.remove(block.blockId) ?: continue
        exposedBlockIds.add(block.blockId)
        val length = blockTextLength(block)
        emitExposure(
          gradedTermsIn(page, block.blockId, 0, length) +
            gradedTermsIn(page, block.blockId, 0, length, exposureRangesByPage),
          gradedTermsIn(page, block.blockId, 0, length, savedHighlightRangesByPage),
          length,
          now - seenAt
        )
      }
    }
  }

  private fun resetContinuousExposureTracking() {
    blockFirstSeenAtMs.clear()
    exposedBlockIds.clear()
  }

  // The scroll offset that puts a block's top edge just below the header's
  // room (the very top in focus mode). Restoring to exactly this offset makes
  // firstVisibleBlockId report the same block back, so restore events
  // round-trip without drifting.
  private fun continuousBlockScrollTarget(page: ReaderPage, blockId: String): Int? {
    var yOffset = continuousTextTop()
    for (block in page.blocks) {
      yOffset += block.marginTop
      if (block.blockId == blockId) {
        return yOffset - continuousChromeTop()
      }
      yOffset += if (block.type == "image") {
        block.imageHeight
      } else {
        block.textLayout?.height ?: 0
      }
      yOffset += block.marginBottom
    }

    return null
  }

  private fun handlePageWordSelected(hit: WordHit) {
    if (hit.again) {
      onWordSelected(mapOf("text" to hit.text, "again" to true))
      return
    }
    if (showContextSentence && hit.sentenceSourceStart >= 0 && hit.sentenceSourceEnd > hit.sentenceSourceStart) {
      applyContextSentence(
        ContextSentence(
          spineIndex = hit.range.spineIndex,
          blockId = hit.range.blockId,
          sourceStartOffset = hit.sentenceSourceStart,
          sourceEndOffset = hit.sentenceSourceEnd
        )
      )
    }
    activeSelectionRanges = listOf(hit.range)
    activeSelectionKind = ActiveSelectionKind.WORD
    pageAdapter?.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
    invalidateVisiblePageHighlights()
    // The panel coming up (or already up, for another word) must leave this
    // word in view.
    revealWordExtent = if (isFocusMode()) null else hit.linesTop to hit.linesBottom
    revealTappedWord()
    if (isFocusMode()) {
      focusTextExtent(hit.range.blockId, hit.localStartOffset, hit.localEndOffset)?.let { extent ->
        focusWordExtent = extent
        if (focusPanelHeightPx > 0f) applyFocusLift(currentFocusScroll(), animated = true)
      }
    }

    // (So must a page that moves up for the panel.)
    if (focusPanelHeightPx > 0f) liftPages(animated = true)

    val event = mutableMapOf<String, Any>(
      "text" to hit.text,
      "placement" to hit.placement,
      "pageIndex" to hit.range.pageIndex,
      "blockId" to hit.range.blockId,
      "sourceStartOffset" to hit.range.sourceStartOffset,
      "sourceEndOffset" to hit.range.sourceEndOffset,
      "localStartOffset" to hit.localStartOffset,
      "localEndOffset" to hit.localEndOffset,
      "sentence" to hit.sentence
    )
    hit.range.spineIndex?.let { spineIndex ->
      event["spineIndex"] = spineIndex
    }
    // A phrase tap ("gave up"): the single word tapped inside it.
    if (hit.phraseWord.isNotEmpty()) {
      event["phraseWord"] = hit.phraseWord
    }
    if (hit.tapSourceOffset >= 0) {
      event["tapOffset"] = hit.tapSourceOffset
    }
    // Where the word sits in its sentence, give or take the trimming of
    // "sentence": tells two of the same word in one sentence apart.
    if (hit.sentenceSourceStart >= 0) {
      event["sentenceOffset"] = max(0, hit.range.sourceStartOffset - hit.sentenceSourceStart)
    }

    onWordSelected(event)
  }

  private fun handlePageTextSelected(selection: TextSelectionHit) {
    // A held selection replaces the word's lookup, and its translation.
    fadeOutContextSentence()
    activeSelectionRanges = selection.ranges
    activeSelectionKind = ActiveSelectionKind.TEXT
    pageAdapter?.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
    invalidateVisiblePageHighlights()
    // Focus mode: the AI explanation coming up keeps the held text's start in
    // view (all of it when it fits).
    if (isFocusMode()) {
      focusSelectionExtent(selection.ranges)?.let { extent ->
        focusWordExtent = extent
        if (focusPanelHeightPx > 0f) applyFocusLift(currentFocusScroll(), animated = true)
      }
    }

    if (focusPanelHeightPx > 0f) liftPages(animated = true)

    val event = mutableMapOf<String, Any>(
      "text" to selection.text,
      "placement" to selection.placement,
      "ranges" to selection.ranges.map { range ->
        rangeEventMap(range) + ("text" to (visiblePageView()?.textOfRange(range) ?: ""))
      }
    )
    event.putAll(selectionPlaces())
    selection.ranges.firstOrNull()?.let { firstRange ->
      event["pageIndex"] = firstRange.pageIndex
      event["blockId"] = firstRange.blockId
      event["sourceStartOffset"] = firstRange.sourceStartOffset
      event["sourceEndOffset"] = selection.ranges.last().sourceEndOffset
      firstRange.spineIndex?.let { spineIndex ->
        event["spineIndex"] = spineIndex
      }
      // The sentence the selection starts in, for the AI explanation.
      pages.firstNotNullOfOrNull { page ->
        page.blocks.firstOrNull { block ->
          block.blockId == firstRange.blockId && page.spineIndex == firstRange.spineIndex
        }
      }?.let { block ->
        val text = block.plainText.ifEmpty { block.styledText?.toString() ?: "" }
        val start = firstRange.sourceStartOffset - block.sourceStartOffset
        val end = selection.ranges.last().sourceEndOffset - block.sourceStartOffset
        if (text.isNotEmpty() && start in 0..text.length) {
          event["sentence"] = sentenceForOffsets(text, start, end.coerceIn(start, text.length))
        }
      }
    }

    // A highlight that comes now is one just made, even the book's first.
    userHighlightsArrived = true
    onTextSelected(event)
  }

  // The page itself was tapped where there's no word (or a drag selected
  // nothing). `fromTap` tells the reader apart from clears it causes itself
  // (a page turn, a chapter pull): with nothing open, a tap brings the
  // reader's controls back from full screen.
  private fun handlePageSelectionCleared() {
    clearActiveSelection(dispatchEvent = false)
    onSelectionCleared(mapOf("fromTap" to true))
  }

  private fun handlePageSelectionDragStateChanged(isDraggingSelection: Boolean) {
    viewPager.isUserInputEnabled = !isDraggingSelection
    continuousScrollView.requestDisallowInterceptTouchEvent(isDraggingSelection)
    // The menu steps aside while the selection is being changed, and comes
    // back out of the lens where the selection ended up.
    val event = mutableMapOf<String, Any>("active" to isDraggingSelection)
    if (!isDraggingSelection) {
      event.putAll(selectionPlaces())
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
        selectionLens?.bounds()?.let { event["lens"] = windowRect(this, it) }
      }
      handleSelectionTouch(null)
    }
    onSelectionDrag(event)
  }

  private fun handleNoteIconTapped(noteId: String, view: EpubPageView, icon: android.graphics.RectF) {
    onHighlightNotePress(mapOf("id" to noteId, "box" to windowRect(view, icon)))
  }

  private fun handlePageEdgeAction(kind: ReaderEdgeKind) {
    clearActiveSelection(dispatchEvent = true)
    when (kind) {
      ReaderEdgeKind.BOOK_FINISHED -> onChapterEnd(mapOf<String, Any>())
    }
  }

  private fun clearActiveSelection(dispatchEvent: Boolean, forceEvent: Boolean = false) {
    val hadSelection = activeSelectionRanges.isNotEmpty()
    // The word's sentence translation closes with its lookup, so its wash goes too.
    fadeOutContextSentence()
    activeSelectionRanges = emptyList()
    activeSelectionKind = null
    pageAdapter?.updateActiveSelectionRanges(activeSelectionRanges, activeSelectionKind)
    invalidateVisiblePageHighlights()
    viewPager.isUserInputEnabled = true
    continuousScrollView.requestDisallowInterceptTouchEvent(false)

    if (dispatchEvent && (hadSelection || forceEvent)) {
      onSelectionCleared(mapOf<String, Any>())
    }
  }

  private fun rangeEventMap(range: TextRange): Map<String, Any> {
    val event = mutableMapOf<String, Any>(
      "pageIndex" to range.pageIndex,
      "blockId" to range.blockId,
      "sourceStartOffset" to range.sourceStartOffset,
      "sourceEndOffset" to range.sourceEndOffset
    )
    range.spineIndex?.let { spineIndex ->
      event["spineIndex"] = spineIndex
    }
    return event
  }

  private fun invalidateVisiblePageHighlights() {
    pageAdapter?.invalidateVisiblePages(recyclerView(), viewPager.currentItem)
    if (isVerticalLayoutMode()) {
      val page = pages.getOrNull(continuousPageIndex) ?: return
      continuousPageView.updateHighlights(
        activeSelectionRanges = activeSelectionRanges,
        activeSelectionKind = activeSelectionKind,
        savedHighlightRanges = savedHighlightRangesByPage[page.pageIndex].orEmpty(),
        levelRanges = levelRangesByPage[page.pageIndex].orEmpty(),
        activeHighlightColor = activeHighlightColor,
        textSelectionHighlightColor = textSelectionHighlightColor,
        savedHighlightColor = savedHighlightColor,
        savedHighlightTextColor = savedHighlightTextColor,
        levelUnderlineEasyColor = levelUnderlineEasyColor,
        levelUnderlineMidColor = levelUnderlineMidColor,
        levelUnderlineHardColor = levelUnderlineHardColor
      )
    }
  }

  private fun recyclerView(): RecyclerView? {
    return viewPager.getChildAt(0) as? RecyclerView
  }

  private fun rebuildSavedHighlightRanges() {
    val savedHighlights = buildHighlightRanges(
      sourcePages = pages,
      matcher = highlightMatcher,
      label = "saved",
      collectContexts = true,
      strengthForTerm = ::savedStrengthForTerm
    )
    savedHighlightRangesByPage = withUserHighlights(savedHighlights.rangesByPage, pages)
    savedHighlightContextsByPage = savedHighlights.contextsByPage
    savedTermsByPage = savedHighlights.termsByPage
    pageAdapter?.updateSavedHighlightRanges(savedHighlightRangesByPage)
    invalidateVisiblePageHighlights()
  }

  fun setUserHighlights(highlights: List<Any?>) {
    val next = highlights.mapNotNull { raw ->
      val map = raw as? Map<*, *> ?: return@mapNotNull null
      val spineIndex = (map["spineIndex"] as? Number)?.toInt() ?: return@mapNotNull null
      val blockId = map["blockId"] as? String ?: return@mapNotNull null
      val start = (map["sourceStartOffset"] as? Number)?.toInt() ?: return@mapNotNull null
      val end = (map["sourceEndOffset"] as? Number)?.toInt() ?: return@mapNotNull null
      val color = (map["color"] as? String)?.let { runCatching { Color.parseColor(it) }.getOrNull() }
        ?: return@mapNotNull null
      val noteId = (map["noteId"] as? String)?.takeIf { it.isNotBlank() }
      if (end <= start) {
        null
      } else {
        UserHighlight(
          spineIndex, blockId, start, end, color, noteId,
          id = map["id"] as? String ?: "$spineIndex:$blockId:$start:$end",
          flash = (map["flash"] as? Number)?.toInt() ?: 0
        )
      }
    }
    if (next == userHighlights) return
    val before = userHighlights.associateBy { it.id }
    val now = SystemClock.uptimeMillis()
    // The ones a book opens with are simply there; one made while reading is
    // laid down like a pen's stroke.
    next.forEach { highlight ->
      val earlier = before[highlight.id]
      if (earlier == null && userHighlightsArrived && !reduceMotion) highlightLaidAt[highlight.id] = now
      if (highlight.flash != 0 && highlight.flash != (earlier?.flash ?: 0)) {
        highlightFlashedAt[highlight.id] = now + HIGHLIGHT_FLASH_DELAY_MS
      }
    }
    userHighlightsArrived = true
    userHighlights = next
    rebuildSavedHighlightRanges()
  }

  private fun highlightMotionFor(highlight: UserHighlight): HighlightMotion? {
    val now = SystemClock.uptimeMillis()
    val laid = highlightLaidAt[highlight.id]?.let { (now - it).toFloat() / HIGHLIGHT_WIPE_MS }
    if (laid != null && laid >= 1f) highlightLaidAt.remove(highlight.id)
    val flashed = highlightFlashedAt[highlight.id]?.let { (now - it).toFloat() / HIGHLIGHT_FLASH_MS }
    if (flashed != null && flashed >= 1f) highlightFlashedAt.remove(highlight.id)
    if ((laid == null || laid >= 1f) && (flashed == null || flashed >= 1f)) return null
    return HighlightMotion(
      wipe = laid?.coerceIn(0f, 1f)?.let { 1f - (1f - it) * (1f - it) } ?: 1f,
      // Up and back down, twice.
      flash = flashed?.takeIf { it in 0f..1f }
        ?.let { kotlin.math.sin(it * 2f * Math.PI.toFloat()).let { wave -> wave * wave } } ?: 0f
    )
  }

  // The reader's highlights on each page, added to that page's saved-word
  // ranges (they draw in the same pass, as plain colored boxes).
  private fun withUserHighlights(
    rangesByPage: Map<Int, List<TextRange>>,
    sourcePages: List<ReaderPage>
  ): Map<Int, List<TextRange>> {
    if (userHighlights.isEmpty()) return rangesByPage
    val merged = rangesByPage.mapValues { (_, ranges) -> ranges.toMutableList() }.toMutableMap()
    sourcePages.forEach { page ->
      page.blocks.forEach blockLoop@{ block ->
        if (block.type != "text") return@blockLoop
        val blockStart = block.sourceStartOffset
        val blockEnd = blockStart + block.plainText.ifEmpty { block.styledText?.toString() ?: "" }.length
        userHighlights.forEach { highlight ->
          if (highlight.spineIndex != page.spineIndex || highlight.blockId != block.blockId) return@forEach
          val start = max(highlight.sourceStartOffset, blockStart)
          val end = min(highlight.sourceEndOffset, blockEnd)
          if (start >= end) return@forEach
          merged.getOrPut(page.pageIndex) { mutableListOf() }.add(
            TextRange(
              pageIndex = page.pageIndex,
              spineIndex = page.spineIndex,
              blockId = block.blockId,
              sourceStartOffset = start,
              sourceEndOffset = end,
              userColor = highlight.color,
              noteId = highlight.noteId?.takeIf { start == highlight.sourceStartOffset },
              userHighlight = highlight
            )
          )
        }
      }
    }
    return merged
  }

  private fun rebuildLevelUnderlineRanges() {
    val levelHighlights = buildHighlightRanges(
      pages,
      levelMatcher,
      "level",
      weightForPriority = ::levelWeightForPriority,
      pinyinForPriority = ::levelPinyinForPriority,
      reinforcedForPriority = ::levelReinforcedForPriority,
      glossForPriority = ::levelGlossForPriority,
      annotationOnlyForPriority = ::levelAnnotationOnlyForPriority
    )
    val marksBefore = visibleLevelMarks(levelRangesByPage)
    levelRangesByPage = levelHighlights.rangesByPage
    levelTermsByPage = levelHighlights.termsByPage
    // Word help arriving, or a level change re-shading the page, plays the
    // wave; a word or two coming or going just appears.
    armLevelReveal(RevealWave.kindFor(marksBefore, visibleLevelMarks(levelRangesByPage)))
    // Exposures leave out words inside the phrases just matched.
    rebuildExposureRanges(pages)
    pageAdapter?.updateLevelUnderlineRanges(levelRangesByPage)
    invalidateVisiblePageHighlights()
  }

  private fun savedStrengthForTerm(term: String): Float = highlightStrengths[term] ?: 1f

  private fun levelWeightForPriority(priority: Int): Float? =
    levelWeights.getOrNull(priority)

  private fun levelPinyinForPriority(priority: Int): String? =
    levelPinyins.getOrNull(priority)

  private fun levelReinforcedForPriority(priority: Int): Boolean =
    levelReinforcedFlags.getOrNull(priority) ?: false

  private fun levelGlossForPriority(priority: Int): String? =
    levelGlosses.getOrNull(priority)

  private fun levelAnnotationOnlyForPriority(priority: Int): Boolean =
    levelAnnotationOnlyFlags.getOrNull(priority) ?: false

  private fun refreshEdgeStatesForCurrentPages() {
    if (pages.isEmpty() || pages.none { page -> page.edgeState != null }) {
      return
    }

    val windowSnapshot = chapterWindow.takeIf { it.isNotEmpty() }
      ?: currentChapterWindowFromBlocks()
    if (windowSnapshot.isEmpty()) {
      return
    }

    val totalSpineItems = bookManifest.intValue("totalSpineItems")
      ?: (windowSnapshot.maxOfOrNull { chapter -> chapter.spineIndex }?.plus(1) ?: 0)
    val edgeStateBySpine = windowSnapshot
      .mapNotNull { chapter ->
        edgeStateForChapter(chapter, totalSpineItems)?.let { edgeState ->
          chapter.spineIndex to edgeState
        }
      }
      .toMap()

    var changed = false
    val nextPages = pages.map { page ->
      if (page.edgeState == null) {
        return@map page
      }

      val nextEdgeState = page.spineIndex?.let { spineIndex -> edgeStateBySpine[spineIndex] }
        ?: return@map page
      if (nextEdgeState == page.edgeState) {
        page
      } else {
        changed = true
        page.copy(edgeState = nextEdgeState)
      }
    }

    if (!changed) {
      return
    }

    pages = nextPages
    pageAdapter?.updatePages(pages)
    if (isVerticalLayoutMode()) {
      bindContinuousPage(continuousPageIndex, readerBackgroundColor(), resetScroll = false)
    }
  }

  private fun buildHighlightRanges(
    sourcePages: List<ReaderPage>,
    matcher: HighlightMatcher,
    label: String,
    collectContexts: Boolean = false,
    // Level underlines only: resolves a match's gradient weight from its matcher
    // priority. Null (every other range kind) leaves TextRange.levelWeight unset.
    weightForPriority: ((Int) -> Float?)? = null,
    // Level underlines only: the word's pinyin, drawn above it when annotations are on.
    pinyinForPriority: ((Int) -> String?)? = null,
    // Level underlines only (§8): whether the word is hard+frequent ("reinforced").
    reinforcedForPriority: ((Int) -> Boolean)? = null,
    // Level terms only: the word's short translation, drawn under it when on.
    glossForPriority: ((Int) -> String?)? = null,
    // Saved highlights only: the box's strength for a matched term.
    strengthForTerm: ((String) -> Float)? = null,
    // Level terms only: annotation-only words get no underline and no exposure.
    annotationOnlyForPriority: ((Int) -> Boolean)? = null
  ): HighlightBuildResult {
    if (sourcePages.isEmpty() || matcher.termCount == 0) {
      Log.d(
        TAG,
        "$label highlight ranges built: terms=${matcher.termCount} pages=${sourcePages.size} matches=0"
      )
      return HighlightBuildResult(emptyMap())
    }

    val rangesByPage = mutableMapOf<Int, MutableList<TextRange>>()
    val contextsByPage = mutableMapOf<Int, MutableList<Map<String, Any>>>()
    val termsByPage = mutableMapOf<Int, List<String>>()

    sourcePages.forEach { page ->
      val pageRanges = mutableListOf<TextRange>()
      val pageContexts = mutableListOf<Map<String, Any>>()
      val seenContextKeys = mutableSetOf<String>()
      // LinkedHashSet: a term repeated on the page is one exposure, not several.
      val pageTerms = linkedSetOf<String>()

      page.blocks.forEach blockLoop@{ block ->
        if (block.type != "text") {
          return@blockLoop
        }

        val text = block.plainText.ifEmpty { block.styledText?.toString() ?: "" }
        if (text.isEmpty()) {
          return@blockLoop
        }

        // The words placed in this block, in matcher order (longest first).
        // A graded word that only partly overlaps tap-only words (annotation-
        // only: a Chinese book's other words, drawn as nothing) takes their
        // place: in text without spaces a neighbouring word straddles nearly
        // every graded word, and each one it took left a hard word unmarked.
        // Inside a longer word that wholly contains it, a word stays part of
        // that word (有 in 只有).
        val placed = mutableListOf<Pair<HighlightMatch, Boolean>>()
        matcher.find(text).forEach { match ->
          if (!hasTokenBoundary(text, match.term, match.start, match.end)) return@forEach
          val annotationOnly = annotationOnlyForPriority?.invoke(match.priority) ?: false
          val conflicts = placed.filter { (other, _) -> match.start < other.end && match.end > other.start }
          if (conflicts.isNotEmpty()) {
            val takesOver = !annotationOnly && conflicts.all { (other, otherAnnotationOnly) ->
              otherAnnotationOnly && !(other.start <= match.start && other.end >= match.end)
            }
            if (!takesOver) return@forEach
            placed.removeAll(conflicts)
          }
          placed.add(match to annotationOnly)
        }

        placed.sortedBy { (match, _) -> match.start }.forEach { (match, annotationOnly) ->
          run {
            if (!annotationOnly) {
              pageTerms.add(match.term)
            }
            pageRanges.add(
              TextRange(
                pageIndex = page.pageIndex,
                spineIndex = page.spineIndex,
                blockId = block.blockId,
                sourceStartOffset = block.sourceStartOffset + match.start,
                sourceEndOffset = block.sourceStartOffset + match.end,
                levelWeight = if (annotationOnly) null else weightForPriority?.invoke(match.priority),
                pinyin = pinyinForPriority?.invoke(match.priority),
                levelReinforced = reinforcedForPriority?.invoke(match.priority) ?: false,
                gloss = glossForPriority?.invoke(match.priority),
                annotationOnly = annotationOnly,
                strength = strengthForTerm?.invoke(match.term) ?: 1f,
                term = match.term
              )
            )

            if (collectContexts) {
              val sentence = sentenceForOffsets(text, match.start, match.end)
              val key = "${match.term}|${sentence}|${block.blockId}"
              if (!seenContextKeys.contains(key)) {
                seenContextKeys.add(key)
                pageContexts.add(
                  mapOf(
                    "text" to match.term,
                    "sentence" to sentence,
                    "blockId" to block.blockId
                  )
                )
              }
            }
          }
        }
      }

      if (pageRanges.isNotEmpty()) {
        rangesByPage[page.pageIndex] = pageRanges
          .sortedWith(compareBy<TextRange> { it.blockId }
            .thenBy { it.sourceStartOffset }
          .thenBy { it.sourceEndOffset })
          .toMutableList()
      }

      if (pageContexts.isNotEmpty()) {
        contextsByPage[page.pageIndex] = pageContexts
      }

      if (pageTerms.isNotEmpty()) {
        termsByPage[page.pageIndex] = pageTerms.toList()
      }
    }

    val matchCount = rangesByPage.values.sumOf { ranges -> ranges.size }
    val drawnCount = rangesByPage.values.sumOf { ranges -> ranges.count { !it.annotationOnly } }
    Log.d(
      TAG,
      "$label highlight ranges built: terms=${matcher.termCount} pages=${sourcePages.size} " +
        "matches=$matchCount underlined=$drawnCount"
    )

    return HighlightBuildResult(rangesByPage, contextsByPage, termsByPage)
  }

  private fun sentenceForOffsets(text: String, startOffset: Int, endOffset: Int): String {
    if (text.isBlank()) {
      return ""
    }

    val safeStart = startOffset.coerceIn(0, text.length)
    val safeEnd = endOffset.coerceIn(safeStart, text.length)
    val sentenceBoundaries = setOf('.', '!', '?', '。', '！', '？', '\n')
    var start = safeStart
    var end = safeEnd

    while (start > 0 && !sentenceBoundaries.contains(text[start - 1])) {
      start -= 1
    }

    while (end < text.length && !sentenceBoundaries.contains(text[end])) {
      end += 1
    }

    if (end < text.length && sentenceBoundaries.contains(text[end]) && text[end] != '\n') {
      end += 1
    }

    return text.substring(start, end).trim().ifBlank { text.trim() }
  }

  private fun normalizeHighlightTerms(terms: List<Any?>): List<String> {
    return terms
      .mapNotNull { term -> (term as? String)?.trim()?.takeIf { it.isNotEmpty() } }
      .distinct()
      .sortedWith(compareByDescending<String> { it.length }.thenBy { it })
  }

  /**
   * Normalize the `levelTerms` prop into matcher input. Entries arrive as
   * `{ text, weight }` records; a bare string is accepted too and lands at the
   * hard end of the gradient, so a caller that only has a word list still gets a
   * sane mark rather than an invisible one.
   *
   * Sorted longest-first for the same reason `normalizeHighlightTerms` is: the
   * matcher resolves overlaps by priority, so the longest surface must win.
   */
  private fun normalizeLevelTerms(terms: List<Any?>): List<LevelTerm> {
    return terms
      .mapNotNull { entry ->
        when (entry) {
          is String -> entry.trim().takeIf { it.isNotEmpty() }?.let { LevelTerm(it, 1f) }
          is Map<*, *> -> {
            val text = (entry["text"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            val weight = (entry["weight"] as? Number)?.toFloat() ?: 1f
            val pinyin = (entry["pinyin"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            val reinforced = (entry["category"] as? String) == "reinforced"
            val gloss = (entry["gloss"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
            val annotationOnly = entry["annotationOnly"] == true
            val rank = (entry["rank"] as? Number)?.toFloat()?.takeIf { it.isFinite() } ?: 0f
            text?.let { LevelTerm(it, weight.coerceIn(0f, 1f), pinyin, reinforced, gloss, annotationOnly, rank) }
          }
          else -> null
        }
      }
      .distinctBy { it.text }
      // Longest first; among equal lengths the commoner word (rank) first.
      .sortedWith(
        compareByDescending<LevelTerm> { it.text.length }
          .thenByDescending { it.rank }
          .thenBy { it.text }
      )
  }

  private fun hasTokenBoundary(
    text: String,
    term: String,
    start: Int,
    end: Int
  ): Boolean {
    val startsWithToken = term.firstOrNull()?.let { isReaderTokenChar(it) } == true
    val endsWithToken = term.lastOrNull()?.let { isReaderTokenChar(it) } == true
    val startsWithCjk = term.firstOrNull()?.let { isCjkIdeograph(it) } == true
    val endsWithCjk = term.lastOrNull()?.let { isCjkIdeograph(it) } == true

    // Korean text arrives with WORD JOINER (U+2060) between a word's syllables
    // (see src/koreanLineBreak.js); it's invisible and never a boundary, so
    // look past it to the real neighbour.
    var before = start - 1
    while (before >= 0 && text[before] == WORD_JOINER) before--
    var after = end
    while (after < text.length && text[after] == WORD_JOINER) after++

    if (startsWithToken && !startsWithCjk && before >= 0 && isReaderTokenChar(text[before])) {
      return false
    }

    if (endsWithToken && !endsWithCjk && after < text.length && isReaderTokenChar(text[after])) {
      return false
    }

    return true
  }

  private fun overlapsAny(ranges: List<Pair<Int, Int>>, start: Int, end: Int): Boolean {
    return ranges.any { (rangeStart, rangeEnd) ->
      start < rangeEnd && end > rangeStart
    }
  }

  private fun remapSelectionRangesForPages(
    selectionRanges: List<TextRange>,
    candidatePages: List<ReaderPage>
  ): List<TextRange> {
    if (selectionRanges.isEmpty()) {
      return emptyList()
    }

    return selectionRanges.mapNotNull { selection ->
      candidatePages.forEach pageLoop@{ page ->
        if (page.spineIndex != selection.spineIndex) {
          return@pageLoop
        }

        page.blocks.forEach blockLoop@{ block ->
          if (block.type != "text" || block.blockId != selection.blockId) {
            return@blockLoop
          }

          val blockTextLength = block.plainText.ifEmpty { block.styledText?.toString() ?: "" }.length
          val blockStart = block.sourceStartOffset
          val blockEnd = blockStart + blockTextLength
          val intersects = selection.sourceStartOffset < blockEnd &&
            selection.sourceEndOffset > blockStart

          if (intersects) {
            return@mapNotNull selection.copy(pageIndex = page.pageIndex)
          }
        }
      }

      null
    }
  }

  private fun updateHighlightColorsForTheme() {
    activeHighlightColor = themePalette.activeHighlightColor
    textSelectionHighlightColor = themePalette.textSelectionHighlightColor
    savedHighlightColor = themePalette.savedHighlightColor
    savedHighlightTextColor = themePalette.savedHighlightTextColor
    levelUnderlineEasyColor = themePalette.levelUnderlineEasyColor
    levelUnderlineMidColor = themePalette.levelUnderlineMidColor
    levelUnderlineHardColor = themePalette.levelUnderlineHardColor

    pageAdapter?.updateThemePalette(themePalette)
    pageAdapter?.updateHighlightColors(
      activeHighlightColor,
      textSelectionHighlightColor,
      savedHighlightColor,
      savedHighlightTextColor,
      levelUnderlineEasyColor,
      levelUnderlineMidColor,
      levelUnderlineHardColor
    )
    invalidateVisiblePageHighlights()
  }

  // How a page leaves when it is turned (PageTurn.kt). With reduced motion the
  // pages only slide.
  fun setPageTurn(style: String) {
    val next = PageTurnStyle.from(style)
    if (next == pageTurnStyle) return
    val sidesChanged = next.goesUp != pageTurnStyle.goesUp
    pageTurnStyle = next
    applyPageTurnStyle()
    // Between sideways and upward the pages go in again, in a pager turned
    // with them.
    if (sidesChanged && readerRenderMode == "paged") {
      clearActiveSelection(dispatchEvent = true)
      liftPages(animated = false)
      chapterTransitionDirection = "none"
      repaginate(resetToFirstPage = true)
    }
  }

  private fun applyPageTurnStyle() {
    pageTurnLook.style = when {
      pagerBySentence -> PageTurnStyle.FADE
      // (Until the pager is turned to suit the style.)
      reduceMotion || pageTurnStyle.goesUp != pagerUpright -> PageTurnStyle.SLIDE
      else -> pageTurnStyle
    }
    // A turning sheet is drawn up to the top of the screen, past the pager.
    // (Only here: in the other modes the text scrolls under these bounds.)
    val open = readerRenderMode == "paged" && pageTurnLook.turnsSheets
    clipChildren = !open
    // (ExpoView clips what it draws to its own bounds while this is on.)
    clipToPadding = !open
    viewPager.clipChildren = !open
    recyclerView()?.clipChildren = !open
  }

  fun setSentencePages(enabled: Boolean) {
    if (sentencePages == enabled) return
    if (readerRenderMode == "paged") {
      noteFocusLeft()
      coverPage(FOCUS_COVER_FADE_MS)
    }
    sentencePages = enabled
    clearActiveSelection(dispatchEvent = false)
    pageAdapter?.updateListenSentences(recyclerView(), emptyList())
    liftPages(animated = false)
    chapterTransitionDirection = "none"
    // As in a change of render mode: back to the same spot in the new pages.
    if (readerRenderMode == "paged") repaginate(resetToFirstPage = true)
  }

  // Lone sentences and clipboard pages turn up and down, others sideways. Done as the new pages go
  // in: turning the pager shifts it off its page, and the spot it shifted to
  // would be reported, and restored, as the reader's.
  private fun turnPagerToSuitPages(): Boolean {
    val upright = sentencePages || pageTurnStyle.goesUp
    val turned = pagerUpright != upright
    if (pagerBySentence == sentencePages && !turned) return false
    pagerBySentence = sentencePages
    pagerUpright = upright
    pageTurnLook.vertical = upright
    suppressPageEvents = true
    viewPager.orientation = if (upright) ViewPager2.ORIENTATION_VERTICAL else ViewPager2.ORIENTATION_HORIZONTAL
    suppressPageEvents = false
    applyPageTurnStyle()
    return turned
  }

  private fun placeRestingPages() {
    if (!pagerUpright || viewPager.scrollState != ViewPager2.SCROLL_STATE_IDLE) return
    val pager = recyclerView() ?: return
    for (index in 0 until pager.childCount) {
      val child = pager.getChildAt(index)
      val item = pager.getChildAdapterPosition(child)
      if (item == RecyclerView.NO_POSITION) continue
      (child as? PageTurnFrame)?.turn(pageTurnLook, (item - viewPager.currentItem).toFloat())
    }
  }

  // Moves the pages up for the open panel: a lone sentence just far enough to
  // end above it, a clipboard page for the sentence looked up on it.
  private fun liftPages(animated: Boolean) {
    val page = pages.getOrNull(logicalDisplayIndex(viewPager.currentItem))
    val lift = when {
      focusPanelHeightPx <= 0f || page == null || page.blocks.isEmpty() -> 0f
      pagerBySentence -> sentencePageLift(page)
      pagerUpright -> lookupLift(page)
      else -> 0f
    }
    pageLiftAnimator?.cancel()
    pageLiftAnimator = null
    if (lift == pageTurnLook.lift) return
    if (!animated || readerRenderMode != "paged") {
      pageTurnLook.lift = lift
      viewPager.requestTransform()
      return
    }
    pageLiftAnimator = ValueAnimator.ofFloat(pageTurnLook.lift, lift).apply {
      duration = FOCUS_PANEL_LIFT_DURATION_MS
      interpolator = PathInterpolator(0.22f, 0.61f, 0.36f, 1f)
      addUpdateListener {
        pageTurnLook.lift = it.animatedValue as Float
        viewPager.requestTransform()
      }
      start()
    }
  }

  private fun panelWindowBottom(): Float = layoutHeight - focusPanelHeightPx - focusSpanBottomMarginPx()

  // Never past the top of the page.
  private fun sentencePageLift(page: ReaderPage): Float {
    val height = page.blocks.sumOf { block ->
      block.marginTop + block.marginBottom +
        (if (block.type == "image") block.imageHeight else block.textLayout?.height ?: 0)
    }
    val top = pagePaddingV + page.blocks.first().marginTop
    return (pagePaddingV + height - panelWindowBottom()).coerceIn(0f, max(0f, top - focusSpanBottomMarginPx()))
  }

  // As far as the whole sentence needs to end above the panel, while its first
  // line stays clear of the translation at the top; the word itself always
  // clears the panel.
  private fun lookupLift(page: ReaderPage): Float {
    val first = activeSelectionRanges.firstOrNull() ?: return pageTurnLook.lift
    val last = activeSelectionRanges.last()
    val start = extentOnPage(page, first.blockId, first.sourceStartOffset, first.sourceStartOffset + 1) ?: return 0f
    val end = extentOnPage(page, last.blockId, last.sourceEndOffset - 1, last.sourceEndOffset) ?: start
    val sentence = contextSentence
      ?.takeIf { activeSelectionKind == ActiveSelectionKind.WORD && it.blockId == first.blockId }
      ?.let { extentOnPage(page, it.blockId, it.sourceStartOffset, it.sourceEndOffset) }
      ?: (start.first to end.second)
    val bottom = panelWindowBottom()
    val topRoom = LIFTED_SENTENCE_TOP_DP * resources.displayMetrics.density
    return (sentence.second - bottom)
      .coerceIn(0f, max(0f, sentence.first - topRoom))
      .coerceAtLeast(start.second - bottom)
  }

  private fun extentOnPage(page: ReaderPage, blockId: String, start: Int, end: Int): Pair<Int, Int>? =
    textExtent(page, pagePaddingV, blockId, start, end, source = true)

  // Where a touch is along the way the pages turn.
  private fun alongPager(event: MotionEvent): Float = if (pagerUpright) event.y else event.x

  // The fold starts from the corner nearer the finger; the lower one unless
  // the page is taken near its top.
  private fun holdPageAt(x: Float, y: Float) {
    if (viewPager.scrollState != ViewPager2.SCROLL_STATE_IDLE || viewPager.height <= 0) return
    val fromMiddle = y / (viewPager.height / 2f) - 1f
    pageTurnLook.fromBottom = fromMiddle > -0.35f
    pageTurnLook.hold = abs(fromMiddle).coerceIn(0.3f, 1f)
    pageTurnLook.side = (x / (viewPager.width / 2f) - 1f).coerceIn(-1f, 1f)
  }

  private fun trackEdgeSwipe(event: MotionEvent) {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) holdPageAt(event.x, event.y)
    if (isChapterTransitionAnimating) {
      return
    }

    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        dragStartPage = viewPager.currentItem
        dragStartX = alongPager(event)
        dragLatestX = alongPager(event)
        pendingEdgeNavigation = null
      }
      MotionEvent.ACTION_MOVE -> {
        dragLatestX = alongPager(event)
      }
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> {
        dragLatestX = alongPager(event)
        val total = pages.size
        val startPage = dragStartPage
        val deltaX = dragLatestX - dragStartX

        if (total > 0 && startPage == viewPager.currentItem && abs(deltaX) > touchSlop) {
          pendingEdgeNavigation = when {
            startPage == total - 1 && deltaX < -touchSlop -> "end"
            startPage == 0 && deltaX > touchSlop -> "start"
            else -> null
          }
          pendingEdgeNavigation?.let { direction ->
            Log.d(
              TAG,
              "edge swipe detected: direction=$direction page=$startPage total=$total " +
                "deltaX=$deltaX"
            )
          }
        }

        dragStartPage = -1
        post {
          if (viewPager.scrollState == ViewPager2.SCROLL_STATE_IDLE) {
            flushPendingEdgeNavigation()
          }
        }
      }
    }
  }

  private fun flushPendingEdgeNavigation() {
    when (pendingEdgeNavigation) {
      "end" -> reportReadingDirection(1)
      "start" -> reportReadingDirection(-1)
    }
    when (pendingEdgeNavigation) {
      "end" -> onChapterEnd(mapOf<String, Any>())
      "start" -> onChapterStart(mapOf<String, Any>())
    }
    pendingEdgeNavigation = null
    userDraggedPager = false
  }

  private fun flushChapterCommitIfNeeded() {
    val displayIndex = viewPager.currentItem
    val page = pages.getOrNull(displayIndex) ?: return
    val nextSpineIndex = page.spineIndex ?: return
    val previousSpineIndex = committedSpineIndex

    if (previousSpineIndex == nextSpineIndex) {
      return
    }

    val direction = when {
      previousSpineIndex == null -> "none"
      nextSpineIndex > previousSpineIndex -> "next"
      nextSpineIndex < previousSpineIndex -> "previous"
      else -> "none"
    }
    committedSpineIndex = nextSpineIndex

    Log.d(
      TAG,
      "chapter commit: direction=$direction spine=$nextSpineIndex " +
        "page=${page.chapterPageIndex}/${page.chapterPageCount}"
    )
    onChapterCommit(
      mapOf(
        "spineIndex" to nextSpineIndex,
        "href" to page.href,
        "path" to page.path,
        "pageIndex" to page.chapterPageIndex,
        "pagesInChapter" to page.chapterPageCount,
        "firstBlockId" to (page.blocks.firstOrNull()?.blockId ?: ""),
        "direction" to direction
      ) + anchorEventFields(pagedAnchorFor(page))
    )
  }

  private fun finishChapterTransitionIfNeeded() {
    if (!isChapterTransitionAnimating) {
      return
    }

    val logicalPage = logicalPageForDisplayPosition(viewPager.currentItem)
    val adapter = pageAdapter ?: return

    isChapterTransitionAnimating = false
    pagePositionOffset = 0
    suppressPageEvents = true
    adapter.updatePages(pages)
    viewPager.setCurrentItem(logicalPage, false)
    suppressPageEvents = false
    previousPageIndex = logicalPage
    dispatchPageChange(logicalPage, pages.size)
    refreshPagedFocus()
  }

  private fun applyRestorePositionToCurrentPagesIfPossible(force: Boolean = false) {
    if (pages.isEmpty() || isChapterTransitionAnimating) {
      return
    }

    if (isVerticalLayoutMode()) {
      val targetChapterPage = pageIndexForRestorePosition(pages) ?: return
      if (targetChapterPage == continuousPageIndex && !force) {
        // In-chapter restore echoes (JS refreshes the prop on every page
        // event) must not yank the scroll position mid-read. A seek is
        // deliberate, so it passes: in continuous mode a "page" is the whole
        // chapter, meaning every in-chapter jump lands here.
        return
      }

      // Rebinding with resetScroll re-runs continuousRestoreScrollTarget, which
      // resolves the saved block anchor to a scroll offset. It is the only path
      // that can move within a chapter.
      bindContinuousPage(targetChapterPage, readerBackgroundColor(), resetScroll = true)
      if (isFocusMode()) {
        dispatchFocusPageChange()
      }
      return
    }

    val targetPage = pageIndexForRestorePosition(pages) ?: return
    if (targetPage == viewPager.currentItem) {
      return
    }

    suppressPageEvents = true
    previousPageIndex = pages.getOrNull(targetPage)?.chapterPageIndex ?: targetPage
    viewPager.setCurrentItem(targetPage, false)
    suppressPageEvents = false
    dispatchPageChange(targetPage, pages.size)
    forcePagerRefresh()
  }

  private fun pageIndexForRestorePosition(candidatePages: List<ReaderPage>): Int? {
    if (candidatePages.isEmpty()) {
      return null
    }

    val restoreSpineIndex = restorePosition.intValue("spineIndex") ?: return null
    val currentSpineIndex = bookManifest.intValue("currentSpineIndex")
    if (currentSpineIndex != null && restoreSpineIndex != currentSpineIndex) {
      return null
    }

    val requestedPageIndex = restorePosition.intValue("pageIndex")
    val requestedFirstBlockId = restorePosition.stringValue("firstBlockId")
      ?.takeIf { it.isNotBlank() }

    val matchingChapterPages = candidatePages
      .mapIndexedNotNull { index, page ->
        if (page.spineIndex == restoreSpineIndex) index to page else null
      }

    if (matchingChapterPages.isEmpty()) {
      return null
    }

    // A point in the chapter from the scrubber (0..1).
    restorePosition.doubleValue("chapterFraction")?.let { fraction ->
      val pageIndex = (fraction.coerceIn(0.0, 1.0) * matchingChapterPages.lastIndex).roundToInt()
      return matchingChapterPages[pageIndex].first
    }

    // The exact character, when the position carries one: the saved page
    // number belongs to whatever layout it was saved in.
    restorePosition.stringValue("anchorBlockId")?.takeIf { it.isNotBlank() }?.let { anchorBlockId ->
      pageIndexForAnchor(
        candidatePages,
        restoreSpineIndex,
        anchorBlockId,
        restorePosition.intValue("anchorOffset") ?: 0
      )?.let { return it }
    }

    if (requestedPageIndex != null && requestedPageIndex in matchingChapterPages.indices) {
      val (displayIndex, requestedPage) = matchingChapterPages[requestedPageIndex]
      if (
        requestedFirstBlockId == null ||
        requestedPage.blocks.firstOrNull()?.blockId == requestedFirstBlockId ||
        requestedPage.blocks.any { block -> block.blockId == requestedFirstBlockId }
      ) {
        return displayIndex
      }
    }

    if (requestedFirstBlockId != null) {
      val firstBlockMatch = candidatePages.indexOfFirst { page ->
        page.spineIndex == restoreSpineIndex &&
          page.blocks.firstOrNull()?.blockId == requestedFirstBlockId
      }
      if (firstBlockMatch >= 0) {
        return firstBlockMatch
      }

      val containingBlockMatch = candidatePages.indexOfFirst { page ->
        page.spineIndex == restoreSpineIndex &&
          page.blocks.any { block -> block.blockId == requestedFirstBlockId }
      }
      if (containingBlockMatch >= 0) {
        return containingBlockMatch
      }
    }

    return requestedPageIndex
      ?.coerceIn(0, matchingChapterPages.lastIndex)
      ?.let { matchingChapterPages[it].first }
  }

  private fun signatureForRestorePosition(position: Map<String, Any?>): String {
    position["spineIndex"] ?: return ""
    // seekToken participates so that jumping back to a spot the reader has
    // since returned to still reads as a new position rather than an echo.
    return listOf(
      "spineIndex", "pageIndex", "pagesInChapter", "href", "firstBlockId", "seekToken",
      "anchorBlockId", "anchorOffset"
    )
      .joinToString("|") { key -> "$key=${position[key] ?: ""}" }
  }

  private fun dispatchPageChange(pageIndex: Int, total: Int) {
    val page = pages.getOrNull(pageIndex)
    val href = page?.href?.takeIf { it.isNotBlank() }
      ?: page?.path?.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpineHref")
      ?.takeIf { it.isNotBlank() }
      ?: bookManifest.stringValue("currentSpinePath")
      ?: ""
    val chapterPageIndex = page?.chapterPageIndex ?: logicalPageForDisplayPosition(pageIndex)
    val chapterPageCount = page?.chapterPageCount?.takeIf { it > 0 } ?: total
    val event = mutableMapOf<String, Any>(
      "page" to chapterPageIndex,
      "total" to chapterPageCount,
      "globalPage" to pageIndex,
      "globalTotal" to total,
      "href" to href,
      "firstBlockId" to (page?.blocks?.firstOrNull()?.blockId ?: ""),
      "savedHighlights" to (page?.pageIndex?.let { savedHighlightContextsByPage[it] }.orEmpty())
    )
    page?.let { event.putAll(anchorEventFields(pagedAnchorFor(it))) }

    (page?.spineIndex ?: bookManifest.intValue("currentSpineIndex"))?.let { spineIndex ->
      event["spineIndex"] = spineIndex
    }

    onPageChange(event)
    beginPagedExposureUnit(page)
  }

  private fun logicalPageForDisplayPosition(position: Int): Int {
    if (pages.isEmpty()) {
      return 0
    }

    pages.getOrNull(position)?.chapterPageIndex?.let { return it }
    return (position - pagePositionOffset).coerceIn(0, pages.lastIndex)
  }

  private fun signatureForBlocks(blocks: List<Any?>): String {
    val firstId = blocks.firstOrNull().asMap()?.stringValue("id") ?: ""
    val lastId = blocks.lastOrNull().asMap()?.stringValue("id") ?: ""
    val textLength = blocks.sumOf { rawBlock ->
      rawBlock.asMap()?.stringValue("text")?.length ?: 0
    }
    val styleHash = blocks.fold(1) { acc, rawBlock ->
      val block = rawBlock.asMap()
      val blockStyleHash = block?.get("styleTokens")?.hashCode() ?: 0
      val spansStyleHash = block?.get("spans")?.hashCode() ?: 0

      (31 * acc) + blockStyleHash + spansStyleHash
    }

    return "${blocks.size}:$firstId:$lastId:$textLength:$styleHash"
  }

  private fun setReaderBackgroundColors() {
    val backgroundColor = readerBackgroundColor()
    setBackgroundColor(backgroundColor)
    viewPager.setBackgroundColor(backgroundColor)
    pageTurnLook.paper = backgroundColor
    pageTurnLook.isDark = android.graphics.Color.luminance(backgroundColor) < 0.4f
    continuousScrollView.setBackgroundColor(backgroundColor)
  }

  private fun updateRenderModeVisibility() {
    val isVertical = isVerticalLayoutMode()
    viewPager.visibility = if (isVertical) View.GONE else View.VISIBLE
    continuousScrollView.visibility = if (isVertical) View.VISIBLE else View.GONE
  }

  private fun readerBackgroundColor(): Int {
    return themePalette.backgroundColor
  }

  private fun dp(value: Float): Int {
    return (value * resources.displayMetrics.density).roundToInt()
  }

  private fun Any?.asMap(): Map<*, *>? = this as? Map<*, *>

  private fun Map<*, *>.stringValue(key: String): String? = this[key] as? String

  private fun Map<*, *>.listValue(key: String): List<Any?> {
    return this[key] as? List<Any?> ?: emptyList()
  }

  private fun Map<*, *>.intValue(key: String): Int? {
    return when (val value = this[key]) {
      is Int -> value
      is Double -> value.toInt()
      is Number -> value.toInt()
      else -> null
    }
  }

  private fun Map<*, *>.booleanValue(key: String): Boolean? {
    return this[key] as? Boolean
  }

  private fun Map<*, *>.doubleValue(key: String): Double? {
    return (this[key] as? Number)?.toDouble()?.takeIf { it.isFinite() }
  }
}
