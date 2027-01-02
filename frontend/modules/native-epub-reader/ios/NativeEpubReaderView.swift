import ExpoModulesCore
import UIKit

// The reader view behind NativeEpubReaderView.js, ported from the Android
// module. Three render modes:
// - paged: every page of the chapter window (previous, current, next chapter)
//   side by side in one horizontal pager;
// - continuous (scroll): one chapter at a time as one tall page, with a pull
//   at either end to change chapter;
// - focus: the continuous layout with a sentence "beam"; the rest is dimmed.
// Listening works in all three (pagedFocus lights the sentence on the page).
// Not ported yet: user highlights and note icons (JS doesn't use them).

private final class ReaderPageCell: UICollectionViewCell {
  static let reuseIdentifier = "ReaderPageCell"
  // The sheet draws the page's turn (PageTurn.swift).
  let sheet = PageTurnSheet(frame: .zero)
  var pageView: ReaderPageView { sheet.pageView }
  // Which colours and marks it was last given (the reader's `dressing`).
  var dressing = -1

  override init(frame: CGRect) {
    super.init(frame: frame)
    contentView.addSubview(sheet)
    sheet.fill(contentView.bounds)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    sheet.fill(contentView.bounds)
    sheet.layoutIfNeeded()
  }

  func fit(room: CGFloat) {
    guard sheet.room != room else { return }
    sheet.rest()
    sheet.room = room
    setNeedsLayout()
  }

  override func prepareForReuse() {
    super.prepareForReuse()
    sheet.rest()
    layer.zPosition = 0
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }
}

// Pages are the pager's size; when that changes (the reader view resizes as
// the header comes and goes), the page size must change in the same pass.
private final class ReaderPagerLayout: UICollectionViewFlowLayout {
  override func shouldInvalidateLayout(forBoundsChange newBounds: CGRect) -> Bool {
    newBounds.size != collectionView?.bounds.size || super.shouldInvalidateLayout(forBoundsChange: newBounds)
  }
}

enum ReaderRenderMode {
  case paged, continuous, focus

  static func from(_ raw: String) -> ReaderRenderMode {
    switch raw.lowercased() {
    case "continuous", "vertical", "scroll", "scrolling": return .continuous
    case "focus", "beam": return .focus
    default: return .paged
    }
  }
}

// A sentence of the chapter on screen, for listening in paged mode.
private struct PagedSentence {
  let blockId: String
  // In the block's text.
  let range: NSRange
  // Global index of the page it starts on.
  let page: Int
  let layout: ReaderBlockLayout
}

// A sentence of the bound chapter, for the focus beam.
private struct FocusSentence {
  let blockId: String
  let itemIndex: Int
  // In the block's text.
  let range: NSRange
  // In content coordinates.
  let topY: CGFloat
  let bottomY: CGFloat
  // The sentence carries on into the next paragraph (see joinContinuedSentences):
  // the beam lights the two together and steps over them as one.
  var joinsNext = false
}

// A paragraph that ends on one of these ends mid-sentence ("he said,—" before
// the quote's own paragraph, "their names were—" before the names), as do
// the closing quotes and brackets after it.
private let focusContinuationMarks: Set<Character> = [",", ";", ":", "—", "–", "，", "、", "；", "："]
private let focusTrailingClosers: Set<Character> = ["\"", "'", "”", "’", ")", "]", "）", "」", "』", "》", "〉", "】"]
// At most this many sentences are joined into one beam step, so a poem whose
// lines are each a paragraph ending on a comma isn't lit whole.
let focusMaxJoinedSentences = 3

func endsMidSentence(_ text: String) -> Bool {
  guard let last = text.last(where: { !$0.isWhitespace && !focusTrailingClosers.contains($0) }) else { return false }
  return focusContinuationMarks.contains(last)
}

private let layoutQueue = DispatchQueue(label: "app.noeul.reader.layout", qos: .userInitiated)
private let edgeSwipeSlop: CGFloat = 12
private let readingDirectionTravel: CGFloat = 6
private let savedShownHoldMs = 600
private let focusAnchorRatio: CGFloat = 0.28
private let focusTopMargin: CGFloat = 44
private let focusBottomMargin: CGFloat = 12
// Under a tapped word kept above the panel: room for the gloss under it.
private let wordRevealMargin: CGFloat = 26
// The translation pane's height with two lines in it.
private let liftedSentenceTop: CGFloat = 84

// Drives the lift over a panel frame by frame (a display link keeps its
// target alive, so it is not the reader itself); stops when `step` says so.
private final class LiftTicker: NSObject {
  private let step: () -> Bool
  init(_ step: @escaping () -> Bool) { self.step = step }
  @objc func tick(_ link: CADisplayLink) { if !step() { link.invalidate() } }
}

// Gestures on the reader: remembers where a touch went down (a pan begins
// only after the finger has moved), and lets the handle pan start only on a
// selection handle.
private final class GestureGate: NSObject, UIGestureRecognizerDelegate {
  var shouldBegin: (UIGestureRecognizer, CGPoint) -> Bool = { _, _ in true }
  var onTouchDown: () -> Void = {}
  private(set) var touchDown = CGPoint.zero

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    touchDown = touch.location(in: gestureRecognizer.view)
    onTouchDown()
    return true
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    shouldBegin(gestureRecognizer, touchDown)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    false
  }
}

final class NativeEpubReaderView: ExpoView, UICollectionViewDataSource, UICollectionViewDelegateFlowLayout, ReaderScrollHostDelegate {
  let onPageChange = EventDispatcher()
  let onChapterEnd = EventDispatcher()
  let onChapterStart = EventDispatcher()
  let onChapterCommit = EventDispatcher()
  let onWordSelected = EventDispatcher()
  let onTextSelected = EventDispatcher()
  let onSelectionCleared = EventDispatcher()
  let onFocusSentenceChange = EventDispatcher()
  let onExposure = EventDispatcher()
  let onSavedTermsShown = EventDispatcher()
  let onReadingDirection = EventDispatcher()
  let onHighlightNotePress = EventDispatcher()
  let onSelectionDrag = EventDispatcher()

  // MARK: Props, as last set from JS

  var bookManifest: [String: Any] = [:] {
    didSet {
      parsedChaptersCache = nil
      committedSpineIndex = intValue(bookManifest["currentSpineIndex"]) ?? committedSpineIndex
    }
  }
  var chapterBlocks: [[String: Any]] = [] {
    didSet { parsedChaptersCache = nil }
  }
  var chapterWindow: [[String: Any]] = [] {
    didSet { parsedChaptersCache = nil }
  }
  var restorePosition: [String: Any] = [:]
  var fontSize: Double = 18
  var lineHeight: Double = 1.5
  var pickedFont: PickedFont?
  // The palette follows these as soon as they are set, not at the end of the
  // props update: a layout started in between (a chrome inset arriving with
  // the first props) would otherwise draw the dark theme's pages in light-theme
  // ink and cache them under the dark theme's key, so a book opened in dark
  // mode showed near-black text until the theme was switched away and back.
  var theme = "light" {
    didSet { if theme != oldValue { applyPalette() } }
  }
  var themeTokens: [String: Any] = [:] {
    didSet { applyPalette() }
  }
  var renderMode = "paged"
  var chapterTransitionDirection = "none"
  var keepScreenOn = false {
    didSet { UIApplication.shared.isIdleTimerDisabled = keepScreenOn && window != nil }
  }
  var clearSelectionToken: Double = 0 {
    didSet {
      if clearSelectionToken != oldValue {
        setSelection(nil)
        fadeContextSentence()
      }
    }
  }
  var highlightTerms: [Any] = [] {
    didSet { highlightsDirty = true }
  }
  var highlightStrengths: [String: Any] = [:] {
    didSet {
      highlightsDirty = true
      recordStrengthDrops(from: oldValue)
    }
  }
  var levelTerms: [Any] = [] {
    didSet { highlightsDirty = true }
  }
  var exposureTerms: [Any] = [] {
    didSet { highlightsDirty = true }
  }
  var showPinyin = false
  var showGloss = false
  var showContextSentence = false {
    didSet {
      if !showContextSentence && marks.contextSentence != nil {
        marks.contextSentence = nil
        pushMarks()
      }
    }
  }
  var reduceMotion = false {
    didSet {
      applyPageTurn()
      if reduceMotion && marks.reveal != nil {
        marks.reveal = nil
        pushMarks()
      }
    }
  }
  var fullscreen = false {
    didSet {
      if !fullscreen { progressThumb.hide() }
      if fullscreen != oldValue { refreshFocusWindow() }
    }
  }
  var pagedFocus = false {
    didSet {
      if pagedFocus != oldValue { pagedFocusChanged() }
    }
  }

  // How a page leaves when it is turned. With reduced motion pages only slide.
  var pageTurn = "slide" {
    didSet { if pageTurn != oldValue { applyPageTurn() } }
  }
  // Focus mode's "Alone" (paged mode with pagedFocus): each page holds one
  // sentence, turned with an up or down swipe.
  var sentencePages = false
  // What the pages on screen were laid out as (see propsDidUpdate).
  private var bySentence = false
  // Lone sentences and clipboard pages turn up and down, others sideways.
  private var upright = false
  private var wantsUpright: Bool { sentencePages || PageTurnStyle.from(pageTurn).goesUp }
  private var liftLink: CADisplayLink?
  private var liftRun: (from: CGFloat, to: CGFloat, start: CFTimeInterval)?
  private var turnLook = PageTurnLook()

  // MARK: Song mode
  // A song playing with timed lyrics: the line being sung is lit (the others
  // dimmed by the scroll host's dim layer) and kept a third of the way down.
  // After a scroll by hand the view waits a few seconds before following
  // again, unless `follow` changes (the back / next buttons).
  private var songLineEnabled = false
  private var songLineBlockIds: [String] = []
  private var songLineFollow = 0
  private var songLastUserScroll: CFTimeInterval = 0
  private let songResumeFollow: CFTimeInterval = 4

  func setSongLine(_ line: [String: Any]) {
    let enabled = !line.isEmpty
    let ids = ((line["blockIds"] as? [Any]) ?? []).compactMap { $0 as? String }
    let follow = (line["follow"] as? NSNumber)?.intValue ?? 0
    let forced = follow != songLineFollow
    let changed = ids != songLineBlockIds || enabled != songLineEnabled
    songLineFollow = follow
    songLineBlockIds = ids
    songLineEnabled = enabled
    if changed || forced { applySongLine(scroll: true, forced: forced) }
  }

  private func applySongLine(scroll: Bool, forced: Bool = false) {
    guard mode == .continuous else { return }
    guard songLineEnabled, let page = pages[safe: currentPage] else {
      if mode != .focus { host.clearBeam() }
      return
    }
    let ranges: [ReaderSourceRange] = page.items.compactMap { item in
      guard item.layout.imageFrame == nil, songLineBlockIds.contains(item.layout.block.id) else { return nil }
      return ReaderSourceRange(blockId: item.layout.block.id, range: NSRange(location: 0, length: item.layout.text.length))
    }
    let rects = host.probe.beamRects(ranges)
    host.setSongBeam(lit: rects)
    guard scroll, !rects.isEmpty else { return }
    if forced { songLastUserScroll = 0 }
    guard forced || CACurrentMediaTime() - songLastUserScroll >= songResumeFollow else { return }
    let top = rects.map(\.minY).min() ?? 0
    let bottom = rects.map(\.maxY).max() ?? top
    let target = ((top + bottom) / 2 - host.viewportHeight / 3).rounded()
    host.animateOffset(to: target, duration: 0.38)
  }
  var tappedTerms: [Any] = [] {
    didSet {
      var next: [String: Double] = [:]
      for entry in tappedTerms {
        let map = entry as? [String: Any]
        guard let text = ((map?["text"] ?? entry) as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty else { continue }
        next[text] = max(next[text] ?? 0, doubleValue(map?["at"]) ?? 0)
      }
      marks.tappedAt = next
      pushMarks()
    }
  }
  var chromeInsets: [String: Any] = [:] {
    didSet { chromeInsetsChanged() }
  }
  var interfaceStrings: [String: Any] = [:] {
    didSet {
      let language = (interfaceStrings["language"] as? String) ?? ""
      if ReaderStrings.set(language: language, strings: interfaceStrings) { host.setNeedsDisplay() }
    }
  }
  var focusSentenceCount = 1 {
    didSet { focusSpanCountChanged(from: oldValue) }
  }
  var focusSwipeEnabled = false
  var focusNavToken = "none:0" {
    didSet { focusNavTokenChanged(from: oldValue) }
  }
  var focusPanelHeight: Double = 0 {
    didSet { focusPanelChanged(from: oldValue) }
  }
  var focusTapsInSpanOnly = false

  // MARK: State

  private let collectionView: UICollectionView
  private let host = ReaderScrollHost(frame: .zero)
  private let progressThumb = ChapterProgressThumb()
  // Whether the pages had any word help yet: its first arrival sweeps in.
  private var hadLevelMarks = false
  // The annotation settings the pages on screen were laid out with.
  private var laidOutAnnotations = (pinyin: false, gloss: false)
  // A chrome inset change that came in mid-gesture (a pull shows the header);
  // applied when the finger lifts so the pull isn't cut short.
  private var pendingChromeTopDelta: CGFloat?
  private var mode = ReaderRenderMode.paged
  private var palette = ReaderPalette.make(theme: "light", tokens: [:])
  // Paged: every page of the window. Vertical: one page per window chapter.
  private var pages: [ReaderPage] = []
  // Paged: the page showing. Vertical: the window chapter bound.
  private var currentPage = 0
  private var committedSpineIndex: Int?
  private var selection: ReaderSelection?
  private var marks = ReaderMarkOptions()
  private var highlightsDirty = true
  private var highlightGeneration = 0
  private var chromeTop: CGFloat = 0
  private var chromeBottom: CGFloat = 0

  private var contentSignature = ""
  private var settingsSignature = ""
  // Counts changes to the pages' colours, marks and selection. The pager keeps
  // pages ready off screen, where a change doesn't reach them; one that comes
  // in behind the count is dressed again.
  private var dressing = 0
  private var paletteSignature = ""
  // Dark or not as last laid out (`theme` applies the palette as it's set, so
  // `palette` can't say what it was).
  private var laidOutDark = false
  private var currentChapterSignature = ""
  private var appliedRestoreSignature = ""
  private var layoutGeneration = 0
  private var laidOutSize = CGSize.zero
  // The window's chapters as last parsed from the props. Parsing them again on
  // every props update (each page turn sends one) stalled long chapters.
  private var parsedChaptersCache: [ReaderChapter]?
  // Laid-out chapters kept across window changes (used on the layout queue).
  private let chapterLayoutCache = ReaderChapterLayoutCache()
  // New pages that arrived while a page turn was under way: put in once the
  // pager rests, so the turn isn't cut off.
  private var pendingInstall: (generation: Int, run: () -> Void)?

  // Paged swipes.
  private var dragStartPage = 0
  private var pendingEdge: EventDispatcher?
  private var lastPagerOffset: CGFloat = 0

  // Reading direction: travel in one direction this gesture, and the last one reported.
  private var directionTravel: CGFloat = 0
  private var reportedDirection = 0

  // Exposure: the unit (page, focus span) being read, and scroll mode's
  // per-block ledger.
  private var exposureUnit: (key: String, start: CFTimeInterval, collect: () -> (terms: [String], saved: [String], chars: Int))?
  private var savedShownWork: DispatchWorkItem?
  private var blockFirstSeen: [String: CFTimeInterval] = [:]
  private var blocksEmitted = Set<String>()
  private var scrollSettleWork: DispatchWorkItem?

  // Focus beam.
  private var focusSentences: [FocusSentence] = []
  private var focusIndex = 0
  private var lastFocusMoveAt: CFTimeInterval = 0
  // Where the beam's last anchor scroll is headed (the offset lags while it animates).
  private var focusScrollTarget: CGFloat = 0
  // The tapped word's top and bottom in content coordinates, while its lookup
  // may be open: kept on screen and clear of the panel (nil otherwise).
  private var focusWord: (top: CGFloat, bottom: CGFloat)?
  // Scroll and paged modes: the lookup panel's height, the tapped word's top
  // and bottom in its page's coordinates, and how far the page is slid up to
  // keep the word above the panel (see revealTappedWord).
  private var lookupPanelHeight: CGFloat = 0
  private var revealWord: (top: CGFloat, bottom: CGFloat)?
  private var wordRevealLift: CGFloat = 0
  private var pageSlideAnimator: UIViewPropertyAnimator?
  private var focusNavTokenSeen = false
  private var pendingFocusLandAtEndSpine: Int?
  // The sentence span the beam lights.
  private var litSpan: [ReaderSourceRange] = []

  // Listening in paged mode.
  private var pagedSentences: [PagedSentence] = []
  private var pagedSpine: Int?
  private var pagedIndex = 0
  private var userTurnedPage = false
  // Paged mode: the character the reader was at when a relayout (font size,
  // line height, rotation) last moved it into the middle of a page. Held
  // while that page shows, so a second relayout starts from the same
  // character instead of the top of the new page, and positions saved
  // meanwhile still name it.
  private var stickyAnchor: (anchor: ReadingAnchor, page: ReaderPage)?

  // Long-press selection: the word it started on, the last end reached (for
  // haptics), and handle drags.
  private var selectionAnchor: (start: ReaderTextPosition, end: ReaderTextPosition)?
  private var selectionDragStarted = false
  private var longPressStart = CGPoint.zero
  private var lastSelectionEdge: (Int, Int)?
  private var draggedHandle: ReaderSelectionHandle?
  private var handleFixedEnd: ReaderTextPosition?
  private var handleGrabOffset = CGPoint.zero
  private var handleDragOriginal: ReaderSelection?
  private let selectionHaptic = UISelectionFeedbackGenerator()
  private let holdHaptic = UIImpactFeedbackGenerator(style: .medium)
  // Apple's own text magnifier (iOS 17 and later), a UITextLoupeSession.
  private var loupe: AnyObject?
  private var userHighlightsArrived = false
  private let handlePan = UIPanGestureRecognizer()
  private let gate = GestureGate()
  private var touchStartedWhileFlinging = false

  required init(appContext: AppContext? = nil) {
    let layout = ReaderPagerLayout()
    layout.scrollDirection = .horizontal
    layout.minimumLineSpacing = 0
    layout.minimumInteritemSpacing = 0
    collectionView = UICollectionView(frame: .zero, collectionViewLayout: layout)
    super.init(appContext: appContext)

    collectionView.isPagingEnabled = true
    collectionView.showsHorizontalScrollIndicator = false
    collectionView.contentInsetAdjustmentBehavior = .never
    collectionView.alwaysBounceHorizontal = true
    collectionView.dataSource = self
    collectionView.delegate = self
    collectionView.register(ReaderPageCell.self, forCellWithReuseIdentifier: ReaderPageCell.reuseIdentifier)
    clipReader()
    addSubview(collectionView)
    host.delegate = self
    host.isHidden = true
    addSubview(host)
    progressThumb.isUserInteractionEnabled = false
    addSubview(progressThumb)

    gate.onTouchDown = { [weak self] in
      guard let self else { return }
      self.touchStartedWhileFlinging = self.mode == .continuous && self.host.isDecelerating
    }
    gate.shouldBegin = { [weak self] recognizer, down in
      guard let self else { return false }
      if recognizer === self.handlePan {
        guard let surface = self.surface else { return false }
        return surface.view.handleHit(at: self.convert(down, to: surface.space)) != nil
      }
      return !self.touchStartedWhileFlinging
    }
    let tap = UITapGestureRecognizer(target: self, action: #selector(handleTap(_:)))
    tap.delegate = gate
    addGestureRecognizer(tap)
    let longPress = UILongPressGestureRecognizer(target: self, action: #selector(handleLongPress(_:)))
    longPress.minimumPressDuration = 0.4
    longPress.delegate = gate
    addGestureRecognizer(longPress)
    // Dragging a selection handle wins over turning the page or scrolling.
    handlePan.addTarget(self, action: #selector(handleHandlePan(_:)))
    handlePan.delegate = gate
    addGestureRecognizer(handlePan)
    collectionView.panGestureRecognizer.require(toFail: handlePan)
    host.scrollView.panGestureRecognizer.require(toFail: handlePan)
    applyPalette()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if collectionView.bounds.size != bounds.size {
      // A frame can't be set under a transform (slidePages).
      let slide = collectionView.transform
      collectionView.transform = .identity
      collectionView.frame = bounds
      collectionView.transform = slide
    }
    fitSheets()
    host.frame = bounds
    pageCover?.keepInPlace()
    progressThumb.frame = bounds
    if bounds.size != laidOutSize && bounds.width > 0 && bounds.height > 0 {
      collectionView.collectionViewLayout.invalidateLayout()
      repaginate(resetToFirstPage: false)
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    UIApplication.shared.isIdleTimerDisabled = keepScreenOn && window != nil
    if window == nil { closeExposure() }
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if event?.type == .touches {
      // A new gesture: reading direction starts over.
      directionTravel = 0
      reportedDirection = 0
    }
    return super.hitTest(point, with: event)
  }

  // MARK: - Props

  private var pageCover: ViewCover?
  private var pageCoverFade: TimeInterval = 0.24

  private func coverPage(fade: TimeInterval = 0.24) {
    pageCoverFade = fade
    guard !reduceMotion, !pages.isEmpty, window != nil, pageCover == nil else { return }
    pageCover = ViewCover(over: self)
  }

  private func uncoverPage() {
    pageCover?.fadeOut(duration: pageCoverFade)
    pageCover = nil
  }

  // MARK: - Leaving focus mode

  // The sentence it was on, and how far down the screen it was: the page that
  // takes over shows that sentence, and it pulses there. It decides where the
  // page lands for a moment only (the layouts that follow: the reader's size
  // changes with the mode).
  private struct FocusLeft {
    let spineIndex: Int
    let ranges: [ReaderSourceRange]
    let screenTop: CGFloat?
    let at: Double
  }

  private var focusLeft: FocusLeft?
  private var focusEntering = false

  private var landingFocus: FocusLeft? { focusLeft.flatMap { nowMs() - $0.at < 1500 ? $0 : nil } }

  // Before the mode changes. Lone sentences are pages of their own, so the
  // page showing is the sentence.
  private func noteFocusLeft() {
    guard let page = pages[safe: currentPage] else { return }
    if mode == .focus {
      let lit = spanRanges(focusIndex)
      guard !lit.isEmpty else { return }
      focusLeft = FocusLeft(
        spineIndex: page.spineIndex, ranges: lit, screenTop: focusSpanExtent().map { $0.top - currentFocusScroll }, at: nowMs()
      )
    } else if mode == .paged, bySentence {
      let lit = page.items.filter { $0.layout.imageFrame == nil && !$0.lineRange.isEmpty }
        .map { ReaderSourceRange(blockId: $0.layout.block.id, range: sliceRange($0)) }
      if !lit.isEmpty { focusLeft = FocusLeft(spineIndex: page.spineIndex, ranges: lit, screenTop: nil, at: nowMs()) }
    }
  }

  // Once the new page is in, and has come through the old one.
  private func pulseLeftFocus() {
    if mode == .focus || (mode == .paged && bySentence) {
      focusLeft = nil
      marks.focusPulse = nil
    } else if let left = landingFocus, !pagedFocusActive {
      marks.focusPulse = (left.spineIndex, left.ranges, left.at + 300)
    } else {
      return
    }
    pushMarks()
  }

  // Called once per JS render after all changed props are set.
  func propsDidUpdate() {
    let nextMode = ReaderRenderMode.from(renderMode)
    let pagerChanged = sentencePages != bySentence || wantsUpright != upright
    if nextMode != mode || sentencePages != bySentence {
      noteFocusLeft()
      if nextMode == .focus || mode == .focus || sentencePages != bySentence { coverPage(fade: 0.38) }
      focusEntering = nextMode == .focus && mode != .focus && !reduceMotion
    }
    if pagerChanged { turnPager() }
    if nextMode != mode || (pagerChanged && nextMode == .paged) {
      switchMode(to: nextMode)
      return
    }
    let chapters = parsedChapters()
    let nextContent = chapters.map(\.signature).joined(separator: "|")
    let tokensSignature = themeTokens.keys.sorted().map { "\($0)=\(themeTokens[$0] ?? "")" }.joined(separator: ",")
    let nextPalette = "\(theme)|\(tokensSignature)"
    let nextSettings = "\(clampedFontSize)|\(clampedLineHeight)|\(showPinyin)|\(showGloss)|\(pickedFont?.key ?? "")"
    let current = currentChapter(in: chapters)?.signature ?? ""

    // A theme change repaints the pages as they are: text takes its color
    // when drawn. Only a chapter with colors of its own, turning dark or
    // light, is laid out again.
    if nextPalette != paletteSignature {
      paletteSignature = nextPalette
      applyPalette()
      repaintVisiblePages()
      if laidOutDark != palette.isDark {
        laidOutDark = palette.isDark
        if chapters.contains(where: \.hasTextColors) { contentSignature = "" }
      }
    }
    if nextSettings != settingsSignature {
      settingsSignature = nextSettings
      // Pinyin or translations coming or going moves every line: the page as
      // it was fades off the new one instead of flipping to it.
      if marks.showPinyin != showPinyin || marks.showGloss != showGloss { coverPage() }
      marks.showPinyin = showPinyin
      marks.showGloss = showGloss
      contentSignature = ""
    }
    if nextContent != contentSignature {
      contentSignature = nextContent
      let reset = current != currentChapterSignature
      currentChapterSignature = current
      repaginate(resetToFirstPage: reset)
      return
    }
    if highlightsDirty { refreshHighlights() }
    applyRestorePositionIfChanged()
  }

  private var clampedFontSize: CGFloat { CGFloat(min(max(fontSize, 12), 30)) }
  private var clampedLineHeight: CGFloat { CGFloat(min(max(lineHeight, 1), 2.6)) }
  private var manifestSpineIndex: Int? { intValue(bookManifest["currentSpineIndex"]) }
  private var isVertical: Bool { mode != .paged }
  private var focusSpanCount: Int { min(max(focusSentenceCount, 1), 5) }
  private var transitionPrefix: String { String(chapterTransitionDirection.split(separator: ":").first ?? "none") }

  private func applyPalette() {
    palette = ReaderPalette.make(theme: theme, tokens: themeTokens)
    backgroundColor = palette.background
    collectionView.backgroundColor = palette.background
    host.palette = palette
    progressThumb.color = palette.bodyText
    turnLook.paper = palette.background
    turnLook.isDark = palette.isDark
  }

  // The pages on screen in the new palette (the scroll host's own follow
  // host.palette; cells coming on screen get it in cellForItemAt).
  private func repaintVisiblePages() {
    dressing += 1
    for case let cell as ReaderPageCell in collectionView.visibleCells {
      cell.pageView.palette = palette
    }
  }

  private func parsedChapters() -> [ReaderChapter] {
    if let cached = parsedChaptersCache { return cached }
    let parsed = parseChapters()
    parsedChaptersCache = parsed
    return parsed
  }

  private func parseChapters() -> [ReaderChapter] {
    let window = chapterWindow.compactMap(ReaderChapter.parse).sorted { $0.spineIndex < $1.spineIndex }
    if !window.isEmpty { return window }
    // Single-chapter path (no window).
    var legacy: [String: Any] = [
      "role": "current",
      "spineIndex": manifestSpineIndex ?? 0,
      "href": (bookManifest["currentSpineHref"] as? String) ?? "",
      "path": (bookManifest["currentSpinePath"] as? String) ?? "",
      "blocks": chapterBlocks,
    ]
    legacy["title"] = bookManifest["currentChapterTitle"] ?? bookManifest["currentSpineTitle"]
    return ReaderChapter.parse(legacy).map { [$0] } ?? []
  }

  private func currentChapter(in chapters: [ReaderChapter]) -> ReaderChapter? {
    chapters.first { $0.role == "current" } ?? chapters.first { $0.spineIndex == manifestSpineIndex }
  }

  private func switchMode(to next: ReaderRenderMode) {
    mode = next
    clipReader()
    collectionView.isHidden = isVertical
    host.isHidden = !isVertical
    host.focusSwipeMode = next == .focus
    host.stopScrollAnimation()
    host.setLift(0, animated: false)
    revealWord = nil
    wordRevealLift = 0
    slidePages(to: 0, animated: false)
    host.clearBeam()
    host.setSpokenRects([])
    litSpan = []
    setSelection(nil)
    marks.spokenRange = nil
    pushMarks()
    focusSentences = []
    contentSignature = parsedChapters().map(\.signature).joined(separator: "|")
    repaginate(resetToFirstPage: true)
  }

  private func applyPageTurn() {
    let style = PageTurnStyle.from(pageTurn)
    // (Until the pager is turned to suit the style, pages only slide.)
    turnLook.style = bySentence ? .fade : (reduceMotion || style.goesUp != upright ? .slide : style)
    turnLook.vertical = upright
    // A turning sheet is drawn up to the top of the screen, past the pager.
    collectionView.clipsToBounds = !turnLook.turnsSheets
    clipReader()
    fitSheets()
    placeSheets()
  }

  // A page slid up (slidePages) ends at the reader's top edge, not over the
  // status bar. Turning sheets are the exception: they go past that edge.
  private func clipReader() {
    clipsToBounds = mode != .paged || !turnLook.turnsSheets
  }

  // How far down the screen the pages start.
  private var sheetRoom: CGFloat { turnLook.turnsSheets && window != nil ? max(0, convert(CGPoint.zero, to: nil).y) : 0 }

  private func fitSheets() {
    for case let cell as ReaderPageCell in collectionView.visibleCells { cell.fit(room: sheetRoom) }
  }

  private func turnPager() {
    bySentence = sentencePages
    upright = wantsUpright
    (collectionView.collectionViewLayout as? UICollectionViewFlowLayout)?.scrollDirection = upright ? .vertical : .horizontal
    collectionView.alwaysBounceHorizontal = !upright
    collectionView.alwaysBounceVertical = upright
    collectionView.showsVerticalScrollIndicator = false
    setPageLift(0, animated: false)
    marks.listenSentence = nil
    applyPageTurn()
    // The page showing stays put until the new pages are laid out.
    guard mode == .paged, !pages.isEmpty else { return }
    collectionView.layoutIfNeeded()
    scrollToCurrentPage()
  }

  // The pager's place along the way its pages turn.
  private var pagerOffset: CGFloat { upright ? collectionView.contentOffset.y : collectionView.contentOffset.x }
  private var pagerLength: CGFloat { upright ? collectionView.bounds.height : collectionView.bounds.width }

  private func pagerPoint(_ page: Int) -> CGPoint {
    let along = CGFloat(page) * pagerLength
    return upright ? CGPoint(x: 0, y: along) : CGPoint(x: along, y: 0)
  }

  // Sets the (at most two) pages in view for where the pager is.
  private func placeSheets() {
    guard pagerLength > 0 else { return }
    let at = pagerOffset / pagerLength
    for case let cell as ReaderPageCell in collectionView.visibleCells {
      guard let index = collectionView.indexPath(for: cell)?.item else { continue }
      place(cell, position: CGFloat(index) - at)
    }
  }

  private func place(_ cell: ReaderPageCell, position: CGFloat) {
    // The page that moves lies over the next one.
    cell.layer.zPosition = position < 0 && turnLook.style != .slide ? 1 : 0
    cell.sheet.turn(turnLook, position: position)
  }

  // The fold starts from the corner nearer the finger; the lower one unless
  // the page is taken near its top.
  private func holdPage(at point: CGPoint) {
    guard bounds.height > 0, bounds.width > 0 else { return }
    let fromMiddle = point.y / (bounds.height / 2) - 1
    turnLook.fromBottom = fromMiddle > -0.35
    turnLook.hold = min(max(abs(fromMiddle), 0.3), 1)
    turnLook.side = min(max(point.x / (bounds.width / 2) - 1, -1), 1)
  }

  // Moves the pages up for the open panel: a lone sentence just far enough to
  // end above it, a clipboard page for the sentence looked up on it.
  private func liftPages() {
    guard focusPanelHeight > 0, upright, let page = pages[safe: currentPage] else {
      setPageLift(0, animated: true)
      return
    }
    setPageLift(bySentence ? sentencePageLift(page) : lookupLift(page), animated: true)
  }

  private var panelWindowBottom: CGFloat { bounds.height - CGFloat(focusPanelHeight) - focusBottomMargin }

  // Never past the top of the page.
  private func sentencePageLift(_ page: ReaderPage) -> CGFloat {
    guard let first = page.items.first, let last = page.items.last else { return 0 }
    let origin = ReaderPageView.insets.top
    return min(max(origin + last.y + last.height - panelWindowBottom, 0), max(0, origin + first.y - focusBottomMargin))
  }

  // As far as the whole sentence needs to end above the panel, while its first
  // line stays clear of the translation at the top; the word itself always
  // clears the panel.
  private func lookupLift(_ page: ReaderPage) -> CGFloat {
    guard let selection, case let ranges = orderedRanges(selection), let first = ranges.first, let last = ranges.last else { return turnLook.lift }
    let onPage = { (blockId: String, range: NSRange) in
      self.textExtent(on: page, textTop: ReaderPageView.insets.top, blockId: blockId, range: range)
    }
    guard let start = onPage(first.blockId, NSRange(location: first.range.location, length: 1)) else { return 0 }
    let end = onPage(last.blockId, NSRange(location: max(last.range.location, NSMaxRange(last.range) - 1), length: 1)) ?? start
    var sentence = (top: start.top, bottom: end.bottom)
    if selection.kind == .word, let context = marks.contextSentence?.1, context.blockId == first.blockId,
       let whole = onPage(context.blockId, context.range) {
      sentence = whole
    }
    let lift = min(max(sentence.bottom - panelWindowBottom, 0), max(0, sentence.top - liftedSentenceTop))
    return max(lift, start.bottom - panelWindowBottom)
  }

  private func setPageLift(_ lift: CGFloat, animated: Bool) {
    guard animated, mode == .paged, !pages.isEmpty else {
      liftRun = nil
      liftLink?.invalidate()
      liftLink = nil
      turnLook.lift = lift
      placeSheets()
      return
    }
    guard lift != (liftRun?.to ?? turnLook.lift) else { return }
    liftRun = (turnLook.lift, lift, CACurrentMediaTime())
    guard liftLink == nil else { return }
    let link = CADisplayLink(target: LiftTicker { [weak self] in self?.stepPageLift() ?? false }, selector: #selector(LiftTicker.tick))
    link.add(to: .main, forMode: .common)
    liftLink = link
  }

  // False once there is nothing left to move.
  private func stepPageLift() -> Bool {
    guard let run = liftRun else { return false }
    let u = min(1, CGFloat((CACurrentMediaTime() - run.start) / 0.45))
    turnLook.lift = run.from + (run.to - run.from) * (1 - pow(1 - u, 3))
    placeSheets()
    if u >= 1 {
      liftRun = nil
      liftLink = nil
      return false
    }
    return true
  }

  private func chromeInsetsChanged() {
    let top = CGFloat(doubleValue(chromeInsets["top"]) ?? 0)
    let bottom = CGFloat(doubleValue(chromeInsets["bottom"]) ?? 0)
    let oldTop = chromeTop
    let bottomChanged = bottom != chromeBottom
    chromeTop = top
    chromeBottom = bottom
    host.chromeTop = mode == .continuous ? top : 0
    host.setIndicatorInsets(top: top, bottom: bottom)
    refreshFocusWindow()
    switch mode {
    case .paged:
      if bottomChanged { repaginate(resetToFirstPage: pages.isEmpty) }
    case .continuous:
      // Keep the same line in place as the text moves down or up. Not while
      // a finger is on the page: a rebind then would end a chapter pull.
      guard top != oldTop || bottomChanged, pages.indices.contains(currentPage) else { break }
      if host.isInteracting {
        pendingChromeTopDelta = (pendingChromeTopDelta ?? 0) + (top - oldTop)
      } else {
        bindVertical(currentPage, target: host.offset + (top - oldTop), resetScroll: false)
      }
    case .focus:
      break
    }
  }

  // MARK: - Pagination

  private func repaginate(resetToFirstPage: Bool) {
    guard bounds.width > 0, bounds.height > 0 else { return }
    let size = bounds.size
    let insets = ReaderPageView.insets
    let vertical = isVertical
    let config = ReaderLayoutConfig(
      contentWidth: size.width - insets.left - insets.right,
      contentHeight: vertical ? .greatestFiniteMagnitude : size.height - insets.top - (insets.bottom + chromeBottom),
      fontSize: clampedFontSize,
      lineHeight: clampedLineHeight,
      palette: palette,
      showPinyin: showPinyin,
      showGloss: showGloss,
      pickedFont: pickedFont
    )
    let chapters = parsedChapters()
    let previous = pages[safe: currentPage]
    // No theme here: text takes its color when drawn (see attributedText), and
    // the cache keys a chapter with colors of its own by dark or light.
    let sentences = bySentence && !vertical
    let layoutKey = "\(vertical)|\(sentences)|\(config.contentWidth)|\(config.contentHeight)|\(config.fontSize)|\(config.lineHeight)"
      + "|\(showPinyin)|\(showGloss)|\(pickedFont?.key ?? "")"
    // Marked words that change with this layout (glosses turned on, word
    // help arriving) can play the reveal, compared with what was on screen.
    let termsChanged = highlightsDirty
    let marksBefore = RevealWave.marks(for: previous, showPinyin: laidOutAnnotations.pinyin, showGloss: laidOutAnnotations.gloss)
    let annotations = (pinyin: showPinyin, gloss: showGloss)
    let terms = currentHighlightTerms()
    if resetToFirstPage && mode == .focus && transitionPrefix == "previous" {
      // Going back a chapter in focus mode lands on its last sentence.
      pendingFocusLandAtEndSpine = currentChapter(in: chapters)?.spineIndex ?? manifestSpineIndex
    }
    layoutGeneration += 1
    highlightGeneration += 1
    let generation = layoutGeneration
    let layoutCache = chapterLayoutCache

    layoutQueue.async { [weak self] in
      let laidOut = chapters.flatMap { layoutCache.pages(for: $0, layoutKey: layoutKey, config: config, bySentence: sentences) }
      // A page kept from the last layout may be on screen: its marked words
      // are swapped in on the main thread, below.
      let highlights = laidOut.map { buildHighlights(for: $0, terms: terms) }
      DispatchQueue.main.async {
        guard let self, generation == self.layoutGeneration else { return }
        let install = { [weak self] in
          guard let self else { return }
          for (page, built) in zip(laidOut, highlights) {
            page.highlights = built
          }
          self.laidOutSize = size
          let annotationsChanged = annotations != self.laidOutAnnotations
          self.laidOutAnnotations = annotations
          if self.isVertical {
            self.installVertical(laidOut, resetToFirstPage: resetToFirstPage, previousSpine: previous?.spineIndex)
          } else {
            self.install(laidOut, resetToFirstPage: resetToFirstPage)
          }
          if (termsChanged || annotationsChanged) && self.hadLevelMarks {
            let after = RevealWave.marks(for: self.pages[safe: self.currentPage], showPinyin: self.showPinyin, showGloss: self.showGloss)
            self.startReveal(RevealWave.kind(before: marksBefore, after: after))
            self.pushMarks()
          }
          self.uncoverPage()
        }
        // Swapping the pages under a page turn stops it part-way: wait for
        // the pager to rest (pagerDidSettle).
        if !self.isVertical, !self.pages.isEmpty,
           self.collectionView.isDragging || self.collectionView.isDecelerating {
          self.pendingInstall = (generation, install)
        } else {
          self.pendingInstall = nil
          install()
        }
      }
    }
  }

  private func runPendingInstall() {
    guard let pending = pendingInstall else { return }
    pendingInstall = nil
    if pending.generation == layoutGeneration { pending.run() }
  }

  private func dropSelectionIfGone() {
    if let selection, !selection.ranges.allSatisfy({ part in
      pages.contains { $0.spineIndex == selection.spineIndex && $0.contains(blockId: part.blockId) }
    }) {
      self.selection = nil
      onSelectionCleared([:])
    }
  }

  private func install(_ newPages: [ReaderPage], resetToFirstPage: Bool) {
    closeExposure()
    // The page showing now. The reader may have turned on while these pages
    // were being laid out, so the position JS last sent can be a page behind.
    let showing = pages[safe: currentPage]
    let previousAnchor = showing.map { ($0.spineIndex, $0.chapterPageIndex, $0.firstBlockId) }
    // Where the reader is right now, to the character: a relayout that keeps
    // the chapter (font size, line height, size) lands back on it.
    let anchor = resetToFirstPage ? nil : showing.flatMap { pagedAnchor($0) }
    pages = newPages
    dropSelectionIfGone()

    // A page of the open chapter that is in the new pages as it was laid out
    // (the window moved on a chapter, or a neighbour came in): stay on it.
    var target: Int?
    if let showing, showing.spineIndex == manifestSpineIndex {
      target = pages.firstIndex { $0 === showing }
    }
    let sameLayout = target != nil
    var anchored = false
    if target == nil {
      let restored = restoredPageIndex()
      // The anchor beats restorePosition when that only echoes the page that
      // was showing (its page number is from the old layout). A position that
      // names somewhere else is a jump still on its way, and wins.
      let position = ReaderPosition.parse(restorePosition)
      let echoesShowing = showing.map { position?.spineIndex == $0.spineIndex && position?.pageIndex == $0.chapterPageIndex } ?? false
      if let anchor, restored == nil || echoesShowing,
         let index = pageIndex(spine: anchor.spineIndex, blockId: anchor.blockId, offset: anchor.offset) {
        target = index
        anchored = true
      } else {
        target = restored
      }
    }
    if target == nil {
      if resetToFirstPage, let spine = manifestSpineIndex {
        target = pages.firstIndex { $0.spineIndex == spine }
      } else if let (spine, chapterPage, blockId) = previousAnchor {
        target = pages.firstIndex { $0.spineIndex == spine && $0.chapterPageIndex == chapterPage && $0.contains(blockId: blockId) }
          ?? pages.firstIndex { $0.spineIndex == spine && $0.contains(blockId: blockId) }
          ?? pages.lastIndex { $0.spineIndex == spine && $0.chapterPageIndex <= chapterPage }
      }
    }
    if target == nil, let spine = manifestSpineIndex {
      target = pages.firstIndex { $0.spineIndex == spine }
    }
    // Focus mode was just left: back to the sentence it was on.
    var leftAnchor: ReadingAnchor?
    if let left = landingFocus, let first = left.ranges.first,
       let index = pageIndex(spine: left.spineIndex, blockId: first.blockId, offset: first.range.location) {
      target = index
      leftAnchor = ReadingAnchor(spineIndex: left.spineIndex, blockId: first.blockId, offset: first.range.location)
    }
    appliedRestoreSignature = ReaderPosition.parse(restorePosition)?.signature ?? ""
    currentPage = min(max(target ?? 0, 0), max(pages.count - 1, 0))
    if let leftAnchor {
      // Held, so focus mode opened again on this page is back on it.
      holdAnchor(leftAnchor, marked: false)
    } else if !sameLayout {
      holdAnchor(anchored ? anchor : nil)
    }

    collectionView.reloadData()
    collectionView.layoutIfNeeded()
    scrollToCurrentPage()
    emitPageChange()
    revealIfFirstMarks()
    if pagedFocusActive { refreshPagedFocus() }
    pulseLeftFocus()
  }

  private func scrollToCurrentPage() {
    guard pagerLength > 0 else { return }
    collectionView.setContentOffset(pagerPoint(currentPage), animated: false)
    lastPagerOffset = pagerOffset
    placeSheets()
  }

  // MARK: - Highlights

  private var highlightTermsCache: ReaderHighlightTerms?

  private func currentHighlightTerms() -> ReaderHighlightTerms {
    if highlightsDirty || highlightTermsCache == nil {
      highlightTermsCache = ReaderHighlightTerms(
        highlightTerms: highlightTerms, strengths: highlightStrengths, levelTerms: levelTerms, exposureTerms: exposureTerms
      )
      highlightsDirty = false
    }
    return highlightTermsCache!
  }

  // Marked words changed without a re-layout: rebuild them for every page.
  private func refreshHighlights() {
    let terms = currentHighlightTerms()
    let snapshot = pages
    highlightGeneration += 1
    let generation = highlightGeneration
    layoutQueue.async { [weak self] in
      let built = snapshot.map { buildHighlights(for: $0, terms: terms) }
      DispatchQueue.main.async {
        guard let self, generation == self.highlightGeneration else { return }
        let shown = self.pages[safe: self.currentPage]
        let before = RevealWave.marks(for: shown, showPinyin: self.showPinyin, showGloss: self.showGloss)
        for (page, highlights) in zip(snapshot, built) {
          page.highlights = highlights
        }
        let after = RevealWave.marks(for: shown, showPinyin: self.showPinyin, showGloss: self.showGloss)
        self.startReveal(RevealWave.kind(before: before, after: after))
        self.pushMarks()
        self.host.redrawTiles()
      }
    }
  }

  // A saved word the reader passes without looking up loses strength; the
  // drop animates over 900 ms.
  private func recordStrengthDrops(from old: [String: Any]) {
    let now = nowMs()
    for (term, value) in highlightStrengths {
      guard let next = doubleValue(value) else { continue }
      let previous = doubleValue(old[term]) ?? 1
      if next < previous {
        marks.savedFades[term] = (CGFloat(min(max(previous, 0), 1)), now)
      } else if next > previous {
        marks.savedFades[term] = nil
      }
    }
    pushMarks()
  }

  // Word help sweeps in: on its first arrival, and when most of the page's
  // marks are new or changed (never with reduce motion).
  private func startReveal(_ kind: ReaderRevealKind) {
    if let page = pages[safe: currentPage], !page.highlights.level.isEmpty { hadLevelMarks = true }
    guard kind != .none, !reduceMotion else { return }
    marks.reveal = ReaderReveal(startMs: nowMs(), underlines: kind == .full)
  }

  // After a layout: the first pages with word help play the full wave.
  private func revealIfFirstMarks() {
    guard !hadLevelMarks, let page = pages[safe: currentPage], !page.highlights.level.isEmpty else { return }
    startReveal(.full)
    pushMarks()
  }

  private func pushMarks() {
    dressing += 1
    for cell in collectionView.visibleCells {
      (cell as? ReaderPageCell)?.pageView.marks = marks
    }
    // Scroll and focus modes wash the spoken word in a layer instead.
    var hostMarks = marks
    hostMarks.spokenRange = nil
    host.marks = hostMarks
  }

  // MARK: - The reader's own highlights

  func setUserHighlights(_ raw: [[String: Any]]) {
    let before = Dictionary(marks.userHighlights.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let now = nowMs()
    marks.userHighlights = raw.compactMap { entry in
      guard let spine = intValue(entry["spineIndex"]), let blockId = entry["blockId"] as? String,
            let start = intValue(entry["sourceStartOffset"]), let end = intValue(entry["sourceEndOffset"]), end > start,
            let color = (entry["color"] as? String).flatMap(parseAndroidColor) else { return nil }
      let id = entry["id"] as? String ?? "\(spine):\(blockId):\(start):\(end)"
      let earlier = before[id]
      let flash = intValue(entry["flash"]) ?? 0
      let note = entry["noteId"] as? String
      return ReaderUserHighlight(
        id: id, spineIndex: spine,
        range: ReaderSourceRange(blockId: blockId, range: NSRange(location: start, length: end - start)),
        color: color, noteId: note?.isEmpty == false ? note : nil, flash: flash,
        // The ones a book opens with are simply there.
        laidAt: earlier == nil ? (userHighlightsArrived && !reduceMotion ? now : nil) : earlier?.laidAt,
        // After the page has come to it.
        flashedAt: flash != 0 && flash != (earlier?.flash ?? 0) ? now + 260 : earlier?.flashedAt
      )
    }
    userHighlightsArrived = true
    pushMarks()
  }

  // MARK: - Context sentence

  private func setContextSentence(spine: Int, layout: ReaderBlockLayout, around range: NSRange) {
    guard showContextSentence else { return }
    let bounds = sentenceBounds(layout, start: range.location, end: NSMaxRange(range))
    // A sentence taking over from another keeps the page as it is; from
    // nothing (or from one fading out) the focus comes in afresh.
    if marks.contextSentence == nil || marks.contextFadeAt != nil {
      marks.contextShownAt = reduceMotion ? nil : nowMs()
    }
    marks.contextSentence = (spine, ReaderSourceRange(blockId: layout.block.id, range: bounds))
    marks.contextFadeAt = nil
    marks.contextDimsPage = mode != .focus
    pushMarks()
  }

  private func fadeContextSentence() {
    guard marks.contextSentence != nil, marks.contextFadeAt == nil else { return }
    let start = nowMs()
    marks.contextFadeAt = start
    pushMarks()
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
      guard let self, self.marks.contextFadeAt == start else { return }
      self.marks.contextSentence = nil
      self.marks.contextFadeAt = nil
      self.pushMarks()
    }
  }

  // MARK: - Exposure

  private func openExposure(key: String, collect: @escaping () -> (terms: [String], saved: [String], chars: Int)) {
    guard key != exposureUnit?.key else { return }
    closeExposure()
    exposureUnit = (key, CACurrentMediaTime(), collect)
    let saved = collect().saved
    if !saved.isEmpty { scheduleSavedShown(saved, key: key, requireCurrent: true) }
  }

  private func closeExposure() {
    guard let unit = exposureUnit else { return }
    exposureUnit = nil
    let dwellMs = (CACurrentMediaTime() - unit.start) * 1000
    let collected = unit.collect()
    guard dwellMs > 0, !collected.terms.isEmpty || !collected.saved.isEmpty else { return }
    onExposure(["terms": collected.terms, "savedTerms": collected.saved, "chars": collected.chars, "dwellMs": dwellMs])
  }

  // Saved words on screen for 600 ms: JS fades them a step.
  private func scheduleSavedShown(_ terms: [String], key: String, requireCurrent: Bool) {
    savedShownWork?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self else { return }
      if requireCurrent && self.exposureUnit?.key != key { return }
      self.onSavedTermsShown(["terms": terms, "unitKey": key])
    }
    savedShownWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(savedShownHoldMs), execute: work)
  }

  private func openPagedExposure(_ page: ReaderPage) {
    openExposure(key: "paged:\(page.spineIndex):\(page.chapterPageIndex)") {
      let highlights = page.highlights
      return (highlights.levelTerms + highlights.exposureTerms, highlights.savedTerms, highlights.chars)
    }
  }

  // Scroll mode: each block counts once it has scrolled fully past the top.
  private func creditContinuousExposure() {
    guard mode == .continuous, let page = pages[safe: currentPage] else { return }
    let top = host.offset
    let bottom = top + host.viewportHeight
    let now = CACurrentMediaTime()
    // A song line's translation isn't reading.
    for item in page.items where item.layout.imageFrame == nil && !item.layout.block.isInert {
      let blockId = item.layout.block.id
      guard !blocksEmitted.contains(blockId) else { continue }
      let blockTop = host.textTop + item.y
      let blockBottom = blockTop + item.height
      if blockBottom > top && blockTop < bottom && blockFirstSeen[blockId] == nil {
        blockFirstSeen[blockId] = now
        let saved = savedTerms(in: page.highlights, blockId: blockId)
        if !saved.isEmpty { scheduleSavedShown(saved, key: "block:\(page.spineIndex):\(blockId)", requireCurrent: false) }
      }
      if blockBottom <= top, let seen = blockFirstSeen[blockId] {
        blocksEmitted.insert(blockId)
        let terms = gradedTerms(in: page.highlights, blockId: blockId)
        let saved = savedTerms(in: page.highlights, blockId: blockId)
        let dwellMs = (now - seen) * 1000
        if dwellMs > 0 && (!terms.isEmpty || !saved.isEmpty) {
          onExposure(["terms": terms, "savedTerms": saved, "chars": item.layout.text.length, "dwellMs": dwellMs])
        }
      }
    }
  }

  private func resetContinuousExposure() {
    blockFirstSeen = [:]
    blocksEmitted = []
  }

  // MARK: - Reading direction

  private func reportReadingDirection(_ direction: Int) {
    guard mode != .focus, direction != 0, direction != reportedDirection else { return }
    reportedDirection = direction
    onReadingDirection(["direction": direction > 0 ? "forward" : "back"])
  }

  private func trackReadingTravel(_ delta: CGFloat) {
    guard delta != 0 else { return }
    if (delta > 0) != (directionTravel > 0) { directionTravel = 0 }
    directionTravel += delta
    if abs(directionTravel) >= readingDirectionTravel {
      reportReadingDirection(directionTravel > 0 ? 1 : -1)
    }
  }

  // MARK: - Reading anchor
  //
  // Positions name the first block on screen, which is only as fine as the
  // book's paragraphs: a long one runs over several pages, and some books are
  // one block per chapter. The anchor adds the character offset, so a layout
  // with different pages (another font size) can find the same text again.

  // A page's anchor: the held one while it is the page showing it, otherwise
  // the page's first character.
  private func pagedAnchor(_ page: ReaderPage) -> ReadingAnchor? {
    if let held = stickyAnchor, held.page === page { return held.anchor }
    guard let first = page.items.first else { return nil }
    return ReadingAnchor(spineIndex: page.spineIndex, blockId: first.layout.block.id, offset: first.sourceStartOffset)
  }

  // The page holding a character: the last one whose slice of the block
  // starts at or before it.
  private func pageIndex(spine: Int, blockId: String, offset: Int) -> Int? {
    let chapterPages = pages.indices.filter { pages[$0].spineIndex == spine }
    return chapterPages.last { index in
      pages[index].items.contains { $0.layout.block.id == blockId && $0.sourceStartOffset <= offset }
    } ?? chapterPages.first { pages[$0].contains(blockId: blockId) }
  }

  private func lineIndex(_ layout: ReaderBlockLayout, offset: Int) -> Int {
    layout.lines.lastIndex { $0.range.location <= offset } ?? 0
  }

  // After a relayout landed on the anchor's page: keep hold of the anchor
  // while that page shows, and mark its line when it is no longer the first
  // one, so the eye finds where it was.
  private func holdAnchor(_ anchor: ReadingAnchor?, marked: Bool = true) {
    stickyAnchor = nil
    marks.resumeMark = nil
    guard let anchor, let page = pages[safe: currentPage], let first = page.items.first else { return }
    let firstId = first.layout.block.id
    if firstId != anchor.blockId || first.sourceStartOffset != anchor.offset {
      stickyAnchor = (ReadingAnchor(spineIndex: anchor.spineIndex, blockId: anchor.blockId, offset: anchor.offset), page)
    }
    let atPageTop = firstId == anchor.blockId
      && (first.layout.lines.isEmpty || lineIndex(first.layout, offset: anchor.offset) <= first.lineRange.lowerBound)
    if !atPageTop && marked {
      marks.resumeMark = (page.spineIndex, anchor.blockId, anchor.offset, nowMs())
    }
  }

  // Scroll mode: the first visible line, and how far into it the top of the
  // reading area sits.
  private func continuousAnchor(_ page: ReaderPage) -> ReadingAnchor? {
    guard host.page === page else { return nil }
    let readingTop = host.offset + (mode == .continuous ? chromeTop : 0)
    let textTop = host.textTop
    guard let item = page.items.first(where: { textTop + $0.y + $0.height > readingTop }) else { return nil }
    let blockId = item.layout.block.id
    let lines = item.layout.lines
    guard !lines.isEmpty else {
      let fraction = item.height > 0 ? (readingTop - textTop - item.y) / item.height : 0
      return ReadingAnchor(spineIndex: page.spineIndex, blockId: blockId, offset: 0, lineFraction: min(max(fraction, -4), 1))
    }
    let index = item.lineRange.last { textTop + item.lineTop($0) <= readingTop } ?? item.lineRange.lowerBound
    let fraction = (readingTop - textTop - item.lineTop(index)) / lineStep(item, index)
    return ReadingAnchor(
      spineIndex: page.spineIndex, blockId: blockId, offset: lines[index].range.location,
      lineFraction: min(max(fraction, -4), 1)
    )
  }

  // One line's share of the column: down to the next line's top.
  private func lineStep(_ item: ReaderPageItem, _ index: Int) -> CGFloat {
    let lines = item.layout.lines
    if index + 1 < item.lineRange.upperBound { return max(1, lines[index + 1].top - lines[index].top) }
    return max(1, lines[index].naturalHeight)
  }

  // The scroll offset that puts an anchor's line back where continuousAnchor
  // found it. With lineFraction 0 the line sits just below the header's room.
  private func anchorScrollTarget(blockId: String, offset: Int, lineFraction: CGFloat, page: ReaderPage) -> CGFloat? {
    guard let item = page.items.first(where: { $0.layout.block.id == blockId }) else { return nil }
    let base = verticalTextTop() - (mode == .continuous ? chromeTop : 0)
    guard !item.layout.lines.isEmpty else { return (base + item.y + lineFraction * item.height).rounded() }
    let index = min(max(lineIndex(item.layout, offset: offset), item.lineRange.lowerBound), item.lineRange.upperBound - 1)
    return (base + item.lineTop(index) + lineFraction * lineStep(item, index)).rounded()
  }

  // MARK: - Position (paged)

  // The page restorePosition points at, if it is in the current chapter.
  private func restoredPageIndex() -> Int? {
    guard let position = ReaderPosition.parse(restorePosition) else { return nil }
    if let spine = manifestSpineIndex, spine != position.spineIndex { return nil }
    let chapterPages = pages.indices.filter { pages[$0].spineIndex == position.spineIndex }
    guard !chapterPages.isEmpty else { return nil }
    if let fraction = position.chapterFraction {
      return chapterPages[Int((fraction * Double(chapterPages.count - 1)).rounded())]
    }
    // The exact character, when the position carries one: the saved page
    // number belongs to whatever layout it was saved in.
    if let blockId = position.anchorBlockId,
       let index = pageIndex(spine: position.spineIndex, blockId: blockId, offset: position.anchorOffset ?? 0) {
      return index
    }
    if let pageIndex = position.pageIndex, let index = chapterPages[safe: pageIndex] {
      if position.firstBlockId == nil || pages[index].contains(blockId: position.firstBlockId!) {
        return index
      }
    }
    if let blockId = position.firstBlockId {
      if let index = chapterPages.first(where: { pages[$0].firstBlockId == blockId }) { return index }
      if let index = chapterPages.first(where: { pages[$0].contains(blockId: blockId) }) { return index }
    }
    if let pageIndex = position.pageIndex {
      return chapterPages[min(max(pageIndex, 0), chapterPages.count - 1)]
    }
    return nil
  }

  // JS echoes the position back after every page event; only a real change
  // (or a new seek token) may move the reader.
  private func applyRestorePositionIfChanged() {
    guard let position = ReaderPosition.parse(restorePosition), position.signature != appliedRestoreSignature else { return }
    appliedRestoreSignature = position.signature
    guard !pages.isEmpty else { return }
    if isVertical {
      applyVerticalRestore(position)
      return
    }
    guard let target = restoredPageIndex(), target != currentPage else { return }
    jump(to: target)
  }

  func seek(to raw: [String: Any]) {
    guard let position = ReaderPosition.parse(raw) else { return }
    if isVertical {
      seekVertical(position)
      return
    }
    let chapterPages = pages.indices.filter { pages[$0].spineIndex == position.spineIndex }
    guard !chapterPages.isEmpty else { return }
    if let blockId = position.firstBlockId {
      if let pageIndex = position.pageIndex, let index = chapterPages[safe: pageIndex], pages[index].contains(blockId: blockId) {
        return jump(to: index)
      }
      if let index = chapterPages.first(where: { pages[$0].contains(blockId: blockId) }) { return jump(to: index) }
    }
    if let fraction = position.chapterFraction {
      return jump(to: chapterPages[Int((fraction * Double(chapterPages.count - 1)).rounded())])
    }
    let pageIndex = min(max(position.pageIndex ?? chapterPages.count - 1, 0), chapterPages.count - 1)
    jump(to: chapterPages[pageIndex])
  }

  private func jump(to index: Int) {
    currentPage = index
    scrollToCurrentPage()
    emitPageChange()
  }

  // MARK: - Vertical modes

  private var focusTopInset: CGFloat { mode == .focus ? (0.545 * bounds.height).rounded() : 0 }
  // A full screen below the text: a long sentence near the chapter's end can
  // still be scrolled up clear of an open panel.
  private var focusBottomInset: CGFloat { mode == .focus ? bounds.height.rounded() : 0 }

  private func verticalTextTop() -> CGFloat {
    30 + (mode == .continuous ? chromeTop : 0) + focusTopInset
  }

  private func canPullNext(_ page: ReaderPage) -> Bool {
    guard mode == .continuous else { return false }
    guard let total = intValue(bookManifest["totalSpineItems"]) else { return true }
    return page.spineIndex < total - 1
  }

  private func canPullPrevious(_ page: ReaderPage) -> Bool {
    mode == .continuous && page.spineIndex > 0
  }

  private func verticalContentHeight(_ page: ReaderPage) -> CGFloat {
    let blocks = page.items.last.map { $0.y + $0.height + $0.layout.marginBottom } ?? 0
    var height = verticalTextTop() + blocks + 30 + (mode == .continuous ? chromeBottom : 0) + focusBottomInset
    if canPullNext(page) { height += 96 }
    return max(bounds.height, height)
  }

  private func installVertical(_ newPages: [ReaderPage], resetToFirstPage: Bool, previousSpine: Int?) {
    closeExposure()
    resetContinuousExposure()
    // Scroll mode, same chapter relaid out (font size, line height): back to
    // the line that was at the top, not just its paragraph.
    let anchor = (resetToFirstPage || mode != .continuous) ? nil : pages[safe: currentPage].flatMap { continuousAnchor($0) }
    // The place on screen, in case the new window still shows its chapter.
    let shownAnchor = mode == .continuous ? pages[safe: currentPage].flatMap { continuousAnchor($0) } : nil
    let previousRestoreSignature = appliedRestoreSignature
    let shownSpine = pages[safe: currentPage]?.spineIndex
    stickyAnchor = nil
    marks.resumeMark = nil
    pages = newPages
    dropSelectionIfGone()
    let position = ReaderPosition.parse(restorePosition)
    var index: Int?
    if let position, position.spineIndex == (manifestSpineIndex ?? position.spineIndex) {
      index = pages.firstIndex { $0.spineIndex == position.spineIndex }
    }
    if index == nil, resetToFirstPage, let spine = manifestSpineIndex {
      index = pages.firstIndex { $0.spineIndex == spine }
    }
    if index == nil, let previousSpine { index = pages.firstIndex { $0.spineIndex == previousSpine } }
    if index == nil, let spine = manifestSpineIndex { index = pages.firstIndex { $0.spineIndex == spine } }
    // A window centered on a chapter the reader has already pulled away from
    // (two quick pulls: the reply to the first lands after the second) is
    // late, not a jump: a jump (contents, bookmark, scrubber) brings a new
    // place with it. Stay on the chapter last reported, where it is; following
    // the late window pulled the reader back, and the next reply then put
    // them at the top of the chapter they had been at the end of.
    let freshRestore = position.map { $0.signature != previousRestoreSignature } ?? false
    if mode == .continuous, !freshRestore,
       let committed = committedSpineIndex, let current = manifestSpineIndex, current != committed,
       shownSpine == committed, let kept = pages.firstIndex(where: { $0.spineIndex == committed }) {
      index = kept
    }
    appliedRestoreSignature = position?.signature ?? ""
    let left = mode == .continuous ? landingFocus : nil
    if let left { index = pages.firstIndex { $0.spineIndex == left.spineIndex } ?? index }
    guard let bound = index ?? (pages.isEmpty ? nil : 0) else { return }
    let page = pages[bound]
    var target = position.flatMap { continuousRestoreTarget($0, page: page) }
    if let anchor, anchor.spineIndex == page.spineIndex,
       let line = anchorScrollTarget(blockId: anchor.blockId, offset: anchor.offset, lineFraction: anchor.lineFraction, page: page) {
      target = line
    } else if resetToFirstPage, let shown = shownAnchor, shown.spineIndex == page.spineIndex,
              !(position.map { $0.signature != previousRestoreSignature && $0.spineIndex == page.spineIndex } ?? false),
              let line = anchorScrollTarget(blockId: shown.blockId, offset: shown.offset, lineFraction: shown.lineFraction, page: page) {
      // The window moved on to the chapter already on screen (a pull to the
      // one before landed at its end, then the window centered on it): stay
      // put. Without a new place asked for, it otherwise fell back to the
      // chapter's top whenever the saved place hadn't caught up yet.
      target = line
    }
    // Focus mode was just left: its sentence stays as far down the screen.
    if let left, left.spineIndex == page.spineIndex, let first = left.ranges.first,
       let extent = textExtent(on: page, textTop: verticalTextTop(), blockId: first.blockId, range: first.range) {
      target = (extent.top - (left.screenTop ?? bounds.height * focusAnchorRatio)).rounded()
    }
    let landAtEnd = mode == .focus && pendingFocusLandAtEndSpine == page.spineIndex
    bindVertical(bound, target: target ?? 0, resetScroll: true, landFocusAtEnd: landAtEnd)
    pulseLeftFocus()
    revealIfFirstMarks()
    if mode == .focus {
      dispatchFocusPageChange()
      openFocusExposure()
    } else {
      dispatchContinuousPageChange(includeSaved: true)
      creditContinuousExposure()
    }
  }

  // Bind a window chapter. Continuous: `target` sets the offset. Focus: the
  // beam keeps its sentence unless `resetScroll`, then lands on the restore
  // block (or the last span when going back a chapter).
  private func bindVertical(_ index: Int, target: CGFloat?, resetScroll: Bool, landFocusAtEnd: Bool = false) {
    guard let page = pages[safe: index] else { return }
    let preserved = (mode == .focus && !resetScroll && !landFocusAtEnd && currentPage == index) ? focusSentences[safe: focusIndex] : nil
    currentPage = index
    host.chromeTop = mode == .continuous ? chromeTop : 0
    host.pullNextEnabled = canPullNext(page)
    host.pullPreviousEnabled = canPullPrevious(page)
    host.focusSwipeMode = mode == .focus
    host.selection = selection
    host.marks = marks
    host.bind(page: page, textTop: verticalTextTop(), contentHeight: verticalContentHeight(page), target: mode == .focus ? nil : target)
    // The lit song line, laid out again (the scroll stays where it was put).
    if mode == .continuous { applySongLine(scroll: false) }
    guard mode == .focus else { return }

    rebuildFocusSentences()
    if pendingFocusLandAtEndSpine == page.spineIndex { pendingFocusLandAtEndSpine = nil }
    if focusSentences.isEmpty {
      focusIndex = 0
    } else if let preserved {
      focusIndex = focusSentenceIndex(blockId: preserved.blockId, offset: preserved.range.location) ?? clampFocusIndex(focusIndex)
    } else if landFocusAtEnd {
      focusIndex = focusMaxIndex
    } else if let position = ReaderPosition.parse(restorePosition), let blockId = position.anchorBlockId,
              let exact = focusSentenceIndex(blockId: blockId, offset: position.anchorOffset ?? 0)
                ?? focusSentenceIndex(from: blockId, page: page) {
      // The sentence holding the exact character, when the position has one.
      focusIndex = exact
    } else if let blockId = ReaderPosition.parse(restorePosition)?.firstBlockId,
              let first = focusSentences.firstIndex(where: { $0.blockId == blockId })
                ?? focusSentenceIndex(from: blockId, page: page) {
      focusIndex = first
    } else {
      focusIndex = 0
    }
    focusIndex = focusUnitStart(focusIndex)
    setBeam(animated: false, fast: false)
    anchorFocus(animated: false, fast: false)
    if focusEntering {
      focusEntering = false
      host.dimAroundBeam()
    }
    onFocusSentenceChange(focusStatePayload(focusIndex, withNext: true))
  }

  // Scroll offset for a saved position in a chapter (spec order: chapter end,
  // block, fraction, page index).
  private func continuousRestoreTarget(_ position: ReaderPosition, page: ReaderPage) -> CGFloat? {
    guard position.spineIndex == page.spineIndex else { return nil }
    let maxScroll = max(0, verticalContentHeight(page) - bounds.height)
    if let count = position.pagesInChapter, count > 1, let pageIndex = position.pageIndex, pageIndex >= count - 1 {
      return maxScroll
    }
    // The exact line, when the position carries one.
    if let blockId = position.anchorBlockId,
       let target = anchorScrollTarget(blockId: blockId, offset: position.anchorOffset ?? 0, lineFraction: 0, page: page) {
      return target
    }
    if let blockId = position.firstBlockId, let target = blockScrollTarget(blockId, page: page) { return target }
    if let fraction = position.chapterFraction { return (CGFloat(fraction) * maxScroll).rounded() }
    if let count = position.pagesInChapter, count > 1, let pageIndex = position.pageIndex {
      return (CGFloat(pageIndex) / CGFloat(count - 1) * maxScroll).rounded()
    }
    return nil
  }

  private func blockScrollTarget(_ blockId: String, page: ReaderPage) -> CGFloat? {
    guard let item = page.items.first(where: { $0.layout.block.id == blockId }) else { return nil }
    return verticalTextTop() + item.y - (mode == .continuous ? chromeTop : 0)
  }

  private func applyVerticalRestore(_ position: ReaderPosition) {
    guard let index = pages.firstIndex(where: { $0.spineIndex == position.spineIndex }) else { return }
    if let spine = manifestSpineIndex, spine != position.spineIndex { return }
    // The position echo for the chapter already showing never moves it.
    if index == currentPage && position.seekToken == nil { return }
    // Nor does a late one for a chapter already left (two quick pulls: the
    // first's position lands after the second); a jump carries a seek token.
    if position.seekToken == nil, let committed = committedSpineIndex, position.spineIndex != committed,
       pages[safe: currentPage]?.spineIndex == committed { return }
    let page = pages[index]
    bindVertical(index, target: continuousRestoreTarget(position, page: page) ?? 0, resetScroll: true)
    if mode == .focus {
      dispatchFocusPageChange()
    } else {
      dispatchContinuousPageChange(includeSaved: true)
      creditContinuousExposure()
    }
  }

  private func seekVertical(_ position: ReaderPosition) {
    guard let index = pages.firstIndex(where: { $0.spineIndex == position.spineIndex }) else { return }
    let page = pages[index]
    let target = position.firstBlockId.flatMap { blockScrollTarget($0, page: page) } ?? continuousRestoreTarget(position, page: page)
    bindVertical(index, target: target ?? 0, resetScroll: false)
    if mode == .focus {
      dispatchFocusPageChange()
    } else {
      dispatchContinuousPageChange(includeSaved: true)
      creditContinuousExposure()
    }
  }

  private var virtualPageCount: Int {
    max(1, Int(ceil(host.contentHeight / max(bounds.height, 1))))
  }

  private var virtualPageIndex: Int {
    let count = virtualPageCount
    let maxScroll = host.maxScroll
    guard maxScroll > 0, count > 1 else { return 0 }
    return min(max(Int((host.offset / maxScroll * CGFloat(count - 1)).rounded()), 0), count - 1)
  }

  private func firstVisibleBlockId(_ page: ReaderPage) -> String {
    let readingTop = host.offset + (mode == .continuous ? chromeTop : 0)
    let textTop = host.textTop
    return page.items.first { textTop + $0.y + $0.height > readingTop }?.layout.block.id ?? page.firstBlockId
  }

  private func pageHref(_ page: ReaderPage) -> String {
    if !page.href.isEmpty { return page.href }
    if !page.path.isEmpty { return page.path }
    return (bookManifest["currentSpineHref"] as? String) ?? (bookManifest["currentSpinePath"] as? String) ?? ""
  }

  private func dispatchContinuousPageChange(includeSaved: Bool) {
    guard let page = pages[safe: currentPage] else { return }
    onPageChange([
      "page": virtualPageIndex,
      "total": virtualPageCount,
      "globalPage": currentPage,
      "globalTotal": pages.count,
      "href": pageHref(page),
      "firstBlockId": firstVisibleBlockId(page),
      "anchorBlockId": continuousAnchor(page)?.blockId ?? "",
      "anchorOffset": continuousAnchor(page)?.offset ?? 0,
      "savedHighlights": includeSaved ? page.highlights.savedContexts : [[String: Any]](),
      "spineIndex": page.spineIndex,
    ])
  }

  // Pull past either end: the adjacent window chapter, or ask JS for one.
  private func handleEdgePull(_ direction: Int) {
    let next = currentPage + direction
    guard pages.indices.contains(next) else {
      reportReadingDirection(direction)
      if direction > 0 { onChapterEnd([:]) } else { onChapterStart([:]) }
      return
    }
    clearSelection(fromTap: false, force: true)
    bindVertical(next, target: direction > 0 ? 0 : .greatestFiniteMagnitude, resetScroll: false)
    dispatchContinuousPageChange(includeSaved: true)
    creditContinuousExposure()
    guard let page = pages[safe: currentPage], page.spineIndex != committedSpineIndex else { return }
    committedSpineIndex = page.spineIndex
    onChapterCommit([
      "spineIndex": page.spineIndex,
      "href": page.href,
      "path": page.path,
      "pageIndex": virtualPageIndex,
      "pagesInChapter": virtualPageCount,
      "firstBlockId": firstVisibleBlockId(page),
      "anchorBlockId": continuousAnchor(page)?.blockId ?? "",
      "anchorOffset": continuousAnchor(page)?.offset ?? 0,
      "direction": direction > 0 ? "next" : "previous",
    ])
  }

  // MARK: - ReaderScrollHostDelegate

  func scrollHostDidScroll(_ host: ReaderScrollHost, userDriven: Bool, delta: CGFloat) {
    guard mode == .continuous else { return }
    if userDriven {
      trackReadingTravel(delta)
      // Song mode stops following for a while.
      songLastUserScroll = CACurrentMediaTime()
    }
    scrollSettleWork?.cancel()
    let work = DispatchWorkItem { [weak self] in
      self?.creditContinuousExposure()
      self?.dispatchContinuousPageChange(includeSaved: false)
    }
    scrollSettleWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: work)
  }

  func scrollHostWillBeginDragging(_ host: ReaderScrollHost) {
    // A vertical drag closes the lookup.
    endWordReveal()
    clearSelection(fromTap: false, force: true)
    fadeContextSentence()
  }

  func scrollHostDidSettle(_ host: ReaderScrollHost) {
    applyPendingChromeRebind()
  }

  func scrollHostGestureEnded(_ host: ReaderScrollHost) {
    applyPendingChromeRebind()
  }

  private func applyPendingChromeRebind() {
    guard let delta = pendingChromeTopDelta, mode == .continuous, !host.isInteracting else { return }
    pendingChromeTopDelta = nil
    if pages.indices.contains(currentPage) {
      bindVertical(currentPage, target: host.offset + delta, resetScroll: false)
    }
  }

  func scrollHostPullStarted(_ host: ReaderScrollHost, direction: Int) {
    reportReadingDirection(direction)
  }

  func scrollHostEdgePull(_ host: ReaderScrollHost, direction: Int) {
    // The new chapter binds with the current insets.
    pendingChromeTopDelta = nil
    handleEdgePull(direction)
  }

  func scrollHostFocusSwipe(_ host: ReaderScrollHost, direction: Int) {
    guard focusSwipeEnabled else { return }
    // Swiping on through the sentences is reading on: the controls go (and
    // come back on a swipe back), as in the other modes.
    if direction != reportedDirection {
      reportedDirection = direction
      onReadingDirection(["direction": direction > 0 ? "forward" : "back"])
    }
    _ = moveFocus(direction, byReader: true)
  }

  // MARK: - Focus beam

  // The last place a span can start and still be whole.
  private var focusMaxIndex: Int { focusUnitStart(max(0, focusSentences.count - focusSpanCount)) }

  private func clampFocusIndex(_ index: Int) -> Int { focusUnitStart(min(max(index, 0), focusMaxIndex)) }

  // The first sentence of the beam step holding `index`: a sentence carried on
  // from the paragraph before is lit with it.
  private func focusUnitStart(_ index: Int) -> Int {
    guard !focusSentences.isEmpty else { return 0 }
    var start = min(max(index, 0), focusSentences.count - 1)
    while start > 0 && focusSentences[start - 1].joinsNext { start -= 1 }
    return start
  }

  // Where the span from `start` ends (exclusive): focusSpanCount sentences,
  // and on through any it carries on into.
  private func focusSpanEnd(_ start: Int) -> Int {
    var end = min(start + focusSpanCount, focusSentences.count)
    while end >= 1 && end < focusSentences.count && focusSentences[end - 1].joinsNext { end += 1 }
    return end
  }

  // The step after the one starting at `start`.
  private func focusNextStart(_ start: Int) -> Int {
    var next = start + 1
    while next < focusSentences.count && focusSentences[next - 1].joinsNext { next += 1 }
    return next
  }

  // Marks each paragraph's last sentence that ends mid-sentence and goes on in
  // the very next paragraph (body text on both sides, nothing between them).
  private func joinContinuedSentences(_ page: ReaderPage) {
    guard focusSentences.count > 1 else { return }
    let joinable: (Int) -> Bool = { index in
      guard let layout = page.items[safe: index]?.layout else { return false }
      return layout.imageFrame == nil && !layout.block.isHeading && !layout.block.isInert
    }
    var joined = 0
    for index in 0..<(focusSentences.count - 1) {
      let sentence = focusSentences[index]
      let next = focusSentences[index + 1]
      let text = page.items[sentence.itemIndex].layout.text
      let upTo = NSRange(location: 0, length: min(NSMaxRange(sentence.range), text.length))
      let joins = next.itemIndex == sentence.itemIndex + 1
        && joinable(sentence.itemIndex) && joinable(next.itemIndex)
        && joined + 2 <= focusMaxJoinedSentences
        && endsMidSentence(text.substring(with: upTo))
      joined = joins ? joined + 1 : 0
      focusSentences[index].joinsNext = joins
    }
  }

  private func rebuildFocusSentences() {
    focusSentences = []
    // Laid out again: a word still selected is found in the new layout.
    defer { focusWord = selection.flatMap { focusSelectionExtent($0.ranges) } }
    guard let page = pages[safe: currentPage] else { return }
    let textTop = host.textTop
    for (itemIndex, item) in page.items.enumerated() where item.layout.imageFrame == nil && !item.lineRange.isEmpty {
      let layout = item.layout
      let lineFor: (Int) -> Int = { offset in
        item.lineRange.first { NSLocationInRange(offset, layout.lines[$0].range) } ?? item.lineRange.upperBound - 1
      }
      for sentence in layout.sentences {
        let range = NSIntersectionRange(sentence, NSRange(location: 0, length: layout.text.length))
        guard range.length > 0 else { continue }
        let startLine = lineFor(range.location)
        let endLine = lineFor(NSMaxRange(range) - 1)
        let bottom = endLine + 1 < item.lineRange.upperBound
          ? item.lineTop(endLine + 1)
          : item.lineTop(endLine) + layout.lines[endLine].naturalHeight * layout.lineMultiplier
        focusSentences.append(FocusSentence(
          blockId: layout.block.id, itemIndex: itemIndex, range: range,
          topY: textTop + item.lineTop(startLine), bottomY: textTop + bottom
        ))
      }
    }
    joinContinuedSentences(page)
  }

  // The first sentence at or after a block with none of its own (the spot was
  // an illustration or a blank block at the top of the screen): the beam
  // starts there, not back at the chapter's first sentence.
  private func focusSentenceIndex(from blockId: String, page: ReaderPage) -> Int? {
    guard let item = page.items.firstIndex(where: { $0.layout.block.id == blockId }) else { return nil }
    return focusSentences.firstIndex { $0.itemIndex >= item }
  }

  private func focusSentenceIndex(blockId: String, offset: Int) -> Int? {
    focusSentences.firstIndex { $0.blockId == blockId && offset >= $0.range.location && offset < NSMaxRange($0.range) }
      ?? focusSentences.firstIndex { $0.blockId == blockId }
  }

  private func spanRanges(_ index: Int) -> [ReaderSourceRange] {
    guard !focusSentences.isEmpty else { return [] }
    let upper = focusSpanEnd(index)
    guard index < upper else { return [] }
    return focusSentences[index..<upper].map { ReaderSourceRange(blockId: $0.blockId, range: $0.range) }
  }

  // Light the span, cross-fading from the old one (300 ms, 140 ms when fast).
  // Drawn by the scroll host's layers, so a step costs no text redraw.
  private func setBeam(animated: Bool, fast: Bool) {
    let current = spanRanges(focusIndex)
    let old = litSpan
    litSpan = current
    let rects = host.probe.beamRects(current)
    guard animated, old != current, !old.isEmpty else {
      host.setBeam(current: rects, previous: [], duration: 0)
      return
    }
    host.setBeam(current: rects, previous: host.probe.beamRects(old), duration: fast ? 0.14 : 0.3)
  }

  // Top and bottom, in content coordinates, of the lines holding `range` of a
  // block (offsets in its text).
  private func focusTextExtent(blockId: String, range: NSRange) -> (top: CGFloat, bottom: CGFloat)? {
    guard let page = pages[safe: currentPage] else { return nil }
    return textExtent(on: page, textTop: host.textTop, blockId: blockId, range: range)
  }

  // What starts on an earlier page counts from this page's first line.
  private func textExtent(on page: ReaderPage, textTop: CGFloat, blockId: String, range: NSRange) -> (top: CGFloat, bottom: CGFloat)? {
    for item in page.items where item.layout.block.id == blockId && item.layout.imageFrame == nil && !item.lineRange.isEmpty {
      let layout = item.layout
      let lineFor: (Int) -> Int = { offset in
        if offset < item.sourceStartOffset { return item.lineRange.lowerBound }
        return item.lineRange.first { NSLocationInRange(offset, layout.lines[$0].range) } ?? item.lineRange.upperBound - 1
      }
      let first = lineFor(range.location)
      let last = max(first, lineFor(max(range.location, NSMaxRange(range) - 1)))
      let bottom = last + 1 < item.lineRange.upperBound
        ? item.lineTop(last + 1)
        : item.lineTop(last) + layout.lines[last].naturalHeight * layout.lineMultiplier
      return (textTop + item.lineTop(first), textTop + bottom)
    }
    return nil
  }

  private func focusSpanExtent() -> (top: CGFloat, bottom: CGFloat)? {
    guard let first = focusSentences[safe: focusIndex] else { return nil }
    let last = focusSentences[min(focusSpanEnd(focusIndex) - 1, focusSentences.count - 1)]
    return (first.topY, max(first.topY, last.bottomY))
  }

  // The part of the screen a focused span can be read in: below the header
  // and above the scrubber while they're up (they lie over the reader; full
  // screen takes them away), and above the dictionary panel when it's open.
  private var focusWindowTop: CGFloat { max(focusTopMargin, (fullscreen ? 0 : chromeTop) + focusBottomMargin) }

  private func focusWindowBottom(withPanel: Bool) -> CGFloat {
    let panel = withPanel ? CGFloat(max(0, focusPanelHeight)) : 0
    return bounds.height - max(fullscreen ? 0 : chromeBottom, panel) - focusBottomMargin
  }

  // Where the beam is, or is about to be once its anchor scroll lands.
  private var currentFocusScroll: CGFloat { host.isAnimatingOffset ? focusScrollTarget : host.offset }

  // The span rests with its top at 0.28 of the screen; one too tall to fit
  // below that line ends at the window's bottom instead, and one taller than
  // the window starts at its top (the reader scrolls down it, see
  // applyFocusLift). A tapped word is kept inside the window whatever that
  // takes.
  private func anchorFocus(animated: Bool, fast: Bool) {
    guard mode == .focus, let span = focusSpanExtent() else {
      applyFocusLift(scroll: host.offset, animated: animated)
      return
    }
    let windowTop = focusWindowTop
    let windowBottom = focusWindowBottom(withPanel: false)
    let topOnScreen = max(min(bounds.height * focusAnchorRatio, windowBottom - (span.bottom - span.top)), windowTop)
    var target = span.top - topOnScreen
    if let word = focusWord {
      target = min(max(target, word.bottom - windowBottom), word.top - windowTop)
    }
    target = min(max(target.rounded(), 0), host.maxScroll)
    focusScrollTarget = target
    applyFocusLift(scroll: target, animated: animated)
    host.animateOffset(to: target, duration: animated ? (fast ? 0.18 : 0.38) : 0)
  }

  // With the span at `scroll`: lifts the content (a transform, so the scroll
  // stays put and comes back when the panel goes) just far enough for the span
  // to end above the open panel, without its first line leaving the window —
  // and always far enough for a tapped word to show above the panel. Then sets
  // the range the reader can drag a span through when it is taller than the
  // window: from its top at the window's top to its end at the window's
  // bottom. Swipes at either end of that range step the beam.
  private func applyFocusLift(scroll: CGFloat, animated: Bool) {
    guard mode == .focus, let span = focusSpanExtent() else {
      host.setLift(0, animated: animated)
      host.focusSpanBounds = nil
      return
    }
    let windowTop = focusWindowTop
    let windowBottom = focusWindowBottom(withPanel: true)
    var lift: CGFloat = 0
    if focusPanelHeight > 0 {
      let topOnScreen = span.top - scroll
      lift = min(max(topOnScreen + (span.bottom - span.top) - windowBottom, 0), max(0, topOnScreen - windowTop))
      if let word = focusWord {
        let low = word.bottom - scroll - windowBottom
        let high = word.top - scroll - windowTop
        lift = low <= high ? min(max(lift, low), high) : low
      }
    }
    host.setLift(lift, animated: animated)
    let topAligned = min(max((span.top - lift - windowTop).rounded(), 0), host.maxScroll)
    let bottomAligned = min(max((span.bottom - lift - windowBottom).rounded(), 0), host.maxScroll)
    host.focusSpanBounds = bottomAligned > topAligned ? topAligned...bottomAligned : nil
  }

  // The window changed (the controls came or went): same scroll, new lift and
  // drag range.
  private func refreshFocusWindow() {
    guard mode == .focus, !focusSentences.isEmpty else { return }
    applyFocusLift(scroll: currentFocusScroll, animated: true)
  }

  // What of a selection must stay in view: all of it when it fits above the
  // panel, else its first line.
  private func focusSelectionExtent(_ ranges: [ReaderSourceRange]) -> (top: CGFloat, bottom: CGFloat)? {
    guard mode == .focus, let first = ranges.first, let last = ranges.last,
          let top = focusTextExtent(blockId: first.blockId, range: NSRange(location: first.range.location, length: 1))
    else { return nil }
    let bottom = focusTextExtent(blockId: last.blockId, range: NSRange(location: max(last.range.location, NSMaxRange(last.range) - 1), length: 1))?.bottom ?? top.bottom
    let room = focusWindowBottom(withPanel: true) - focusWindowTop
    return (top.top, bottom - top.top <= room ? bottom : top.bottom)
  }

  // Focus mode: a word or held text whose panel is coming up (or is up) stays
  // in view above it. So does one on a page that moves up for the panel.
  private func keepFocusSelectionInView(_ ranges: [ReaderSourceRange]) {
    if focusPanelHeight > 0 { liftPages() }
    guard let extent = focusSelectionExtent(ranges) else { return }
    focusWord = extent
    if focusPanelHeight > 0 { applyFocusLift(scroll: currentFocusScroll, animated: true) }
  }

  // `jump` marks a move the reader made by hand (a swipe, a tap on another
  // sentence): listen mode follows it even backwards, where it otherwise takes
  // an earlier sentence for a late event from before the screen went off.
  private func focusTo(_ index: Int, animated: Bool, fast: Bool, jump: Bool = false) {
    closeExposure()
    focusIndex = clampFocusIndex(index)
    setBeam(animated: animated, fast: fast)
    anchorFocus(animated: animated, fast: fast)
    var payload = focusStatePayload(focusIndex, withNext: true)
    if jump { payload["jump"] = true }
    onFocusSentenceChange(payload)
    dispatchFocusPageChange()
    openFocusExposure()
  }

  // One beam step; the result is focusNav's return value. `byReader`: the
  // reader swiped (see focusTo), rather than listen mode stepping.
  func moveFocus(_ direction: Int, byReader: Bool = false) -> [String: Any] {
    if pagedFocusActive { return movePagedFocus(direction, byReader: byReader) }
    guard mode == .focus, !focusSentences.isEmpty else { return ["moved": false] }
    let next = direction > 0 ? focusNextStart(focusIndex) : (focusIndex > 0 ? focusUnitStart(focusIndex - 1) : -1)
    if next < 0 {
      onChapterStart([:])
      return ["moved": false, "atStart": true]
    }
    if next > focusMaxIndex {
      onChapterEnd([:])
      return ["moved": false, "atEnd": true]
    }
    let now = CACurrentMediaTime()
    let fast = now - lastFocusMoveAt < 0.45
    lastFocusMoveAt = now
    clearSelection(fromTap: false, force: focusPanelHeight > 0)
    focusWord = nil
    focusTo(next, animated: true, fast: fast, jump: byReader)
    var payload = focusStatePayload(focusIndex, withNext: true)
    payload["moved"] = true
    return payload
  }

  func focusNav(_ direction: String) -> [String: Any] {
    switch direction {
    case "next": return moveFocus(1)
    case "prev", "previous": return moveFocus(-1)
    default: return ["moved": false]
    }
  }

  // { index, count, total, text, levelWords, segments, next }
  private func focusStatePayload(_ index: Int, withNext: Bool) -> [String: Any] {
    var payload: [String: Any] = ["index": index, "count": max(1, focusSpanEnd(index) - index), "total": focusSentences.count]
    guard let page = pages[safe: currentPage], !focusSentences.isEmpty else { return payload }
    let upper = focusSpanEnd(index)
    guard index < upper else { return payload }
    var texts: [String] = []
    var segments: [[String: Any]] = []
    var levelWords: [[String: Any]] = []
    var at = 0
    for sentence in focusSentences[index..<upper] {
      let layout = page.items[sentence.itemIndex].layout
      let text = layout.text.substring(with: sentence.range)
      texts.append(text)
      segments.append(["blockId": sentence.blockId, "start": sentence.range.location, "end": NSMaxRange(sentence.range), "at": at])
      at += (text as NSString).length + 1
      let words = page.highlights.level
        .filter { $0.blockId == sentence.blockId && !$0.annotationOnly
          && $0.range.location >= sentence.range.location && NSMaxRange($0.range) <= NSMaxRange(sentence.range) }
        .sorted { $0.range.location < $1.range.location }
      for word in words {
        var entry: [String: Any] = [
          "text": collapseSpaces(layout.text.substring(with: word.range)),
          "blockId": word.blockId,
          "sourceStartOffset": word.range.location,
          "sourceEndOffset": NSMaxRange(word.range),
        ]
        if let gloss = word.gloss { entry["gloss"] = gloss }
        if let pinyin = word.pinyin { entry["pinyin"] = pinyin }
        levelWords.append(entry)
      }
    }
    payload["text"] = texts.joined(separator: " ")
    payload["levelWords"] = levelWords
    payload["segments"] = segments
    if withNext {
      let nextIndex = focusNextStart(index)
      if nextIndex <= focusMaxIndex {
        var next = focusStatePayload(nextIndex, withNext: false)
        next["moved"] = true
        payload["next"] = next
      } else {
        payload["next"] = ["moved": false, "atEnd": true]
      }
    }
    return payload
  }

  private func dispatchFocusPageChange() {
    guard let page = pages[safe: currentPage] else { return }
    onPageChange([
      "page": focusIndex,
      "total": max(1, focusSentences.count),
      "globalPage": currentPage,
      "globalTotal": pages.count,
      "href": pageHref(page),
      "firstBlockId": focusSentences[safe: focusIndex]?.blockId ?? page.firstBlockId,
      "anchorBlockId": focusSentences[safe: focusIndex]?.blockId ?? "",
      "anchorOffset": focusSentences[safe: focusIndex]?.range.location ?? 0,
      "savedHighlights": page.highlights.savedContexts,
      "spineIndex": page.spineIndex,
    ])
  }

  private func openFocusExposure() {
    guard mode == .focus, let page = pages[safe: currentPage], !focusSentences.isEmpty else { return }
    let index = focusIndex
    let upper = focusSpanEnd(index)
    guard index < upper else { return }
    let span = Array(focusSentences[index..<upper])
    openExposure(key: "focus:\(page.spineIndex):\(index):\(focusSpanCount)") {
      var terms: [String] = []
      var saved: [String] = []
      var chars = 0
      for sentence in span {
        for term in gradedTerms(in: page.highlights, blockId: sentence.blockId, within: sentence.range) where !terms.contains(term) {
          terms.append(term)
        }
        for term in savedTerms(in: page.highlights, blockId: sentence.blockId, within: sentence.range) where !saved.contains(term) {
          saved.append(term)
        }
        chars += sentence.range.length
      }
      return (terms, saved, chars)
    }
  }

  private func focusSpanCountChanged(from old: Int) {
    guard mode == .focus, !focusSentences.isEmpty, min(max(old, 1), 5) != focusSpanCount else { return }
    focusIndex = clampFocusIndex(focusIndex)
    setBeam(animated: true, fast: false)
    anchorFocus(animated: true, fast: false)
    onFocusSentenceChange(focusStatePayload(focusIndex, withNext: true))
  }

  // Fallback stepping for JS without focusNav: the first value is the mount value.
  private func focusNavTokenChanged(from old: String) {
    guard focusNavToken != old else { return }
    guard focusNavTokenSeen else {
      focusNavTokenSeen = true
      return
    }
    let prefix = focusNavToken.split(separator: ":").first.map(String.init) ?? ""
    if prefix == "next" { _ = moveFocus(1) } else if prefix == "prev" || prefix == "previous" { _ = moveFocus(-1) }
  }

  private func focusPanelChanged(from old: Double) {
    guard focusPanelHeight != old else { return }
    liftPages()
    if mode == .focus && !focusSentences.isEmpty {
      // The span stays where it is (a long one where the reader scrolled it);
      // only the lift changes, to clear the panel and keep the tapped word in view.
      applyFocusLift(scroll: currentFocusScroll, animated: true)
    } else {
      host.setLift(0, animated: true)
    }
  }

  // MARK: - Listening in paged mode

  private var pagedFocusActive: Bool { pagedFocus && mode == .paged }

  private func sliceRange(_ item: ReaderPageItem) -> NSRange {
    guard !item.lineRange.isEmpty else { return NSRange(location: 0, length: 0) }
    let lines = item.layout.lines
    let start = lines[item.lineRange.lowerBound].range.location
    return NSRange(location: start, length: NSMaxRange(lines[item.lineRange.upperBound - 1].range) - start)
  }

  private func pagedFocusChanged() {
    if pagedFocusActive {
      refreshPagedFocus()
    } else {
      pagedSentences = []
      pagedSpine = nil
      marks.listenSentence = nil
      marks.spokenRange = nil
      pushMarks()
    }
  }

  // Each sentence of the chapter on screen, on the page where it starts.
  private func buildPagedSentences(spine: Int) -> [PagedSentence] {
    var result: [PagedSentence] = []
    var seen = Set<String>()
    for (index, page) in pages.enumerated() where page.spineIndex == spine {
      for item in page.items where item.layout.imageFrame == nil && !item.lineRange.isEmpty {
        let slice = sliceRange(item)
        for sentence in item.layout.sentences where sentence.length > 0 && NSLocationInRange(sentence.location, slice) {
          guard seen.insert("\(item.layout.block.id):\(sentence.location)").inserted else { continue }
          result.append(PagedSentence(blockId: item.layout.block.id, range: sentence, page: index, layout: item.layout))
        }
      }
    }
    return result
  }

  // After a layout, a chapter change or turning listening on: keep the
  // sentence being read, else start from the page on screen.
  private func refreshPagedFocus() {
    guard pagedFocusActive, let page = pages[safe: currentPage] else { return }
    let previous = pagedSentences[safe: pagedIndex]
    let sameChapter = pagedSpine == page.spineIndex
    pagedSpine = page.spineIndex
    pagedSentences = buildPagedSentences(spine: page.spineIndex)
    // With a page per sentence, the page says which one it is.
    if sameChapter, !bySentence, let previous,
       let kept = pagedSentences.firstIndex(where: { $0.blockId == previous.blockId && $0.range.location == previous.range.location }) {
      pagedIndex = kept
      lightPagedSentence()
      return
    }
    pagedIndex = pagedSentenceIndexForCurrentPage()
    lightPagedSentence()
    if !sameChapter || bySentence { onFocusSentenceChange(pagedFocusPayload(pagedIndex, withNext: true)) }
  }

  private func pagedSentenceIndexForCurrentPage() -> Int {
    pagedSentences.firstIndex { $0.page == currentPage }
      ?? pagedSentences.lastIndex { $0.page < currentPage }
      ?? 0
  }

  private func jumpPagedFocusToCurrentPage() {
    guard !pagedSentences.isEmpty else { return }
    pagedIndex = pagedSentenceIndexForCurrentPage()
    lightPagedSentence()
    var payload = pagedFocusPayload(pagedIndex, withNext: true)
    payload["jump"] = true
    onFocusSentenceChange(payload)
  }

  // Listening steps a sentence at a time. Where pages hold a sentence each, a
  // step is a page: one that runs on into the next paragraph shares its page
  // with the one that ends it, and the two go together.
  private func pagedSpanEnd(_ start: Int) -> Int {
    guard bySentence, let page = pagedSentences[safe: start]?.page else {
      return min(start + focusSpanCount, pagedSentences.count)
    }
    return pagedSentences[start...].firstIndex { $0.page != page } ?? pagedSentences.count
  }

  private func pagedStep(from index: Int, _ direction: Int) -> Int {
    guard bySentence else { return index + direction }
    if direction > 0 { return pagedSpanEnd(index) }
    guard let before = pagedSentences[safe: index - 1] else { return -1 }
    return pagedSentences.firstIndex { $0.page == before.page } ?? index - 1
  }

  private var pagedMaxIndex: Int { max(0, pagedSentences.count - (bySentence ? 1 : focusSpanCount)) }

  private func pagedSpan(_ index: Int) -> ArraySlice<PagedSentence> {
    let upper = pagedSpanEnd(index)
    return index < upper ? pagedSentences[index..<upper] : []
  }

  private func lightPagedSentence() {
    guard let spine = pagedSpine, !bySentence else { return }
    marks.listenSentence = (spine, pagedSpan(pagedIndex).map { ReaderSourceRange(blockId: $0.blockId, range: $0.range) })
    pushMarks()
  }

  private func movePagedFocus(_ direction: Int, byReader: Bool = false) -> [String: Any] {
    guard !pagedSentences.isEmpty else { return ["moved": false] }
    let next = pagedStep(from: pagedIndex, direction)
    if next < 0 {
      onChapterStart([:])
      return ["moved": false, "atStart": true]
    }
    if next > pagedMaxIndex {
      onChapterEnd([:])
      return ["moved": false, "atEnd": true]
    }
    clearSelection(fromTap: false)
    pagedIndex = next
    lightPagedSentence()
    let target = pagedSentences[next].page
    if target != currentPage && !collectionView.isDragging && !collectionView.isDecelerating {
      turnPage(to: target)
    }
    let payload = pagedFocusPayload(pagedIndex, withNext: true)
    var event = payload
    if byReader { event["jump"] = true }
    onFocusSentenceChange(event)
    var result = payload
    result["moved"] = true
    return result
  }

  // A programmatic page turn (listening): animated, sends the page event.
  private func turnPage(to index: Int) {
    guard pagerLength > 0, pages.indices.contains(index) else { return }
    currentPage = index
    collectionView.setContentOffset(pagerPoint(index), animated: true)
    emitPageChange()
  }

  // Same keys as the focus-mode payload; offsets are into whole blocks.
  private func pagedFocusPayload(_ index: Int, withNext: Bool) -> [String: Any] {
    var payload: [String: Any] = ["index": index, "count": focusSpanCount, "total": pagedSentences.count]
    let span = pagedSpan(index)
    guard !span.isEmpty, let spine = pagedSpine else { return payload }
    var texts: [String] = []
    var segments: [[String: Any]] = []
    var levelWords: [[String: Any]] = []
    var seenWords = Set<String>()
    var at = 0
    for sentence in span {
      let text = sentence.layout.text.substring(with: sentence.range)
      texts.append(text)
      segments.append(["blockId": sentence.blockId, "start": sentence.range.location, "end": NSMaxRange(sentence.range), "at": at])
      at += (text as NSString).length + 1
      for page in pages where page.spineIndex == spine {
        let words = page.highlights.level
          .filter { $0.blockId == sentence.blockId && !$0.annotationOnly
            && $0.range.location >= sentence.range.location && NSMaxRange($0.range) <= NSMaxRange(sentence.range) }
        for word in words where seenWords.insert("\(word.blockId):\(word.range.location)").inserted {
          var entry: [String: Any] = [
            "text": collapseSpaces(sentence.layout.text.substring(with: word.range)),
            "blockId": word.blockId,
            "sourceStartOffset": word.range.location,
            "sourceEndOffset": NSMaxRange(word.range),
          ]
          if let gloss = word.gloss { entry["gloss"] = gloss }
          if let pinyin = word.pinyin { entry["pinyin"] = pinyin }
          levelWords.append(entry)
        }
      }
    }
    levelWords.sort { (($0["sourceStartOffset"] as? Int) ?? 0) < (($1["sourceStartOffset"] as? Int) ?? 0) }
    payload["text"] = texts.joined(separator: " ")
    payload["levelWords"] = levelWords
    payload["segments"] = segments
    if withNext {
      let following = pagedStep(from: index, 1)
      if following <= pagedMaxIndex {
        var next = pagedFocusPayload(following, withNext: false)
        next["moved"] = true
        payload["next"] = next
      } else {
        payload["next"] = ["moved": false, "atEnd": true]
      }
    }
    return payload
  }

  // MARK: - Selection

  // Where gestures are hit-tested: the current page in paged mode, the
  // chapter's content (through the probe) in the vertical modes.
  private var surface: (view: ReaderPageView, space: UIView)? {
    if isVertical { return host.page == nil ? nil : (host.probe, host.contentView) }
    guard let view = currentPageView else { return nil }
    return (view, view)
  }

  private var currentPageView: ReaderPageView? {
    collectionView.visibleCells
      .compactMap { $0 as? ReaderPageCell }
      .first { collectionView.indexPath(for: $0)?.item == currentPage }?
      .pageView
  }

  private func setSelection(_ next: ReaderSelection?) {
    selection = next
    dressing += 1
    for cell in collectionView.visibleCells {
      (cell as? ReaderPageCell)?.pageView.selection = next
    }
    host.selection = next
  }

  // Clear any selection. `fromTap` marks clears the reader's own taps caused
  // (JS brings its header back for those); `force` sends the event even with
  // nothing selected.
  private func clearSelection(fromTap: Bool, force: Bool = false) {
    let had = selection != nil
    setSelection(nil)
    selectionAnchor = nil
    if had || force { onSelectionCleared(fromTap ? ["fromTap": true] : [:]) }
  }

  func setSpokenWord(_ word: [String: Any]) {
    guard
      let blockId = word["blockId"] as? String,
      let start = intValue(word["sourceStartOffset"]),
      let end = intValue(word["sourceEndOffset"]),
      end > start,
      let page = pages[safe: currentPage]
    else {
      setSelection(nil)
      return
    }
    setSelection(ReaderSelection(
      kind: .word, spineIndex: page.spineIndex,
      ranges: [ReaderSourceRange(blockId: blockId, range: NSRange(location: start, length: end - start))]
    ))
  }

  // Listen mode: wash the word the voice is reading (offsets into the whole block).
  func setSpokenRange(_ raw: [String: Any]) {
    if let blockId = raw["blockId"] as? String, let start = intValue(raw["start"]), let end = intValue(raw["end"]), end > start,
       let page = pages[safe: currentPage] {
      marks.spokenRange = (page.spineIndex, ReaderSourceRange(blockId: blockId, range: NSRange(location: start, length: end - start)))
      // Listening in pages: follow the voice onto the next page.
      if pagedFocusActive, !collectionView.isDragging, !collectionView.isDecelerating,
         let target = pages.indices.first(where: { index in
           pages[index].spineIndex == page.spineIndex && pages[index].items.contains {
             $0.layout.block.id == blockId && NSLocationInRange(start, sliceRange($0))
           }
         }), target != currentPage {
        turnPage(to: target)
      }
    } else {
      marks.spokenRange = nil
    }
    if isVertical {
      // A layer under the text: a word every few hundred ms mustn't redraw it.
      host.setSpokenRects(marks.spokenRange.map { host.probe.spokenRects($0.range) } ?? [])
      return
    }
    pushMarks()
  }

  private func placement(for rect: CGRect, in surface: (view: ReaderPageView, space: UIView)) -> String {
    if mode == .focus { return "bottom" }
    if isVertical { return rect.midY - host.offset >= host.viewportHeight / 2 ? "top" : "bottom" }
    return rect.midY >= surface.view.bounds.height / 2 ? "top" : "bottom"
  }

  private func selectWord(_ hit: ReaderWordHit, page: ReaderPage, surface: (view: ReaderPageView, space: UIView)) {
    let layout = hit.item.layout
    setSelection(ReaderSelection(kind: .word, spineIndex: page.spineIndex, ranges: [ReaderSourceRange(blockId: layout.block.id, range: hit.range)]))
    setContextSentence(spine: page.spineIndex, layout: layout, around: hit.range)
    let sliceStart = hit.item.sourceStartOffset
    var payload: [String: Any] = [
      "text": collapseSpaces(layout.text.substring(with: hit.range)),
      "placement": placement(for: hit.rect, in: surface),
      "pageIndex": currentPage,
      "blockId": layout.block.id,
      "sourceStartOffset": hit.range.location,
      "sourceEndOffset": NSMaxRange(hit.range),
      "localStartOffset": hit.range.location - sliceStart,
      "localEndOffset": NSMaxRange(hit.range) - sliceStart,
      "sentence": sentence(in: layout.text, sentences: layout.sentences, containing: hit.range.location),
      "spineIndex": page.spineIndex,
      "tapOffset": hit.tapOffset,
      // Where the word sits in its sentence, give or take the trimming of
      // "sentence": tells two of the same word in one sentence apart.
      "sentenceOffset": max(0, hit.range.location - sentenceBounds(layout, start: hit.range.location, end: NSMaxRange(hit.range)).location),
    ]
    if let word = hit.phraseWord, !word.isEmpty { payload["phraseWord"] = word }
    keepFocusSelectionInView([ReaderSourceRange(blockId: layout.block.id, range: hit.range)])
    revealWord = mode == .focus ? nil : (hit.rect.minY, hit.rect.maxY)
    revealTappedWord()
    onWordSelected(payload)
  }

  // MARK: - The tapped word above the panel (scroll and paged modes)
  //
  // The page slides up, as a transform, just far enough for the word to end
  // above the lookup panel, and never so far that the word goes under the
  // header. It only ever moves when it has to: another word that is already in
  // the clear, or a panel that gets shorter, leaves it where it is. When the
  // panel goes, a page goes back down; scroll mode takes the slide over as its
  // scroll position instead, so the text stays under the reader's eye (and
  // under the finger, when a drag is what closed the panel).

  func setLookupPanelHeight(_ height: Double) {
    lookupPanelHeight = CGFloat(max(0, height))
    if lookupPanelHeight > 0 { revealTappedWord() } else { endWordReveal() }
  }

  private func revealTappedWord() {
    guard let word = revealWord, mode != .focus, lookupPanelHeight > 0, bounds.height > 0 else { return }
    // Pages that turn upward make their own room for the panel (liftPages).
    if mode == .paged && upright { return }
    let scrolls = mode == .continuous
    let scroll = scrolls ? host.offset : 0
    // A paged view starts below the header already.
    let windowTop = scrolls ? focusWindowTop : focusBottomMargin
    let windowBottom = bounds.height - lookupPanelHeight - wordRevealMargin
    let most = max(0, word.top - scroll - windowTop)
    let lift = min(max(wordRevealLift, word.bottom - scroll - windowBottom), most)
    guard lift != wordRevealLift else { return }
    wordRevealLift = lift
    if scrolls {
      host.setLift(lift, animated: !reduceMotion)
    } else {
      slidePages(to: lift, animated: !reduceMotion)
    }
  }

  private func endWordReveal() {
    revealWord = nil
    guard wordRevealLift != 0 else { return }
    wordRevealLift = 0
    switch mode {
    case .continuous: host.takeLiftIntoOffset(animated: !reduceMotion)
    case .paged: slidePages(to: 0, animated: !reduceMotion)
    case .focus: break
    }
  }

  private func slidePages(to lift: CGFloat, animated: Bool) {
    pageSlideAnimator?.stopAnimation(true)
    pageSlideAnimator = nil
    let apply = { self.collectionView.transform = CGAffineTransform(translationX: 0, y: -lift) }
    guard animated else {
      apply()
      return
    }
    let animator = UIViewPropertyAnimator(
      duration: 0.45,
      timingParameters: UICubicTimingParameters(controlPoint1: CGPoint(x: 0.22, y: 0.61), controlPoint2: CGPoint(x: 0.36, y: 1))
    )
    animator.addAnimations(apply)
    animator.startAnimation()
    pageSlideAnimator = animator
  }

  @objc private func handleTap(_ recognizer: UITapGestureRecognizer) {
    guard let surface, let page = surface.view.page else { return }
    let point = recognizer.location(in: surface.space)
    if let noteId = surface.view.noteIconHit(at: point) {
      let place = recognizer.location(in: nil)
      onHighlightNotePress(["id": noteId, "box": ["x": place.x, "y": place.y - 8, "width": 1, "height": 16]])
      return
    }
    if mode == .focus {
      handleFocusTap(at: point, page: page, surface: surface)
      return
    }
    if selection != nil {
      if surface.view.selectionContains(point) {
        // A second tap on the word whose panel is open: saves it.
        if selection?.kind == .word, let hit = surface.view.wordHit(at: point) {
          let text = collapseSpaces(hit.item.layout.text.substring(with: hit.range))
          if !text.isEmpty { onWordSelected(["text": text, "again": true]) }
        }
        return
      }
      // Tapping another word looks it up straight away.
      if let hit = surface.view.wordHit(at: point) {
        selectWord(hit, page: page, surface: surface)
      } else {
        clearSelection(fromTap: true, force: true)
        fadeContextSentence()
      }
      return
    }
    guard let hit = surface.view.wordHit(at: point) else {
      onSelectionCleared(["fromTap": true])
      fadeContextSentence()
      return
    }
    selectWord(hit, page: page, surface: surface)
  }

  private func isInLitSpan(_ blockId: String, _ offset: Int) -> Bool {
    spanRanges(focusIndex).contains { $0.blockId == blockId && NSLocationInRange(offset, $0.range) }
  }

  // Focus taps: with the panel open a word is looked up without moving the
  // beam; otherwise the beam moves to the tapped sentence.
  private func handleFocusTap(at point: CGPoint, page: ReaderPage, surface: (view: ReaderPageView, space: UIView)) {
    var hit = surface.view.wordHit(at: point)
    if focusTapsInSpanOnly, let found = hit, !isInLitSpan(found.item.layout.block.id, found.range.location) { hit = nil }
    if focusPanelHeight > 0 {
      // A second tap on the word whose panel is open: saves it, as outside
      // focus mode.
      if selection?.kind == .word, surface.view.selectionContains(point) {
        if let found = surface.view.wordHit(at: point) {
          let text = collapseSpaces(found.item.layout.text.substring(with: found.range))
          if !text.isEmpty { onWordSelected(["text": text, "again": true]) }
        }
        return
      }
      if let hit {
        selectWord(hit, page: page, surface: surface)
      } else {
        clearSelection(fromTap: true, force: true)
      }
      return
    }
    if let hit {
      let blockId = hit.item.layout.block.id
      focusWord = focusTextExtent(blockId: blockId, range: hit.range)
      // A tap inside the lit sentence leaves it where the reader has it (a long
      // one may be scrolled to its end); only another sentence is moved to.
      if let index = focusSentenceIndex(blockId: blockId, offset: hit.range.location),
         !(focusIndex..<focusSpanEnd(focusIndex)).contains(index) {
        focusTo(index, animated: true, fast: false, jump: true)
      }
      selectWord(hit, page: page, surface: surface)
      return
    }
    focusWord = nil
    if let position = surface.view.textPosition(at: point, allowClosest: false),
       let item = page.items[safe: position.itemIndex],
       !focusTapsInSpanOnly || isInLitSpan(item.layout.block.id, position.offset),
       let index = focusSentenceIndex(blockId: item.layout.block.id, offset: position.offset),
       !(focusIndex..<focusSpanEnd(focusIndex)).contains(index) {
      focusTo(index, animated: true, fast: false, jump: true)
    }
    onSelectionCleared(["fromTap": true])
  }

  // MARK: - Text selection

  private func blockLayout(_ blockId: String, spine: Int) -> ReaderBlockLayout? {
    for page in pages where page.spineIndex == spine {
      if let item = page.items.first(where: { $0.layout.block.id == blockId }) { return item.layout }
    }
    return nil
  }

  // The sentence around [start, end) of a block, in source offsets.
  private func sentenceBounds(_ layout: ReaderBlockLayout, start: Int, end: Int) -> NSRange {
    // A sentence that starts right where the previous one ends (no space, as
    // in Chinese) owns that offset; the previous one only takes it as its end
    // when no sentence starts there.
    let match = layout.sentences.first(where: { $0.length > 0 && start >= $0.location && start < NSMaxRange($0) })
      ?? layout.sentences.first(where: { $0.length > 0 && start == NSMaxRange($0) })
    if let match {
      return match
    }
    let text = layout.text
    let boundaries: Set<unichar> = Set(".!?。！？\n".utf16)
    var lower = start
    while lower > 0 && !boundaries.contains(text.character(at: lower - 1)) { lower -= 1 }
    var upper = max(end, lower)
    while upper < text.length && !boundaries.contains(text.character(at: upper)) { upper += 1 }
    if upper < text.length && text.character(at: upper) != 0x0A { upper += 1 }
    return NSRange(location: lower, length: upper - lower)
  }

  private func before(_ a: ReaderTextPosition, _ b: ReaderTextPosition) -> Bool {
    (a.itemIndex, a.offset) < (b.itemIndex, b.offset)
  }

  // Selection from `fixed` to `focus` snapped to word edges (either order);
  // a light tick each time it reaches a new word.
  private func selectBetween(_ fixedStart: ReaderTextPosition, _ fixedEnd: ReaderTextPosition, focus: ReaderTextPosition,
                             view: ReaderPageView, page: ReaderPage) {
    let ranges: [ReaderSourceRange]
    let edge: ReaderTextPosition
    if before(focus, fixedStart) {
      edge = view.snapped(focus, asEnd: false)
      ranges = view.sourceRanges(from: edge, to: fixedEnd)
    } else if before(fixedEnd, focus) {
      edge = view.snapped(focus, asEnd: true)
      ranges = view.sourceRanges(from: fixedStart, to: edge)
    } else {
      edge = fixedEnd
      ranges = view.sourceRanges(from: fixedStart, to: fixedEnd)
    }
    guard !ranges.isEmpty else { return }
    if lastSelectionEdge.map({ $0 != (edge.itemIndex, edge.offset) }) ?? true {
      if lastSelectionEdge != nil { selectionHaptic.selectionChanged() }
      lastSelectionEdge = (edge.itemIndex, edge.offset)
    }
    setSelection(ReaderSelection(kind: .text, spineIndex: page.spineIndex, ranges: ranges))
  }

  private func setScrollingEnabled(_ enabled: Bool) {
    collectionView.isScrollEnabled = enabled
    if mode == .continuous { host.scrollView.isScrollEnabled = enabled }
  }

  // A long press selects the word under the finger; moving the finger then
  // extends it word by word, and releasing sends onTextSelected.
  @objc private func handleLongPress(_ recognizer: UILongPressGestureRecognizer) {
    guard let surface, let page = surface.view.page else { return }
    let view = surface.view
    let point = recognizer.location(in: surface.space)
    switch recognizer.state {
    case .began:
      guard let hit = view.wordHit(at: point),
            let itemIndex = page.items.firstIndex(where: { $0.layout === hit.item.layout && NSLocationInRange(hit.range.location, view.sliceRange(of: $0)) })
      else { return }
      // A word in a highlight takes the whole highlight, to recolour it, take
      // it away or open its note.
      let blockId = hit.item.layout.block.id
      let held = view.userHighlight(blockId: blockId, over: hit.range)?.range.range ?? hit.range
      let here = NSIntersectionRange(held, view.sliceRange(of: page.items[itemIndex]))
      selectionAnchor = (
        ReaderTextPosition(itemIndex: itemIndex, offset: here.location),
        ReaderTextPosition(itemIndex: itemIndex, offset: NSMaxRange(here))
      )
      selectionDragStarted = false
      lastSelectionEdge = nil
      longPressStart = point
      selectionHaptic.prepare()
      setScrollingEnabled(false)
      holdHaptic.impactOccurred()
      setSelection(ReaderSelection(kind: .text, spineIndex: page.spineIndex, ranges: [ReaderSourceRange(blockId: blockId, range: held)]))
      selectionDragChanged(true)
      moveLoupe(to: recognizer.location(in: self))
    case .changed:
      guard let anchor = selectionAnchor else { return }
      moveLoupe(to: recognizer.location(in: self))
      if !selectionDragStarted {
        guard abs(point.x - longPressStart.x) >= 8 || abs(point.y - longPressStart.y) >= 8 else { return }
        selectionDragStarted = true
      }
      guard let focus = view.textPosition(at: point, allowClosest: true) else { return }
      selectBetween(anchor.start, anchor.end, focus: focus, view: view, page: page)
    case .ended:
      finishTextSelection()
    case .cancelled, .failed:
      if selectionAnchor != nil { setSelection(nil) }
      selectionAnchor = nil
      setScrollingEnabled(true)
      selectionDragChanged(false)
    default:
      break
    }
  }

  @objc private func handleHandlePan(_ recognizer: UIPanGestureRecognizer) {
    guard let surface, let page = surface.view.page else { return }
    let view = surface.view
    let point = recognizer.location(in: surface.space)
    switch recognizer.state {
    case .began:
      let down = convert(gate.touchDown, to: surface.space)
      guard let handle = view.handleHit(at: down), let endpoints = view.selectionEndpoints(),
            let handlePoint = view.handlePoint(handle) else { return }
      draggedHandle = handle
      handleFixedEnd = handle == .start ? endpoints.end : endpoints.start
      // Keep the finger's offset from the handle, so the text under the
      // handle (not under the finger) follows.
      handleGrabOffset = CGPoint(x: handlePoint.x - down.x, y: handlePoint.y - down.y)
      handleDragOriginal = selection
      lastSelectionEdge = nil
      selectionHaptic.prepare()
      setScrollingEnabled(false)
      selectionDragChanged(true)
    case .changed:
      guard let fixed = handleFixedEnd else { return }
      moveLoupe(to: recognizer.location(in: self))
      let target = CGPoint(x: point.x + handleGrabOffset.x, y: point.y + handleGrabOffset.y)
      guard let focus = view.textPosition(at: target, allowClosest: true) else { return }
      selectBetween(fixed, fixed, focus: focus, view: view, page: page)
    case .ended:
      draggedHandle = nil
      handleFixedEnd = nil
      handleDragOriginal = nil
      finishTextSelection()
    case .cancelled, .failed:
      setSelection(handleDragOriginal)
      draggedHandle = nil
      handleFixedEnd = nil
      handleDragOriginal = nil
      setScrollingEnabled(true)
      selectionDragChanged(false)
    default:
      break
    }
  }

  private func moveLoupe(to point: CGPoint) {
    guard #available(iOS 17.0, *) else { return }
    if let session = loupe as? UITextLoupeSession {
      session.move(to: point, withCaretRect: .null, trackingCaret: false)
    } else {
      loupe = UITextLoupeSession.begin(at: point, fromSelectionWidgetView: nil, in: self)
    }
  }

  // The menu steps aside while the selection is being changed, and comes back
  // where it ended up.
  private func selectionDragChanged(_ active: Bool) {
    if !active, #available(iOS 17.0, *) {
      (loupe as? UITextLoupeSession)?.invalidate()
      loupe = nil
    }
    var event: [String: Any] = ["active": active]
    if !active, let box = selectionBox() { event["box"] = box }
    onSelectionDrag(event)
  }

  // The selection's box in the window, as JS measures it.
  private func selectionBox() -> [String: Any]? {
    guard let surface, let first = surface.view.textSelectionBoxes().first else { return nil }
    let union = surface.view.textSelectionBoxes().reduce(first) { $0.union($1) }
    let rect = surface.space.convert(union, to: nil)
    return ["x": rect.minX, "y": rect.minY, "width": rect.width, "height": rect.height]
  }

  private func finishTextSelection() {
    selectionAnchor = nil
    setScrollingEnabled(true)
    selectionDragChanged(false)
    guard let selection, selection.kind == .text, let payload = textSelectionPayload(selection) else {
      if selection != nil {
        setSelection(nil)
        onSelectionCleared(["fromTap": true])
      }
      return
    }
    fadeContextSentence()
    keepFocusSelectionInView(selection.ranges)
    // A highlight that comes now is one just made, even the book's first.
    userHighlightsArrived = true
    onTextSelected(payload)
  }

  // Ranges sorted in reading order: by where each block first appears, then offset.
  private func orderedRanges(_ selection: ReaderSelection) -> [ReaderSourceRange] {
    let order: (String) -> Int = { blockId in
      self.pages.firstIndex { $0.spineIndex == selection.spineIndex && $0.contains(blockId: blockId) } ?? Int.max
    }
    return selection.ranges.sorted { (order($0.blockId), $0.range.location) < (order($1.blockId), $1.range.location) }
  }

  // The sentence(s) covering [start, end) of a block, by punctuation scan.
  private func sentenceForOffsets(_ text: NSString, start: Int, end: Int) -> String {
    let boundaries: Set<unichar> = Set(".!?。！？\n".utf16)
    var lower = min(max(start, 0), text.length)
    var upper = min(max(end, lower), text.length)
    while lower > 0 && !boundaries.contains(text.character(at: lower - 1)) { lower -= 1 }
    while upper < text.length && !boundaries.contains(text.character(at: upper)) { upper += 1 }
    if upper < text.length && text.character(at: upper) != 0x0A { upper += 1 }
    let result = text.substring(with: NSRange(location: lower, length: upper - lower)).trimmingCharacters(in: .whitespacesAndNewlines)
    return result.isEmpty ? (text as String).trimmingCharacters(in: .whitespacesAndNewlines) : result
  }

  private func textSelectionPayload(_ selection: ReaderSelection) -> [String: Any]? {
    let ordered = orderedRanges(selection)
    var text = ""
    var lastBlock: String?
    var lastEnd = -1
    for part in ordered {
      guard let layout = blockLayout(part.blockId, spine: selection.spineIndex) else { continue }
      let range = NSIntersectionRange(part.range, NSRange(location: 0, length: layout.text.length))
      let contiguous = part.blockId == lastBlock && range.location <= lastEnd
      var piece = layout.text.substring(with: range)
      if !contiguous { piece = piece.trimmingCharacters(in: .whitespacesAndNewlines) }
      if !piece.isEmpty {
        if !text.isEmpty && !contiguous { text += "\n" }
        text += piece
      }
      lastBlock = part.blockId
      lastEnd = NSMaxRange(range)
    }
    text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }

    // One entry per page (paged) or chapter (vertical) the selection touches.
    var ranges: [[String: Any]] = []
    for part in ordered {
      for (index, page) in pages.enumerated() where page.spineIndex == selection.spineIndex {
        for item in page.items where item.layout.block.id == part.blockId && !item.lineRange.isEmpty {
          let lines = item.layout.lines
          let sliceStart = lines[item.lineRange.lowerBound].range.location
          let slice = NSRange(location: sliceStart, length: NSMaxRange(lines[item.lineRange.upperBound - 1].range) - sliceStart)
          let overlap = NSIntersectionRange(part.range, slice)
          guard overlap.length > 0 else { continue }
          ranges.append([
            "pageIndex": index,
            "blockId": part.blockId,
            "sourceStartOffset": overlap.location,
            "sourceEndOffset": NSMaxRange(overlap),
            "spineIndex": selection.spineIndex,
            "text": item.layout.text.substring(with: overlap),
          ])
        }
      }
    }
    var payload: [String: Any] = ["text": text, "placement": selectionPlacement(), "ranges": ranges]
    if let box = selectionBox() { payload["box"] = box }
    if let first = ranges.first {
      for key in ["pageIndex", "blockId", "sourceStartOffset", "spineIndex"] {
        payload[key] = first[key]
      }
      payload["sourceEndOffset"] = ranges.last?["sourceEndOffset"]
    }
    if let first = ordered.first, let layout = blockLayout(first.blockId, spine: selection.spineIndex) {
      let end = ordered.last { $0.blockId == first.blockId }.map { NSMaxRange($0.range) } ?? NSMaxRange(first.range)
      payload["sentence"] = sentenceForOffsets(layout.text, start: first.range.location, end: end)
    }
    return payload
  }

  private func selectionPlacement() -> String {
    guard let surface else { return "bottom" }
    let boxes = surface.view.selectionBoxes()
    let rect = boxes.isEmpty ? CGRect(origin: longPressStart, size: .zero) : boxes.dropFirst().reduce(boxes[0]) { $0.union($1) }
    return placement(for: rect, in: surface)
  }

  // Grow the text selection by one sentence: within its paragraph first
  // (which can reach onto the next page), else into the neighbouring
  // paragraph on this page. Re-sends onTextSelected.
  func extendSelection(_ direction: String) -> Bool {
    guard let selection, selection.kind == .text else { return false }
    let backward = direction == "prev" || direction == "previous"
    guard backward || direction == "next" else { return false }

    let blockIds = Set(selection.ranges.map(\.blockId))
    if blockIds.count == 1, let blockId = blockIds.first, let layout = blockLayout(blockId, spine: selection.spineIndex) {
      let start = selection.ranges.map(\.range.location).min() ?? 0
      let end = selection.ranges.map { NSMaxRange($0.range) }.max() ?? 0
      let spans = layout.sentences.filter { $0.length > 0 }
      let newStart = backward ? spans.last(where: { $0.location < start })?.location : start
      let newEnd = backward ? end : spans.first(where: { NSMaxRange($0) > end }).map { NSMaxRange($0) }
      if let newStart, let newEnd {
        publishExtended(ReaderSelection(kind: .text, spineIndex: selection.spineIndex,
          ranges: [ReaderSourceRange(blockId: blockId, range: NSRange(location: newStart, length: newEnd - newStart))]))
        return true
      }
    }

    guard let surface, let page = surface.view.page, let endpoints = surface.view.selectionEndpoints() else { return false }
    let view = surface.view
    let items = page.items
    if backward {
      for index in stride(from: endpoints.start.itemIndex - 1, through: 0, by: -1) {
        guard let last = items[index].layout.sentences.last(where: { $0.length > 0 }) else { continue }
        let from = ReaderTextPosition(itemIndex: index, offset: max(last.location, view.sliceRange(of: items[index]).location))
        publishExtended(ReaderSelection(kind: .text, spineIndex: page.spineIndex, ranges: view.sourceRanges(from: from, to: endpoints.end)))
        return true
      }
    } else {
      for index in (endpoints.end.itemIndex + 1)..<max(items.count, endpoints.end.itemIndex + 1) {
        guard let first = items[index].layout.sentences.first(where: { $0.length > 0 }) else { continue }
        let to = ReaderTextPosition(itemIndex: index, offset: min(NSMaxRange(first), NSMaxRange(view.sliceRange(of: items[index]))))
        publishExtended(ReaderSelection(kind: .text, spineIndex: page.spineIndex, ranges: view.sourceRanges(from: endpoints.start, to: to)))
        return true
      }
    }
    return false
  }

  private func publishExtended(_ next: ReaderSelection) {
    guard !next.ranges.isEmpty else { return }
    setSelection(next)
    keepFocusSelectionInView(next.ranges)
    if let payload = textSelectionPayload(next) { onTextSelected(payload) }
  }

  // MARK: - Paged events

  private func emitPageChange() {
    guard let page = pages[safe: currentPage] else { return }
    onPageChange([
      "page": page.chapterPageIndex,
      "total": page.chapterPageCount,
      "globalPage": currentPage,
      "globalTotal": pages.count,
      "href": pageHref(page),
      "firstBlockId": page.firstBlockId,
      "anchorBlockId": pagedAnchor(page)?.blockId ?? "",
      "anchorOffset": pagedAnchor(page)?.offset ?? 0,
      "savedHighlights": page.highlights.savedContexts,
      "spineIndex": page.spineIndex,
    ])
    openPagedExposure(page)
  }

  // The pager came to rest: send any edge swipe, then a chapter commit if the
  // page now showing belongs to another chapter.
  private func pagerDidSettle() {
    if pagerLength > 0 {
      currentPage = min(max(Int((pagerOffset / pagerLength).rounded()), 0), max(pages.count - 1, 0))
    }
    if pagedFocusActive {
      if pages[safe: currentPage]?.spineIndex != pagedSpine {
        refreshPagedFocus()
      } else if userTurnedPage {
        jumpPagedFocusToCurrentPage()
      }
    }
    userTurnedPage = false
    if let edge = pendingEdge {
      pendingEdge = nil
      reportReadingDirection(edge === onChapterEnd ? 1 : -1)
      edge([:])
    }
    commitChapterIfChanged()
    runPendingInstall()
  }

  private func commitChapterIfChanged() {
    guard let page = pages[safe: currentPage], page.spineIndex != committedSpineIndex else { return }
    let direction = committedSpineIndex.map { page.spineIndex > $0 ? "next" : "previous" } ?? "none"
    committedSpineIndex = page.spineIndex
    onChapterCommit([
      "spineIndex": page.spineIndex,
      "href": page.href,
      "path": page.path,
      "pageIndex": page.chapterPageIndex,
      "pagesInChapter": page.chapterPageCount,
      "firstBlockId": page.firstBlockId,
      "anchorBlockId": pagedAnchor(page)?.blockId ?? "",
      "anchorOffset": pagedAnchor(page)?.offset ?? 0,
      "direction": direction,
    ])
  }

  // MARK: - UICollectionView

  func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
    isVertical ? 0 : pages.count
  }

  func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
    let cell = collectionView.dequeueReusableCell(withReuseIdentifier: ReaderPageCell.reuseIdentifier, for: indexPath)
    if let cell = cell as? ReaderPageCell {
      cell.fit(room: sheetRoom)
      dress(cell)
      cell.pageView.contentOrigin = CGPoint(x: ReaderPageView.insets.left, y: ReaderPageView.insets.top)
      cell.pageView.page = pages[safe: indexPath.item]
    }
    return cell
  }

  private func dress(_ cell: ReaderPageCell) {
    cell.pageView.palette = palette
    cell.pageView.selection = selection
    cell.pageView.marks = marks
    cell.dressing = dressing
  }

  // A page coming into view mid-turn takes its place at once: the scroll event
  // that brought it in went out before it was there.
  func collectionView(_ collectionView: UICollectionView, willDisplay cell: UICollectionViewCell, forItemAt indexPath: IndexPath) {
    guard let cell = cell as? ReaderPageCell else { return }
    if cell.dressing != dressing { dress(cell) }
    guard pagerLength > 0 else { return }
    cell.fit(room: sheetRoom)
    cell.layoutIfNeeded()
    place(cell, position: CGFloat(indexPath.item) - pagerOffset / pagerLength)
  }

  func collectionView(_ collectionView: UICollectionView, layout: UICollectionViewLayout, sizeForItemAt indexPath: IndexPath) -> CGSize {
    collectionView.bounds.size
  }

  func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
    guard scrollView === collectionView else { return }
    dragStartPage = currentPage
    pendingEdge = nil
    lastPagerOffset = pagerOffset
    fitSheets()
    holdPage(at: scrollView.panGestureRecognizer.location(in: self))
    // Turning the page closes the lookup.
    clearSelection(fromTap: false)
    fadeContextSentence()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    guard scrollView === collectionView else { return }
    let offset = pagerOffset
    if scrollView.isDragging { trackReadingTravel(offset - lastPagerOffset) }
    lastPagerOffset = offset
    placeSheets()
    updateProgressThumb()
  }

  // Full screen only: a thin bar at the bottom showing the place in the
  // chapter; it follows the finger within a chapter and holds at the end
  // across a chapter boundary.
  private func updateProgressThumb() {
    guard fullscreen, mode == .paged, !bySentence, !pages.isEmpty else { return }
    guard pagerLength > 0 else { return }
    let position = pagerOffset / pagerLength
    let index = min(max(Int(floor(position)), 0), pages.count - 1)
    let page = pages[index]
    let count = page.chapterPageCount
    guard count > 1 else {
      progressThumb.hide()
      return
    }
    var chapterPosition = CGFloat(page.chapterPageIndex) + (position - CGFloat(index))
    // Dragging past the chapter's last page holds at the end.
    chapterPosition = min(max(chapterPosition, 0), CGFloat(count - 1))
    progressThumb.show(fraction: chapterPosition / CGFloat(count - 1), pageCount: count)
  }

  func scrollViewWillEndDragging(_ scrollView: UIScrollView, withVelocity velocity: CGPoint, targetContentOffset: UnsafeMutablePointer<CGPoint>) {
    guard scrollView === collectionView else { return }
    guard pagerLength > 0 else { return }
    let landing = upright ? targetContentOffset.pointee.y : targetContentOffset.pointee.x
    let target = min(max(Int((landing / pagerLength).rounded()), 0), max(pages.count - 1, 0))
    if target != currentPage {
      userTurnedPage = true
      // Any page turn leaves the held spot behind.
      stickyAnchor = nil
      reportReadingDirection(target > dragStartPage ? 1 : -1)
      currentPage = target
      emitPageChange()
      return
    }
    // A swipe past either end of the window asks JS for the next chapter.
    let moved = scrollView.panGestureRecognizer.translation(in: scrollView)
    let translation = upright ? moved.y : moved.x
    if target == dragStartPage {
      if target == pages.count - 1 && translation < -edgeSwipeSlop {
        pendingEdge = onChapterEnd
      } else if target == 0 && translation > edgeSwipeSlop {
        pendingEdge = onChapterStart
      }
    }
  }

  func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) {
    guard scrollView === collectionView else { return }
    pagerDidSettle()
  }

  func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
    guard scrollView === collectionView else { return }
    if !decelerate { pagerDidSettle() }
  }
}
