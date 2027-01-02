package expo.modules.nativeepubreader

import android.graphics.RectF
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView

class EpubPageAdapter(
  private var pages: List<ReaderPage>,
  private val paddingH: Int,
  private val paddingV: Int,
  private var lineHeightMult: Float,
  private var backgroundColor: Int,
  private var themePalette: ReaderThemePalette,
  private var activeSelectionRanges: List<TextRange>,
  private var activeSelectionKind: ActiveSelectionKind?,
  private var savedHighlightRangesByPage: Map<Int, List<TextRange>>,
  private var levelRangesByPage: Map<Int, List<TextRange>>,
  private var showPinyin: Boolean,
  private var showGloss: Boolean,
  private var activeHighlightColor: Int,
  private var textSelectionHighlightColor: Int,
  private var savedHighlightColor: Int,
  private var savedHighlightTextColor: Int,
  private var levelUnderlineEasyColor: Int,
  private var levelUnderlineMidColor: Int,
  private var levelUnderlineHardColor: Int,
  private val onWordSelected: (WordHit) -> Unit,
  private val onTextSelected: (TextSelectionHit) -> Unit,
  private val onSelectionCleared: () -> Unit,
  private val onSelectionDragStateChanged: (Boolean) -> Unit,
  private val onEdgeAction: (ReaderEdgeKind) -> Unit
) : RecyclerView.Adapter<EpubPageAdapter.PageHolder>() {

  // The page sits in a frame that draws its turn (see PageTurn.kt).
  class PageHolder(val view: EpubPageView, val frame: PageTurnFrame) : RecyclerView.ViewHolder(frame)

  override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PageHolder {
    val view = EpubPageView(parent.context).apply {
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    }
    val frame = PageTurnFrame(parent.context)
    frame.addView(view)
    return PageHolder(view, frame)
  }

  override fun onViewRecycled(holder: PageHolder) {
    holder.frame.rest()
  }

  override fun onBindViewHolder(holder: PageHolder, position: Int) {
    bindView(holder.view, position)
  }

  override fun getItemCount(): Int = pages.size

  fun pageAt(position: Int): ReaderPage? = pages.getOrNull(position)

  fun updatePages(newPages: List<ReaderPage>) {
    pages = newPages
    notifyDataSetChanged()
  }

  fun updateRenderConfig(lineHeightMult: Float, backgroundColor: Int) {
    this.lineHeightMult = lineHeightMult
    this.backgroundColor = backgroundColor
    notifyDataSetChanged()
  }

  fun updateThemePalette(nextPalette: ReaderThemePalette) {
    themePalette = nextPalette
  }

  fun updateActiveSelectionRanges(
    selectionRanges: List<TextRange>,
    selectionKind: ActiveSelectionKind?
  ) {
    activeSelectionRanges = selectionRanges
    activeSelectionKind = selectionKind
  }

  fun updateSavedHighlightRanges(rangesByPage: Map<Int, List<TextRange>>) {
    savedHighlightRangesByPage = rangesByPage
  }

  fun setAnnotations(pinyin: Boolean, gloss: Boolean) {
    if (showPinyin == pinyin && showGloss == gloss) {
      return
    }
    showPinyin = pinyin
    showGloss = gloss
    notifyDataSetChanged()
  }

  fun updateLevelUnderlineRanges(rangesByPage: Map<Int, List<TextRange>>) {
    levelRangesByPage = rangesByPage
  }

  fun updateHighlightColors(
    activeColor: Int,
    textSelectionColor: Int,
    savedColor: Int,
    savedTextColor: Int,
    levelEasyColor: Int,
    levelMidColor: Int,
    levelHardColor: Int
  ) {
    activeHighlightColor = activeColor
    textSelectionHighlightColor = textSelectionColor
    savedHighlightColor = savedColor
    savedHighlightTextColor = savedTextColor
    levelUnderlineEasyColor = levelEasyColor
    levelUnderlineMidColor = levelMidColor
    levelUnderlineHardColor = levelHardColor
  }

  fun invalidateVisiblePages(recyclerView: RecyclerView?, fallbackPosition: Int = -1) {
    if (recyclerView == null) {
      return
    }

    for (index in 0 until recyclerView.childCount) {
      val child = recyclerView.getChildAt(index)
      val holder = recyclerView.getChildViewHolder(child) as? PageHolder ?: continue
      val position = holderPosition(holder, fallbackPosition)

      if (position in pages.indices) {
        val page = pages[position]
        holder.view.updateHighlights(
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
  }

  fun rebindVisiblePages(recyclerView: RecyclerView?, fallbackPosition: Int = -1) {
    if (recyclerView == null) {
      return
    }

    for (index in 0 until recyclerView.childCount) {
      val child = recyclerView.getChildAt(index)
      val holder = recyclerView.getChildViewHolder(child) as? PageHolder ?: continue
      val position = holderPosition(holder, fallbackPosition)

      if (position in pages.indices) {
        bindView(holder.view, position)
      }
    }
  }

  // Forwarded to every page view; see EpubPageView.tapProgress.
  var tapProgress: ((TextRange) -> Float)? = null
  // Forwarded to every page view; see EpubPageView.levelReveal.
  var levelReveal: (() -> LevelReveal?)? = null
  // Forwarded to every page view; see EpubPageView.savedFade.
  var savedFade: ((TextRange) -> Pair<Float, Float>?)? = null
  // Forwarded to every page view; see EpubPageView.noteIconTapped.
  var noteIconTapped: ((String, EpubPageView, RectF) -> Unit)? = null
  // Forwarded to every page view; see EpubPageView.selectionTouch.
  var selectionTouch: ((SelectionTouch?) -> Unit)? = null
  // Forwarded to every page view; see EpubPageView.highlightMotion.
  var highlightMotion: ((UserHighlight) -> HighlightMotion?)? = null
  // Forwarded to every page view; see EpubPageView.contextSentence.
  var contextSentence: ContextSentence? = null

  // Forwarded to every page view; see EpubPageView.contextSentenceFade.
  var contextSentenceFade: Float = 1f

  fun updateContextSentenceFade(recyclerView: RecyclerView?, fade: Float) {
    contextSentenceFade = fade
    if (recyclerView == null) return
    for (index in 0 until recyclerView.childCount) {
      val holder = recyclerView.getChildViewHolder(recyclerView.getChildAt(index)) as? PageHolder ?: continue
      holder.view.contextSentenceFade = fade
    }
  }

  // Forwarded to every page view; see EpubPageView.listenSentences.
  var listenSentences: List<ContextSentence> = emptyList()
  // Forwarded to every page view; see EpubPageView.spokenRange.
  var spokenRange: FocusRange? = null

  // Forwarded to every page view; see EpubPageView.resumeMark.
  var resumeMark: ResumeMark? = null

  fun updateResumeMark(recyclerView: RecyclerView?, mark: ResumeMark?) {
    resumeMark = mark
    forEachBoundView(recyclerView) { it.resumeMark = mark }
  }

  // Forwarded to every page view; see EpubPageView.focusPulse.
  var focusPulse: FocusPulse? = null

  fun updateFocusPulse(recyclerView: RecyclerView?, pulse: FocusPulse?) {
    focusPulse = pulse
    forEachBoundView(recyclerView) { it.focusPulse = pulse }
  }

  fun updateListenSentences(recyclerView: RecyclerView?, sentences: List<ContextSentence>) {
    listenSentences = sentences
    forEachBoundView(recyclerView) { it.listenSentences = sentences }
  }

  fun updateSpokenRange(recyclerView: RecyclerView?, range: FocusRange?) {
    spokenRange = range
    forEachBoundView(recyclerView) { it.spokenRange = range }
  }

  private fun forEachBoundView(recyclerView: RecyclerView?, apply: (EpubPageView) -> Unit) {
    if (recyclerView == null) return
    for (index in 0 until recyclerView.childCount) {
      val holder = recyclerView.getChildViewHolder(recyclerView.getChildAt(index)) as? PageHolder ?: continue
      apply(holder.view)
    }
  }

  fun updateContextSentence(recyclerView: RecyclerView?, sentence: ContextSentence?) {
    contextSentence = sentence
    if (recyclerView == null) return
    for (index in 0 until recyclerView.childCount) {
      val holder = recyclerView.getChildViewHolder(recyclerView.getChildAt(index)) as? PageHolder ?: continue
      holder.view.contextSentence = sentence
    }
  }

  private fun bindView(view: EpubPageView, position: Int) {
    val page = pages[position]
    view.tapProgress = tapProgress
    view.levelReveal = levelReveal
    view.savedFade = savedFade
    view.noteIconTapped = noteIconTapped
    view.selectionTouch = selectionTouch
    view.highlightMotion = highlightMotion
    view.contextSentence = contextSentence
    view.contextSentenceFade = contextSentenceFade
    view.listenSentences = listenSentences
    view.spokenRange = spokenRange
    view.resumeMark = resumeMark
    view.focusPulse = focusPulse
    view.bind(
      page = page,
      paddingH = paddingH,
      paddingV = paddingV,
      lineHeightMult = lineHeightMult,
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
      onWordSelected = onWordSelected,
      onTextSelected = onTextSelected,
      onSelectionCleared = onSelectionCleared,
      onSelectionDragStateChanged = onSelectionDragStateChanged,
      onEdgeAction = onEdgeAction,
      showPinyin = showPinyin,
      showGloss = showGloss
    )
  }

  private fun holderPosition(holder: PageHolder, fallbackPosition: Int): Int {
    return when {
      holder.bindingAdapterPosition != RecyclerView.NO_POSITION -> holder.bindingAdapterPosition
      fallbackPosition in pages.indices -> fallbackPosition
      else -> RecyclerView.NO_POSITION
    }
  }
}
