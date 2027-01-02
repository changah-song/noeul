import CoreText
import UIKit

// Part of a selection: a span of one block's text (source offsets). A
// sentence that runs onto the next page draws on both pages, since each page
// shows whatever part falls inside its own slices.
struct ReaderSourceRange: Equatable {
  let blockId: String
  let range: NSRange
}

// The tapped (or spoken) word's box, or a long-press text selection.
struct ReaderSelection {
  enum Kind { case word, text }
  let kind: Kind
  let spineIndex: Int
  let ranges: [ReaderSourceRange]
}

// A caret position on a page: which item, and the offset in its block's text.
struct ReaderTextPosition {
  let itemIndex: Int
  let offset: Int
}

enum ReaderSelectionHandle { case start, end }

// One line of a long-press selection's boxes, keyed by its place on the page.
fileprivate struct SelectionLineBox {
  let item: Int
  let line: Int
  let rect: CGRect
  var key: String { "\(item):\(line)" }
  var order: (Int, Int) { (item, line) }
}

struct ReaderWordHit {
  let item: ReaderPageItem
  // In the block's text.
  let range: NSRange
  // In page view coordinates.
  let rect: CGRect
  // Inside a marked phrase: the single word under the finger.
  let phraseWord: String?
  // The character under the finger, in the block's text. JS uses it to tell
  // a tap on a link from a tap on a word.
  let tapOffset: Int
}

// A highlight the reader made, by position. One just made is laid down like a
// pen's stroke from `laidAt`; one the notes list was asked to show stands out
// for a moment from `flashedAt` (epoch ms).
struct ReaderUserHighlight {
  let id: String
  let spineIndex: Int
  let range: ReaderSourceRange
  let color: UIColor
  let noteId: String?
  let flash: Int
  var laidAt: Double?
  var flashedAt: Double?
}

let highlightWipeMs: Double = 280
let highlightFlashMs: Double = 1100

// How marks are drawn; set by the reader view on every page.
struct ReaderMarkOptions {
  var userHighlights: [ReaderUserHighlight] = []
  var showPinyin = false
  var showGloss = false
  // Tapped underlined words: term -> tap time (epoch ms).
  var tappedAt: [String: Double] = [:]
  // Saved words whose strength just dropped: term -> (strength before, start ms).
  var savedFades: [String: (from: CGFloat, at: Double)] = [:]
  // The tapped word's sentence: while its panel is open the rest of the page
  // steps back around it (nothing is painted on the sentence itself). The
  // focus comes in from `contextShownAt` and fades out from `contextFadeAt`.
  // Off in focus mode, which has its own beam.
  var contextSentence: (spineIndex: Int, range: ReaderSourceRange)?
  var contextShownAt: Double?
  var contextFadeAt: Double?
  var contextDimsPage = true
  // Listening in paged mode: the sentence being read, washed light blue.
  var listenSentence: (spineIndex: Int, ranges: [ReaderSourceRange])?
  // The word the voice is reading.
  var spokenRange: (spineIndex: Int, range: ReaderSourceRange)?
  // "You were here": the line the reader was on before a relayout (a font
  // size change) moved it down the page. Marked from `at` (ms), then fades.
  var resumeMark: (spineIndex: Int, blockId: String, offset: Int, at: Double)?
  // Focus mode was just left: the sentence it was on swells and fades twice
  // from `at` (ms), so the eye finds it on the full page.
  var focusPulse: (spineIndex: Int, ranges: [ReaderSourceRange], at: Double)?
  // Word help sweeping in (RevealWave).
  var reveal: ReaderReveal?
}

func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

// The "you were here" mark after a relayout: eases in, holds, fades out.
private let resumeMarkInMs: Double = 180
private let resumeMarkHoldMs: Double = 1700
private let resumeMarkOutMs: Double = 700

// Leaving focus mode: each of its sentence's two pulses.
private let focusPulseMs: Double = 720
private let focusPulses: Double = 2
private let focusPulseAlpha: CGFloat = 0.28

private let imageCache = NSCache<NSString, UIImage>()

private func loadImage(_ uri: String) -> UIImage? {
  if let cached = imageCache.object(forKey: uri as NSString) { return cached }
  let path = URL(string: uri).flatMap { $0.isFileURL ? $0.path : nil } ?? uri
  guard let image = UIImage(contentsOfFile: path) else { return nil }
  imageCache.setObject(image, forKey: uri as NSString)
  return image
}

private let pixelSize: CGFloat = 3
private let tapDissolveMs: Double = 700
private let savedFadeMs: Double = 900
private let contextFadeMs: Double = 260
private let contextFadeInMs: Double = 180
// How much of the page colour lies over the text outside the tapped word's
// sentence (that text keeps 1 - this).
private let sentenceFocusVeil: CGFloat = 0.6
// How far a tapped level word's colour settles back toward the ink.
private let tappedLevelSettle: CGFloat = 0.6
private let marqueePauseMs: Double = 1400
private let marqueeFrameMs: Double = 40
private let senseTurnMs: Double = 3200
private let senseFadeMs: Double = 280

private func hasCjkOrKana(_ text: String) -> Bool {
  text.utf16.contains { isHangul($0) || isCjkIdeograph($0) || (0x3040...0x30FF).contains($0) }
}

// Pause, slide left, pause, slide back; all glosses share the clock.
private func marqueeOffset(overflow: CGFloat, now: Double) -> (CGFloat, Double) {
  let slideMs = max(Double(overflow / 28) * 1000, 500)
  let cycle = 2 * marqueePauseMs + 2 * slideMs
  let t = now.truncatingRemainder(dividingBy: cycle)
  if t < marqueePauseMs { return (0, marqueePauseMs - t) }
  if t < marqueePauseMs + slideMs { return (overflow * CGFloat((t - marqueePauseMs) / slideMs), marqueeFrameMs) }
  if t < 2 * marqueePauseMs + slideMs { return (overflow, 2 * marqueePauseMs + slideMs - t) }
  return (overflow * CGFloat(1 - (t - 2 * marqueePauseMs - slideMs) / slideMs), marqueeFrameMs)
}

// A gloss in its slot: its senses with their widths, and where it goes in the
// page view.
private struct PlacedGloss {
  let senses: [(text: NSAttributedString, width: CGFloat)]
  let center: CGFloat
  let slotLeft: CGFloat
  let slotRight: CGFloat
  let top: CGFloat
  let height: CGFloat

  var moves: Bool { senses.count > 1 || senses.contains { $0.width > slotRight - slotLeft } }

  // Draws the gloss as it stands at `now`. Returns ms until its next frame.
  func draw(context: CGContext, now: Double) -> Double {
    var nextFrame = Double.infinity
    // Which sense shows now, and the one fading out at a turn.
    var shown: [(index: Int, alpha: CGFloat)] = [(0, 1)]
    var turnClock = now
    if senses.count > 1 {
      let turn = Int(now / senseTurnMs)
      let phase = now.truncatingRemainder(dividingBy: senseTurnMs)
      turnClock = phase
      let current = turn % senses.count
      if phase < senseFadeMs {
        let p = CGFloat(phase / senseFadeMs)
        shown = [((turn + senses.count - 1) % senses.count, 1 - p), (current, p)]
        nextFrame = 16
      } else {
        shown = [(current, 1)]
        nextFrame = senseTurnMs - phase
      }
    }
    let slotWidth = slotRight - slotLeft
    for (index, alpha) in shown {
      let (text, width) = senses[index]
      context.saveGState()
      context.setAlpha(alpha)
      if width <= slotWidth {
        let x = min(max(center, slotLeft + width / 2), slotRight - width / 2)
        text.draw(at: CGPoint(x: x - width / 2, y: top))
      } else {
        let (offset, untilChange) = marqueeOffset(overflow: width - slotWidth, now: turnClock)
        nextFrame = min(nextFrame, untilChange)
        context.clip(to: CGRect(x: slotLeft, y: top, width: slotWidth, height: height))
        text.draw(at: CGPoint(x: slotLeft - offset, y: top))
      }
      context.restoreGState()
    }
    return nextFrame
  }
}

// The glosses that slide or take turns, over the page they belong to. They
// need a new frame every 40 ms for as long as the page is open; on a view of
// their own those frames draw a few words, not the whole page again.
private final class MovingGlossView: UIView {
  private var glosses: [PlacedGloss] = []
  private var redrawDeadline: CFTimeInterval?

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    isHidden = true
    isUserInteractionEnabled = false
    contentMode = .redraw
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  // Called as the page is drawn, and drawn at once, so both change together.
  func show(_ next: [PlacedGloss]) {
    guard !(glosses.isEmpty && next.isEmpty) else { return }
    glosses = next
    isHidden = next.isEmpty
    guard !next.isEmpty else { return }
    setNeedsDisplay()
    layer.displayIfNeeded()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil && !glosses.isEmpty { setNeedsDisplay() }
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    let now = nowMs()
    var nextFrame = Double.infinity
    for gloss in glosses { nextFrame = min(nextFrame, gloss.draw(context: context, now: now)) }
    guard nextFrame.isFinite, window != nil else { return }
    let delay = min(max(nextFrame, 16), marqueePauseMs) / 1000
    let deadline = CACurrentMediaTime() + delay
    if let pending = redrawDeadline, pending <= deadline + 0.004 { return }
    redrawDeadline = deadline
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
      guard let self, self.redrawDeadline == deadline else { return }
      self.redrawDeadline = nil
      if !self.glosses.isEmpty { self.setNeedsDisplay() }
    }
  }
}

final class ReaderPageView: UIView {
  // Paged mode: where the content box sits in the page.
  static let insets = UIEdgeInsets(top: 30, left: 24, bottom: 16, right: 24)

  var page: ReaderPage? {
    didSet { setNeedsDisplay() }
  }
  var palette = ReaderPalette.make(theme: "light", tokens: [:]) {
    didSet {
      backgroundColor = paintsBackground ? palette.background : .clear
      setNeedsDisplay()
    }
  }
  var selection: ReaderSelection? {
    willSet {
      // The text selection's boxes as they are now, to slide from.
      if selection?.kind == .text && newValue?.kind == .text && selection?.spineIndex == newValue?.spineIndex {
        slideFrom = currentSelectionLineBoxes()
      } else {
        slideFrom = []
      }
    }
    didSet {
      if !slideFrom.isEmpty && window != nil {
        slideProgress = 0
        slideAnimator.run(duration: 0.16, curve: .selectionSlide, step: { [weak self] p in
          self?.slideProgress = CGFloat(p)
          self?.setNeedsDisplay()
        }, completion: { [weak self] in
          self?.slideFrom = []
        })
      } else {
        slideAnimator.stop()
        slideProgress = 1
      }
      setNeedsDisplay()
    }
  }
  var marks = ReaderMarkOptions() {
    didSet { setNeedsDisplay() }
  }
  // Scroll tiles are transparent: the scroll host paints the background and
  // the spoken-word wash under them, and the focus dim over them.
  var paintsBackground = true {
    didSet {
      isOpaque = paintsBackground
      backgroundColor = paintsBackground ? palette.background : .clear
      setNeedsDisplay()
    }
  }
  // Top-left of the content box in this view. Scroll-mode tiles each show a
  // band of a tall chapter by moving it up.
  var contentOrigin = CGPoint(x: ReaderPageView.insets.left, y: ReaderPageView.insets.top) {
    didSet { setNeedsDisplay() }
  }
  // Where this view sits in the visible window (scroll tiles move), so the
  // reveal wave runs top to bottom of what's on screen.
  var viewportOffsetY: CGFloat = 0
  var viewportHeight: CGFloat?

  // Glosses that slide or take turns, drawn over the page by a view of their
  // own, so their frames don't redraw the page (see MovingGlossView).
  private let glossView = MovingGlossView(frame: .zero)
  // Where a page being drawn puts them; nil when they are drawn in place.
  private var movingGlosses: [PlacedGloss]?

  // When the pending animation redraw fires (CACurrentMediaTime), if any.
  private var redrawDeadline: CFTimeInterval?
  // Long-press boxes slide from where they were (160 ms).
  private var slideFrom: [SelectionLineBox] = []
  private var slideProgress: CGFloat = 1
  private let slideAnimator = FrameAnimator()

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = true
    contentMode = .redraw
    backgroundColor = palette.background
    glossView.frame = bounds
    glossView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(glossView)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  private var origin: CGPoint { contentOrigin }

  private var contentWidth: CGFloat {
    bounds.width - Self.insets.left - Self.insets.right
  }

  // MARK: - Drawing

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    if paintsBackground {
      palette.background.setFill()
      context.fill(bounds)
    }
    guard let page else {
      glossView.show([])
      return
    }
    // Anything drawn over the glosses, or that changes them frame by frame,
    // has them drawn in place, in the usual order.
    let revealing = marks.reveal.map { !RevealWave.isDone($0, now: nowMs()) } ?? false
    let apart = marks.showGloss && !revealing && selection?.kind != .text
      && !(marks.contextSentence != nil && marks.contextDimsPage)
    movingGlosses = apart ? [] : nil
    // Next frame wanted by an animation (ms), if any.
    let nextFrameMs = drawItems(of: page, in: rect, context: context)
    glossView.show(movingGlosses ?? [])
    movingGlosses = nil
    drawTextSelection(context: context)
    scheduleRedraw(afterMs: nextFrameMs)
  }

  // One pending redraw at a time, but a sooner one replaces a later one: a
  // gloss's next sense can be seconds away while a fade that just started
  // needs its next frame now.
  private func scheduleRedraw(afterMs delay: Double) {
    guard delay.isFinite, window != nil else { return }
    let deadline = CACurrentMediaTime() + delay / 1000
    if let pending = redrawDeadline, pending <= deadline + 0.004 { return }
    redrawDeadline = deadline
    DispatchQueue.main.asyncAfter(deadline: .now() + delay / 1000) { [weak self] in
      guard let self, self.redrawDeadline == deadline else { return }
      self.redrawDeadline = nil
      self.setNeedsDisplay()
    }
  }

  // Each block in Android's order: spoken wash, word box, saved shade +
  // underline, text (level words and the tapped word tinted), annotations,
  // then the veil that sets the tapped word's sentence apart. Returns ms until
  // the next animation frame is needed.
  private func drawItems(of page: ReaderPage, in rect: CGRect, context: CGContext) -> Double {
    var nextFrameMs = Double.infinity
    let now = nowMs()
    let band = rect.insetBy(dx: 0, dy: -48)
    let levelColors = [palette.levelUnderlineEasy, palette.levelUnderlineMid, palette.levelUnderlineHard]

    var veil: CGFloat = 0
    if marks.contextSentence != nil && marks.contextDimsPage {
      if let start = marks.contextFadeAt {
        veil = CGFloat(max(0, 1 - (now - start) / contextFadeMs))
      } else if let shown = marks.contextShownAt {
        veil = CGFloat(min(1, max(0, (now - shown) / contextFadeInMs)))
      } else {
        veil = 1
      }
      if veil > 0 && veil < 1 { nextFrameMs = min(nextFrameMs, 16) }
      // A fade-in that hasn't drawn its first frame yet still needs the next one.
      if veil == 0 && marks.contextFadeAt == nil { nextFrameMs = min(nextFrameMs, 16) }
    }

    for item in page.items {
      let itemRect = CGRect(x: 0, y: origin.y + item.y, width: bounds.width, height: item.height)
      guard itemRect.intersects(band) else { continue }
      if let frame = item.layout.imageFrame {
        drawImage(item, frame: frame)
        continue
      }
      let blockId = item.layout.block.id

      if let listen = marks.listenSentence, listen.spineIndex == page.spineIndex {
        (palette.isDark ? UIColor(red: 0x5B / 255, green: 0x9B / 255, blue: 0xE6 / 255, alpha: 0x2A / 255)
                        : UIColor(red: 0x9C / 255, green: 0xCB / 255, blue: 0xFF / 255, alpha: 0x33 / 255)).setFill()
        for part in listen.ranges where part.blockId == blockId {
          fillBoxes(for: part.range, in: item)
        }
      }
      if let spoken = marks.spokenRange, spoken.spineIndex == page.spineIndex, spoken.range.blockId == blockId {
        (palette.isDark ? UIColor(red: 0x5B / 255, green: 0x9B / 255, blue: 0xE6 / 255, alpha: 0x66 / 255)
                        : UIColor(red: 0x9C / 255, green: 0xCB / 255, blue: 0xFF / 255, alpha: 0x73 / 255)).setFill()
        fillBoxes(for: spoken.range.range, in: item)
      }
      if let pulse = marks.focusPulse, pulse.spineIndex == page.spineIndex, now - pulse.at < focusPulseMs * focusPulses {
        nextFrameMs = min(nextFrameMs, 16)
        if now > pulse.at {
          let wave = CGFloat(sin((now - pulse.at) / focusPulseMs * .pi))
          palette.selectionHandle.withAlphaComponent(focusPulseAlpha * wave * wave).setFill()
          for part in pulse.ranges where part.blockId == blockId {
            fillBoxes(for: part.range, in: item)
          }
        }
      }
      // A bar in the margin beside the line the reader was on, and a light
      // wash over it from the character they were at.
      if let mark = marks.resumeMark, mark.spineIndex == page.spineIndex, mark.blockId == blockId,
         let lineIndex = item.layout.lines.lastIndex(where: { $0.range.location <= mark.offset }),
         item.lineRange.contains(lineIndex) {
        let elapsed = now - mark.at
        if elapsed < resumeMarkInMs + resumeMarkHoldMs + resumeMarkOutMs {
          let strength: CGFloat
          if elapsed < resumeMarkInMs {
            strength = CGFloat(max(0, elapsed / resumeMarkInMs))
            nextFrameMs = min(nextFrameMs, 16)
          } else if elapsed < resumeMarkInMs + resumeMarkHoldMs {
            strength = 1
            nextFrameMs = min(nextFrameMs, max(16, resumeMarkInMs + resumeMarkHoldMs - elapsed))
          } else {
            strength = CGFloat(1 - (elapsed - resumeMarkInMs - resumeMarkHoldMs) / resumeMarkOutMs)
            nextFrameMs = min(nextFrameMs, 16)
          }
          if strength > 0 {
            let line = item.layout.lines[lineIndex]
            let washed = NSRange(location: mark.offset, length: max(0, NSMaxRange(line.range) - mark.offset))
            palette.selectionHandle.withAlphaComponent(0.18 * strength).setFill()
            fillBoxes(for: washed, in: item)
            palette.selectionHandle.withAlphaComponent(strength).setFill()
            let bar = CGRect(x: origin.x - 10, y: origin.y + item.lineTop(lineIndex), width: 3, height: line.naturalHeight)
            UIBezierPath(roundedRect: bar, cornerRadius: 1.5).fill()
          }
        }
      }

      // Words drawn in a colour of their own: the tapped word in the page
      // colour on its solid ink box, and the words above the reader's level
      // in one of three colours (in place of an underline).
      var tints: [(color: UIColor, rects: [CGRect])] = []
      var tappedParts: [NSRange] = []
      if let selection, selection.kind == .word, selection.spineIndex == page.spineIndex {
        palette.activeHighlight.setFill()
        for part in selection.ranges where part.blockId == blockId {
          fillBoxes(for: part.range, in: item)
          tappedParts.append(part.range)
        }
        let rects = tappedParts.flatMap { lineBoxes(for: $0, in: item, sweep: nil) }
        if !rects.isEmpty { tints.append((palette.background, rects)) }
      }
      let sweep = underlineSweep(now: now)
      if sweep != nil { nextFrameMs = min(nextFrameMs, 16) }
      var levelRects: [[CGRect]] = [[], [], []]
      for range in page.highlights.level where range.blockId == blockId && !range.annotationOnly {
        if tappedParts.contains(where: { NSIntersectionRange($0, range.range).length > 0 }) { continue }
        let rects = lineBoxes(for: range.range, in: item, sweep: sweep)
        guard !rects.isEmpty else { continue }
        let weight = min(max(range.weight, 0), 1)
        let bucket = weight < 1.0 / 3 ? 0 : (weight < 2.0 / 3 ? 1 : 2)
        // A tapped word settles most of the way back to the ink.
        let progress = tapProgress(range, now: now)
        if progress > 0 && progress < 1 { nextFrameMs = min(nextFrameMs, 16) }
        if progress <= 0 {
          levelRects[bucket].append(contentsOf: rects)
        } else {
          tints.append((lerpColor(levelColors[bucket], palette.bodyText, tappedLevelSettle * progress), rects))
        }
      }
      for (bucket, rects) in levelRects.enumerated() where !rects.isEmpty {
        tints.append((levelColors[bucket], rects))
      }

      for highlight in marks.userHighlights
      where highlight.range.blockId == blockId && highlight.spineIndex == page.spineIndex {
        if drawUserHighlight(highlight, in: item, now: now) { nextFrameMs = min(nextFrameMs, 16) }
      }
      for range in page.highlights.saved where range.blockId == blockId {
        let shown = savedStrength(range, now: now, nextFrameMs: &nextFrameMs)
        guard shown > 0.01 else { continue }
        palette.savedHighlight.withAlphaComponent(0.16 * shown).setFill()
        fillBoxes(for: range.range, in: item)
        drawUnderline(range.range, in: item, color: palette.savedHighlight.withAlphaComponent(0.85 * shown),
                      thickness: 2, roundCap: false, dissolve: 0, context: context)
      }
      drawText(of: item, tints: tints, context: context)
      if marks.showPinyin || marks.showGloss {
        let levels = page.highlights.level.filter { $0.blockId == blockId }
        nextFrameMs = min(nextFrameMs, drawAnnotations(levels, in: item, context: context, now: now))
      }

      if veil > 0, let focus = marks.contextSentence {
        let size = item.layout.fontSize
        let above = marks.showPinyin ? 0.9 * size : 0
        let below = marks.showGloss ? 0.95 * size : 0
        let cover = CGRect(x: 0, y: itemRect.minY - above, width: bounds.width, height: itemRect.height + above + below)
        context.saveGState()
        context.clip(to: cover)
        context.beginTransparencyLayer(auxiliaryInfo: nil)
        palette.background.withAlphaComponent(sentenceFocusVeil * veil).setFill()
        context.fill(cover)
        if focus.spineIndex == page.spineIndex, focus.range.blockId == blockId {
          // The sentence is cut out of the veil, annotation rows included.
          context.setBlendMode(.clear)
          for hole in beamRects(for: focus.range.range, in: item) { context.fill(hole) }
        }
        context.endTransparencyLayer()
        context.restoreGState()
      }
    }
    return nextFrameMs
  }

  // The block's text. With tinted words it is drawn in passes: everything but
  // those words first, then each colour's words (the glyphs are drawn into a
  // layer of their own and filled with the colour).
  private func drawText(of item: ReaderPageItem, tints: [(color: UIColor, rects: [CGRect])], context: CGContext) {
    guard !tints.isEmpty else {
      drawLines(of: item, context: context, offsetX: 0)
      return
    }
    context.saveGState()
    context.addRect(context.boundingBoxOfClipPath)
    for tint in tints { context.addRects(tint.rects) }
    context.clip(using: .evenOdd)
    drawLines(of: item, context: context, offsetX: 0)
    context.restoreGState()

    for tint in tints {
      context.saveGState()
      context.clip(to: tint.rects)
      context.beginTransparencyLayer(auxiliaryInfo: nil)
      drawLines(of: item, context: context, offsetX: 0)
      context.setBlendMode(.sourceIn)
      tint.color.setFill()
      for rect in tint.rects { context.fill(rect) }
      context.endTransparencyLayer()
      context.restoreGState()
    }
  }

  // The full line boxes (line top to the next line) a range of the block's
  // text covers, for clipping its glyphs. With `sweep`, only as far across
  // each line as the word-help wave has reached.
  private func lineBoxes(for range: NSRange, in item: ReaderPageItem, sweep: ((CGFloat) -> CGFloat)?) -> [CGRect] {
    lineSpans(for: range, in: item).compactMap { span in
      let top = origin.y + item.lineTop(span.index)
      var right = span.right
      if let sweep {
        let reach = origin.x + sweep(top) * contentWidth
        guard reach > span.left else { return nil }
        right = min(right, reach)
      }
      guard right > span.left else { return nil }
      return CGRect(x: span.left, y: top, width: right - span.left, height: lineBottom(span.index, in: item) - top)
    }
  }

  private func savedStrength(_ range: ReaderHighlightRange, now: Double, nextFrameMs: inout Double) -> CGFloat {
    guard let fade = marks.savedFades[range.term] else { return range.strength }
    let progress = (now - fade.at) / savedFadeMs
    guard progress < 1 else { return range.strength }
    nextFrameMs = min(nextFrameMs, 16)
    return fade.from + (range.strength - fade.from) * CGFloat(max(progress, 0))
  }

  private func drawLines(of item: ReaderPageItem, context: CGContext, offsetX: CGFloat) {
    context.saveGState()
    context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    // Text without a color of its own (see attributedText) uses this.
    // A song line's translation is in the muted ink.
    context.setFillColor((item.layout.block.isInert ? palette.mutedText : palette.bodyText).cgColor)
    for index in item.lineRange {
      let line = item.layout.lines[index]
      context.textPosition = CGPoint(x: origin.x + line.x + offsetX, y: origin.y + item.lineTop(index) + line.ascent)
      CTLineDraw(line.line, context)
    }
    context.restoreGState()
  }

  private func drawImage(_ item: ReaderPageItem, frame: CGRect) {
    let box = CGRect(x: origin.x + frame.minX, y: origin.y + item.y, width: frame.width, height: item.height)
    guard let uri = item.layout.block.fileUri, let image = loadImage(uri), image.size.width > 0, image.size.height > 0 else {
      palette.placeholder.setFill()
      UIBezierPath(roundedRect: box, cornerRadius: 8).fill()
      return
    }
    let scale = min(box.width / image.size.width, box.height / image.size.height)
    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
    image.draw(in: CGRect(x: box.midX - size.width / 2, y: box.midY - size.height / 2, width: size.width, height: size.height))
  }

  // MARK: - Geometry

  // The part of `range` on each line it touches, as (line index, left, right)
  // in view coordinates, trailing/leading whitespace excluded.
  private func lineSpans(for range: NSRange, in item: ReaderPageItem) -> [(index: Int, left: CGFloat, right: CGFloat)] {
    var spans: [(index: Int, left: CGFloat, right: CGFloat)] = []
    let text = item.layout.text
    for index in item.lineRange {
      let line = item.layout.lines[index]
      var overlap = NSIntersectionRange(range, line.range)
      while overlap.length > 0, isWhitespaceUnit(text.character(at: overlap.location)) {
        overlap.location += 1
        overlap.length -= 1
      }
      while overlap.length > 0, isWhitespaceUnit(text.character(at: NSMaxRange(overlap) - 1)) {
        overlap.length -= 1
      }
      guard overlap.length > 0 else { continue }
      let startX = CTLineGetOffsetForStringIndex(line.line, overlap.location, nil)
      let endX = min(CTLineGetOffsetForStringIndex(line.line, NSMaxRange(overlap), nil), line.width)
      spans.append((index, origin.x + line.x + startX, origin.x + line.x + max(endX, startX)))
    }
    return spans
  }

  // Bottom of a line's box: down to the next line, or its own line spacing.
  private func lineBottom(_ index: Int, in item: ReaderPageItem) -> CGFloat {
    let line = item.layout.lines[index]
    if index + 1 < item.lineRange.upperBound { return origin.y + item.lineTop(index + 1) }
    return origin.y + item.lineTop(index) + line.naturalHeight * item.layout.lineMultiplier
  }

  // Word-style boxes (tapped word, context, spoken), one per line: snug around
  // the ink, never over the pinyin or gloss rows.
  func boxes(for range: NSRange, in item: ReaderPageItem) -> [CGRect] {
    lineSpans(for: range, in: item).map { span in
      let line = item.layout.lines[span.index]
      let lineTop = origin.y + item.lineTop(span.index)
      let baseline = lineTop + line.ascent
      var top = max(lineTop - 6, baseline - line.ascent - 1)
      var bottom = min(lineBottom(span.index, in: item) - 1, baseline + line.descent + 2)
      if marks.showPinyin { top = max(top, baseline - line.ascent) }
      if marks.showGloss { bottom = min(bottom, baseline + line.descent) }
      return CGRect(x: span.left - 1, y: top, width: span.right - span.left + 2, height: max(bottom - top, 1))
    }
  }

  private func fillBoxes(for range: NSRange, in item: ReaderPageItem) {
    for box in boxes(for: range, in: item) {
      UIBezierPath(roundedRect: box, cornerRadius: 3).fill()
    }
  }

  // One of the reader's own highlights. True while it is still moving.
  private func drawUserHighlight(_ highlight: ReaderUserHighlight, in item: ReaderPageItem, now: Double) -> Bool {
    var moving = false
    var color = highlight.color
    if let at = highlight.flashedAt, now < at + highlightFlashMs {
      moving = true
      if now >= at {
        // Up and back down, twice.
        let wave = sin((now - at) / highlightFlashMs * 2 * .pi)
        let alpha = color.cgColor.alpha
        color = color.withAlphaComponent(alpha + (1 - alpha) * 0.7 * CGFloat(wave * wave))
      }
    }
    color.setFill()
    let lines = boxes(for: highlight.range.range, in: item)
    var laid = CGFloat.infinity
    if let at = highlight.laidAt, now < at + highlightWipeMs {
      moving = true
      let left = 1 - CGFloat(max(0, now - at) / highlightWipeMs)
      laid = lines.reduce(0) { $0 + $1.width } * (1 - left * left)
    }
    for box in lines where laid > 0 {
      let width = min(box.width, laid)
      UIBezierPath(roundedRect: CGRect(x: box.minX, y: box.minY, width: width, height: box.height), cornerRadius: 3).fill()
      laid -= box.width
    }
    if let icon = noteIcon(for: highlight, in: item) { drawNoteIcon(icon) }
    return moving
  }

  // The small speech bubble in the right margin, level with the first line of
  // a highlight that has a note. Nil where this item doesn't hold that line.
  private func noteIcon(for highlight: ReaderUserHighlight, in item: ReaderPageItem) -> CGRect? {
    guard highlight.noteId != nil,
          let index = item.layout.lines.lastIndex(where: { $0.range.location <= highlight.range.range.location }),
          item.lineRange.contains(index) else { return nil }
    let line = item.layout.lines[index]
    // Beside the text rather than mid-margin, so it stands clear of the edge.
    let size: CGFloat = 13
    let centerY = origin.y + item.lineTop(index) + (line.ascent + line.descent) / 2
    return CGRect(x: bounds.width - Self.insets.right + 2, y: centerY - size * 0.5, width: size, height: size * 0.78)
  }

  private func drawNoteIcon(_ rect: CGRect) {
    let size = rect.width
    let radius = size * 0.24
    // One outline, tail and all: as two shapes a seam showed between them.
    let path = UIBezierPath()
    path.move(to: CGPoint(x: rect.minX + size * 0.56, y: rect.maxY))
    path.addLine(to: CGPoint(x: rect.minX + size * 0.24, y: rect.maxY + size * 0.28))
    path.addLine(to: CGPoint(x: rect.minX + size * 0.24, y: rect.maxY))
    path.addArc(withCenter: CGPoint(x: rect.minX + radius, y: rect.maxY - radius), radius: radius, startAngle: .pi / 2, endAngle: .pi, clockwise: true)
    path.addArc(withCenter: CGPoint(x: rect.minX + radius, y: rect.minY + radius), radius: radius, startAngle: .pi, endAngle: .pi * 1.5, clockwise: true)
    path.addArc(withCenter: CGPoint(x: rect.maxX - radius, y: rect.minY + radius), radius: radius, startAngle: -.pi / 2, endAngle: 0, clockwise: true)
    path.addArc(withCenter: CGPoint(x: rect.maxX - radius, y: rect.maxY - radius), radius: radius, startAngle: 0, endAngle: .pi / 2, clockwise: true)
    path.close()
    palette.mutedText.setFill()
    path.fill()
  }

  // The note whose icon is at a point, if any.
  func noteIconHit(at point: CGPoint) -> String? {
    guard let page else { return nil }
    for item in page.items where item.layout.imageFrame == nil && !item.lineRange.isEmpty {
      for highlight in marks.userHighlights
      where highlight.range.blockId == item.layout.block.id && highlight.spineIndex == page.spineIndex {
        if let icon = noteIcon(for: highlight, in: item), icon.insetBy(dx: -12, dy: -12).contains(point) {
          return highlight.noteId
        }
      }
    }
    return nil
  }

  // The reader's own highlight a word is in: the shortest, where they overlap.
  func userHighlight(blockId: String, over range: NSRange) -> ReaderUserHighlight? {
    marks.userHighlights
      .filter { $0.spineIndex == page?.spineIndex && $0.range.blockId == blockId && NSIntersectionRange($0.range.range, range).length > 0 }
      .min { $0.range.range.length < $1.range.range.length }
  }

  private func tapProgress(_ range: ReaderHighlightRange, now: Double) -> CGFloat {
    guard let at = marks.tappedAt[range.term] else { return 0 }
    return CGFloat(min(max((now - at) / tapDissolveMs, 0), 1))
  }

  // An underline at baseline + 3: solid, or once tapped a row of pixels whose
  // odd cells drop out until it's dotted.
  private func drawUnderline(_ range: NSRange, in item: ReaderPageItem, color: UIColor, thickness: CGFloat,
                             roundCap: Bool, dissolve: CGFloat, context: CGContext,
                             sweep: ((CGFloat) -> CGFloat)? = nil) {
    for var span in lineSpans(for: range, in: item) {
      let line = item.layout.lines[span.index]
      let y = origin.y + item.lineTop(span.index) + line.ascent + 3
      if let sweep {
        // The line's stroke so far: draw up to it, nothing before it starts.
        let reach = origin.x + sweep(origin.y + item.lineTop(span.index)) * contentWidth
        guard reach > span.left else { continue }
        span.right = min(span.right, reach)
      }
      if dissolve <= 0 {
        context.saveGState()
        context.setStrokeColor(color.cgColor)
        context.setLineWidth(thickness)
        context.setLineCap(roundCap ? .round : .butt)
        context.move(to: CGPoint(x: span.left, y: y))
        context.addLine(to: CGPoint(x: span.right, y: y))
        context.strokePath()
        context.restoreGState()
        continue
      }
      context.saveGState()
      context.setShouldAntialias(false)
      color.setFill()
      let top = y - thickness / 2
      let iy = Int(floor(top / pixelSize))
      var ix = Int(floor(span.left / pixelSize))
      while CGFloat(ix) * pixelSize < span.right {
        // Even cells always stay; odd ones leave in hash order.
        if (ix + iy) & 1 == 0 || pixelHash(ix, iy) >= dissolve {
          let left = max(span.left, CGFloat(ix) * pixelSize)
          let right = min(span.right, CGFloat(ix + 1) * pixelSize)
          context.fill(CGRect(x: left, y: top, width: right - left, height: thickness))
        }
        ix += 1
      }
      context.restoreGState()
    }
  }

  // MARK: - Reveal

  private func revealFraction(_ viewY: CGFloat) -> CGFloat {
    let height = viewportHeight ?? bounds.height
    guard height > 0 else { return 0 }
    return min(max((viewY + viewportOffsetY) / height, 0), 1)
  }

  // While underlines sweep in: how far each line's stroke has reached (0...1
  // of the width), by the line's top in view coordinates.
  private func underlineSweep(now: Double) -> ((CGFloat) -> CGFloat)? {
    guard let reveal = marks.reveal, reveal.underlines, !RevealWave.isDone(reveal, now: now) else { return nil }
    let elapsed = now - reveal.startMs
    return { [weak self] y in
      RevealWave.underlineSweep(elapsedMs: elapsed, y: self?.revealFraction(y) ?? 0)
    }
  }

  // An annotation's alpha and how far below its place it is drawn.
  private func annotationReveal(lineTop: CGFloat, left: CGFloat, now: Double) -> (alpha: CGFloat, drop: CGFloat) {
    guard let reveal = marks.reveal, !RevealWave.isDone(reveal, now: now) else { return (1, 0) }
    let x = contentWidth > 0 ? (left - origin.x) / contentWidth : 0
    let alpha = RevealWave.annotationAlpha(elapsedMs: now - reveal.startMs, y: revealFraction(lineTop), x: x,
                                           underlines: reveal.underlines)
    return (alpha, (1 - alpha) * RevealWave.annotationRise)
  }

  // The focus beam's lit area: each lit line from the span's start to its
  // end, line top to line bottom, plus the annotation rows when they're on.
  func beamRects(_ ranges: [ReaderSourceRange]) -> [CGRect] {
    guard let page else { return [] }
    var rects: [CGRect] = []
    for item in page.items where item.layout.imageFrame == nil {
      for part in ranges where part.blockId == item.layout.block.id {
        rects.append(contentsOf: beamRects(for: part.range, in: item))
      }
    }
    return rects
  }

  private func beamRects(for range: NSRange, in item: ReaderPageItem) -> [CGRect] {
    var rects: [CGRect] = []
    for span in lineSpans(for: range, in: item) {
      let top = origin.y + item.lineTop(span.index)
      let line = item.layout.lines[span.index]
      let size = item.layout.fontSize
      let above = marks.showPinyin ? 0.9 * size : 0
      let below = marks.showGloss ? 0.95 * size : 0
      // The text exactly; the pinyin and gloss rows a little wider, so a
      // wide annotation isn't cut at the word's edge.
      rects.append(CGRect(x: span.left, y: top, width: span.right - span.left, height: lineBottom(span.index, in: item) - top))
      if above > 0 {
        rects.append(CGRect(x: span.left - 8, y: top - above, width: span.right - span.left + 16, height: above))
      }
      if below > 0 {
        let rowTop = top + line.ascent + line.descent
        rects.append(CGRect(x: span.left - 8, y: rowTop, width: span.right - span.left + 16, height: below))
      }
    }
    return rects
  }

  // MARK: - Annotations

  private struct GlossItem {
    let line: Int
    let left: CGFloat
    let right: CGFloat
    let senses: [String]
    let alpha: CGFloat
    let drop: CGFloat
  }

  // Pinyin above each level word and its gloss below, in the rows the layout
  // reserved. Several senses take turns; a gloss that doesn't fit the space
  // between its neighbours slides back and forth. Returns ms until the next
  // frame is needed.
  private func drawAnnotations(_ ranges: [ReaderHighlightRange], in item: ReaderPageItem, context: CGContext, now: Double) -> Double {
    let bodySize = item.layout.fontSize
    let ink = palette.isDark ? palette.mutedText : palette.subtleText
    let pinyinFont = UIFont.systemFont(ofSize: bodySize * 0.55)
    var glosses: [GlossItem] = []
    var nextFrame = Double.infinity
    if let reveal = marks.reveal, !RevealWave.isDone(reveal, now: now) { nextFrame = 16 }

    for range in ranges {
      let pinyin = marks.showPinyin ? range.pinyin : nil
      let senses = marks.showGloss ? (range.gloss.map(commonSenses) ?? []) : []
      guard pinyin != nil || !senses.isEmpty else { continue }
      let syllables = pinyin?.split(whereSeparator: { $0.isWhitespace }).map(String.init)
      let perCharacter = syllables.map { $0.count == range.range.length } ?? false
      for (spanIndex, span) in lineSpans(for: range.range, in: item).enumerated() {
        let line = item.layout.lines[span.index]
        let lineTop = origin.y + item.lineTop(span.index)
        let baseline = lineTop + line.ascent
        let (alpha, drop) = annotationReveal(lineTop: lineTop, left: span.left, now: now)
        guard alpha > 0.01 else { continue }
        let ink = ink.withAlphaComponent(alpha)
        if let pinyin {
          let pinyinBaseline = baseline - line.ascent - 1 - abs(pinyinFont.descender) + drop
          if perCharacter, let syllables {
            let overlap = NSIntersectionRange(range.range, line.range)
            for index in overlap.location..<NSMaxRange(overlap) {
              let left = origin.x + line.x + CTLineGetOffsetForStringIndex(line.line, index, nil)
              let right = origin.x + line.x + min(CTLineGetOffsetForStringIndex(line.line, index + 1, nil), line.width)
              drawSqueezed(syllables[index - range.range.location], font: pinyinFont, color: ink, centerX: (left + right) / 2,
                           baseline: pinyinBaseline, maxWidth: abs(right - left) - 1, context: context)
            }
          } else if spanIndex == 0 {
            drawSqueezed(pinyin, font: pinyinFont, color: ink, centerX: (span.left + span.right) / 2,
                         baseline: pinyinBaseline, maxWidth: span.right - span.left + 6, context: context)
          }
        }
        if !senses.isEmpty {
          glosses.append(GlossItem(line: span.index, left: span.left, right: span.right, senses: senses, alpha: alpha, drop: drop))
        }
      }
    }
    guard !glosses.isEmpty else { return nextFrame }

    let gap: CGFloat = 3
    let edgeSlack: CGFloat = 24
    for (lineIndex, items) in Dictionary(grouping: glosses, by: \.line) {
      let line = item.layout.lines[lineIndex]
      // Glosses in Hangul or CJK need a little more size to stay legible.
      let scale: CGFloat = items.contains { $0.senses.contains(where: hasCjkOrKana) } ? 0.66 : 0.58
      let glossFont = UIFont.systemFont(ofSize: bodySize * scale)
      let baseline = origin.y + item.lineTop(lineIndex) + line.ascent + line.descent + 1 + glossFont.ascender
      let top = baseline - glossFont.ascender
      let sorted = items.sorted { $0.left < $1.left }
      for (index, gloss) in sorted.enumerated() {
        let slotLeft = index == 0 ? max(origin.x, gloss.left - edgeSlack) : (sorted[index - 1].right + gloss.left) / 2 + gap / 2
        let slotRight = index == sorted.count - 1
          ? min(origin.x + contentWidth, gloss.right + edgeSlack)
          : (gloss.right + sorted[index + 1].left) / 2 - gap / 2
        let slotWidth = slotRight - slotLeft
        guard slotWidth >= 10 else { continue }

        let color = ink.withAlphaComponent(gloss.alpha)
        let placed = PlacedGloss(
          senses: gloss.senses.map { sense in
            let string = NSAttributedString(string: sense, attributes: [.font: glossFont, .foregroundColor: color])
            return (string, string.size().width)
          },
          center: (gloss.left + gloss.right) / 2, slotLeft: slotLeft, slotRight: slotRight,
          top: top + gloss.drop, height: glossFont.lineHeight)
        if placed.moves && movingGlosses != nil {
          movingGlosses?.append(placed)
        } else {
          nextFrame = min(nextFrame, placed.draw(context: context, now: now))
        }
      }
    }
    return nextFrame.isFinite ? min(max(nextFrame, 16), marqueePauseMs) : nextFrame
  }

  private func drawSqueezed(_ text: String, font: UIFont, color: UIColor, centerX: CGFloat, baseline: CGFloat,
                            maxWidth: CGFloat, context: CGContext) {
    guard maxWidth > 0 else { return }
    let string = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color])
    let natural = string.size().width
    let scale = natural > maxWidth ? max(maxWidth / natural, 0.55) : 1
    context.saveGState()
    context.translateBy(x: centerX, y: 0)
    context.scaleBy(x: scale, y: 1)
    string.draw(at: CGPoint(x: -natural / 2, y: baseline - font.ascender))
    context.restoreGState()
  }

  // The spoken word's wash boxes (scroll host overlay).
  func spokenRects(_ range: ReaderSourceRange) -> [CGRect] {
    guard let page else { return [] }
    return page.items.filter { $0.layout.block.id == range.blockId && $0.layout.imageFrame == nil }
      .flatMap { boxes(for: range.range, in: $0) }
  }

  // MARK: - Text selection

  // The selection's parts that fall on this page, in reading order.
  func selectionParts() -> [(itemIndex: Int, range: NSRange)] {
    guard let page, let selection, selection.spineIndex == page.spineIndex else { return [] }
    var parts: [(itemIndex: Int, range: NSRange)] = []
    for (index, item) in page.items.enumerated() where item.layout.imageFrame == nil && !item.lineRange.isEmpty {
      let slice = sliceRange(of: item)
      for part in selection.ranges where part.blockId == item.layout.block.id {
        let overlap = NSIntersectionRange(part.range, slice)
        if overlap.length > 0 { parts.append((index, overlap)) }
      }
    }
    return parts.sorted { ($0.itemIndex, $0.range.location) < ($1.itemIndex, $1.range.location) }
  }

  func sliceRange(of item: ReaderPageItem) -> NSRange {
    let lines = item.layout.lines
    guard !item.lineRange.isEmpty else { return NSRange(location: 0, length: 0) }
    let start = lines[item.lineRange.lowerBound].range.location
    return NSRange(location: start, length: NSMaxRange(lines[item.lineRange.upperBound - 1].range) - start)
  }

  // Long-press selection boxes: one rounded box per line around the ink.
  func textSelectionBoxes() -> [CGRect] {
    currentSelectionLineBoxes().map(\.rect)
  }

  fileprivate func currentSelectionLineBoxes() -> [SelectionLineBox] {
    guard let page, selection?.kind == .text else { return [] }
    return selectionParts().flatMap { part -> [SelectionLineBox] in
      let item = page.items[part.itemIndex]
      return lineSpans(for: part.range, in: item).map { span in
        let line = item.layout.lines[span.index]
        let top = origin.y + item.lineTop(span.index)
        return SelectionLineBox(
          item: part.itemIndex, line: span.index,
          rect: CGRect(x: span.left - 2, y: top - 1, width: span.right - span.left + 4, height: line.ascent + line.descent + 3)
        )
      }
    }
  }

  // The boxes as drawn: while sliding, each line moves from its old box; a
  // line new to the selection grows out of the edge nearest the old one (its
  // right edge if it comes before the old start, else its left), and a line
  // leaving shrinks into that edge.
  private func displayedSelectionBoxes() -> [CGRect] {
    let target = currentSelectionLineBoxes()
    guard slideProgress < 1, !slideFrom.isEmpty else { return target.map(\.rect) }
    let p = slideProgress
    let old = Dictionary(slideFrom.map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })
    let new = Set(target.map(\.key))
    let oldStart = slideFrom.map(\.order).min(by: <) ?? (0, 0)
    let newStart = target.map(\.order).min(by: <) ?? (0, 0)
    func collapsed(_ rect: CGRect, before start: (Int, Int), order: (Int, Int)) -> CGRect {
      CGRect(x: order < start ? rect.maxX : rect.minX, y: rect.minY, width: 0, height: rect.height)
    }
    func lerp(_ a: CGRect, _ b: CGRect) -> CGRect {
      CGRect(x: a.minX + (b.minX - a.minX) * p, y: a.minY + (b.minY - a.minY) * p,
             width: a.width + (b.width - a.width) * p, height: a.height + (b.height - a.height) * p)
    }
    var rects = target.map { box in
      lerp(old[box.key]?.rect ?? collapsed(box.rect, before: oldStart, order: box.order), box.rect)
    }
    for box in slideFrom where !new.contains(box.key) {
      rects.append(lerp(box.rect, collapsed(box.rect, before: newStart, order: box.order)))
    }
    return rects.filter { $0.width > 0.5 }
  }

  // Every box of the current selection (word or text), for tap tests.
  func selectionBoxes() -> [CGRect] {
    guard let page, let selection else { return [] }
    if selection.kind == .text { return textSelectionBoxes() }
    return selectionParts().flatMap { boxes(for: $0.range, in: page.items[$0.itemIndex]) }
  }

  func selectionContains(_ point: CGPoint) -> Bool {
    selectionBoxes().contains { $0.insetBy(dx: -4, dy: -4).contains(point) }
  }

  // The selection's start and end on this page, as caret positions.
  func selectionEndpoints() -> (start: ReaderTextPosition, end: ReaderTextPosition)? {
    let parts = selectionParts()
    guard let first = parts.first, let last = parts.last else { return nil }
    return (
      ReaderTextPosition(itemIndex: first.itemIndex, offset: first.range.location),
      ReaderTextPosition(itemIndex: last.itemIndex, offset: NSMaxRange(last.range))
    )
  }

  private struct HandleGeometry {
    let handle: ReaderSelectionHandle
    let x: CGFloat
    let top: CGFloat
    let bottom: CGFloat
    let knobY: CGFloat
  }

  // A bar along the first box's left edge and the last box's right edge,
  // knobs above the first and below the last.
  private func handleGeometries() -> [HandleGeometry] {
    let boxes = textSelectionBoxes()
    guard let first = boxes.first, let last = boxes.last else { return [] }
    return [
      HandleGeometry(handle: .start, x: first.minX, top: first.minY, bottom: first.maxY, knobY: first.minY - 4.5),
      HandleGeometry(handle: .end, x: last.maxX, top: last.minY, bottom: last.maxY, knobY: last.maxY + 4.5),
    ]
  }

  private func drawTextSelection(context: CGContext) {
    let boxes = displayedSelectionBoxes()
    guard !boxes.isEmpty else { return }
    palette.textSelectionHighlight.setFill()
    for box in boxes {
      UIBezierPath(roundedRect: box, cornerRadius: 5).fill()
    }
    context.saveGState()
    palette.selectionHandle.setFill()
    for handle in handleGeometries() {
      context.fill(CGRect(x: handle.x - 1, y: handle.top, width: 2, height: handle.bottom - handle.top))
      context.fillEllipse(in: CGRect(x: handle.x - 5.5, y: handle.knobY - 5.5, width: 11, height: 11))
    }
    context.restoreGState()
  }

  func handleHit(at point: CGPoint) -> ReaderSelectionHandle? {
    let slop: CGFloat = 24
    return handleGeometries()
      .filter { abs(point.x - $0.x) <= slop
        && point.y >= min($0.top, $0.knobY) - slop - 4 && point.y <= max($0.bottom, $0.knobY) + slop + 4 }
      .min { abs(point.x - $0.x) + abs(point.y - $0.knobY) < abs(point.x - $1.x) + abs(point.y - $1.knobY) }?
      .handle
  }

  // Where a handle sits, so a drag can keep the finger's offset from it.
  func handlePoint(_ handle: ReaderSelectionHandle) -> CGPoint? {
    handleGeometries().first { $0.handle == handle }.map { CGPoint(x: $0.x, y: ($0.top + $0.bottom) / 2) }
  }

  // The caret position under a point. With allowClosest, a point outside the
  // text snaps to the nearest item's start or end (for drags).
  func textPosition(at point: CGPoint, allowClosest: Bool) -> ReaderTextPosition? {
    guard let page else { return nil }
    let local = CGPoint(x: point.x - origin.x, y: point.y - origin.y)
    let textItems = page.items.indices.filter { page.items[$0].layout.imageFrame == nil && !page.items[$0].lineRange.isEmpty }
    for index in textItems {
      let item = page.items[index]
      guard local.y >= item.y, local.y <= item.y + item.height else { continue }
      var lineIndex = item.lineRange.lowerBound
      for candidate in item.lineRange where item.lineTop(candidate) <= local.y { lineIndex = candidate }
      let line = item.layout.lines[lineIndex]
      let x = min(max(local.x - line.x, 0), line.width)
      var offset = CTLineGetStringIndexForPosition(line.line, CGPoint(x: x, y: 0))
      if offset == kCFNotFound { offset = line.range.location }
      offset = min(max(offset, line.range.location), NSMaxRange(line.range))
      return ReaderTextPosition(itemIndex: index, offset: offset)
    }
    guard allowClosest, let first = textItems.first, let last = textItems.last else { return nil }
    let distance: (Int) -> CGFloat = { index in
      let item = page.items[index]
      return min(abs(local.y - item.y), abs(local.y - (item.y + item.height)))
    }
    let index: Int
    if local.y <= page.items[first].y {
      index = first
    } else if local.y >= page.items[last].y + page.items[last].height {
      index = last
    } else {
      index = textItems.min { distance($0) < distance($1) } ?? last
    }
    let slice = sliceRange(of: page.items[index])
    return ReaderTextPosition(itemIndex: index, offset: local.y < page.items[index].y ? slice.location : NSMaxRange(slice))
  }

  // A caret snapped to word edges: a start to the start of the word under it,
  // an end to the end of the word before it.
  func snapped(_ position: ReaderTextPosition, asEnd: Bool) -> ReaderTextPosition {
    guard let page, let item = page.items[safe: position.itemIndex] else { return position }
    let text = item.layout.text
    let probe = asEnd ? max(position.offset - 1, 0) : position.offset
    guard text.length > 0, let token = tokenRange(in: text, at: min(probe, text.length - 1)) else { return position }
    return ReaderTextPosition(itemIndex: position.itemIndex, offset: asEnd ? NSMaxRange(token) : token.location)
  }

  // Ranges covering [from, to) on this page, in reading order.
  func sourceRanges(from: ReaderTextPosition, to: ReaderTextPosition) -> [ReaderSourceRange] {
    guard let page else { return [] }
    let (start, end) = (from.itemIndex, from.offset) <= (to.itemIndex, to.offset) ? (from, to) : (to, from)
    var ranges: [ReaderSourceRange] = []
    for index in start.itemIndex...end.itemIndex {
      // A song line's translation is not part of what is held.
      guard let item = page.items[safe: index], item.layout.imageFrame == nil, !item.layout.block.isInert,
        !item.lineRange.isEmpty else { continue }
      let slice = sliceRange(of: item)
      let lower = index == start.itemIndex ? max(start.offset, slice.location) : slice.location
      let upper = index == end.itemIndex ? min(end.offset, NSMaxRange(slice)) : NSMaxRange(slice)
      if lower < upper {
        ranges.append(ReaderSourceRange(blockId: item.layout.block.id, range: NSRange(location: lower, length: upper - lower)))
      }
    }
    return ranges
  }

  // MARK: - Hit testing

  // The word under a point. Taps between lines (outside the ink band) or
  // between words (more than 4 pt off the word) hit nothing.
  func wordHit(at point: CGPoint) -> ReaderWordHit? {
    guard let page else { return nil }
    let local = CGPoint(x: point.x - origin.x, y: point.y - origin.y)
    // A song line's translation is never looked up: a tap there is a tap on
    // blank space.
    for item in page.items where item.layout.imageFrame == nil && !item.layout.block.isInert {
      guard local.y >= item.y - 24, local.y <= item.y + item.height + 24 else { continue }
      let size = item.layout.fontSize
      for index in item.lineRange {
        let line = item.layout.lines[index]
        let baseline = item.lineTop(index) + line.ascent
        let bandTop = baseline - line.ascent - (marks.showPinyin ? 0.9 * size : 0) - 5
        let bandBottom = baseline + line.descent + (marks.showGloss ? 0.95 * size : 0) + 5
        guard local.y >= bandTop, local.y <= bandBottom else { continue }
        guard local.x >= line.x - 4, local.x <= line.x + line.width + 4 else { return nil }

        let lineX = local.x - line.x
        var offset = CTLineGetStringIndexForPosition(line.line, CGPoint(x: lineX, y: 0))
        guard offset != kCFNotFound else { return nil }
        // That's the nearest caret; step back when the finger is on the
        // character before it.
        if offset > line.range.location && CTLineGetOffsetForStringIndex(line.line, offset, nil) > lineX {
          offset -= 1
        }
        offset = min(max(offset, line.range.location), NSMaxRange(line.range) - 1)
        let text = item.layout.text
        let blockId = item.layout.block.id
        let plain = tokenRange(in: text, at: offset)
        var token = plain
        var phraseWord: String?
        let c = text.character(at: offset)
        if isCjkIdeograph(c) {
          // Chinese: a marked word wins over the segmenter's guess.
          let covering = page.highlights.level.filter { $0.blockId == blockId && $0.range.length > 1 && NSLocationInRange(offset, $0.range) }
          if let longest = covering.max(by: { $0.range.length < $1.range.length }) { token = longest.range }
        } else if isLatinLetter(c) || isWhitespaceUnit(c) || isInWordPunctuation(text, at: offset) {
          // Inside a marked English phrase: look up the phrase, remember the word.
          let phrases = page.highlights.level.filter { $0.blockId == blockId && $0.isPhrase && NSLocationInRange(offset, $0.range) }
          if let longest = phrases.max(by: { $0.range.length < $1.range.length }) {
            token = longest.range
            if let plain, NSIntersectionRange(plain, longest.range).length == plain.length {
              phraseWord = text.substring(with: plain)
            }
          }
        }
        guard let token else { return nil }
        let spans = lineSpans(for: token, in: item).filter { $0.index == index }
        if let span = spans.first, point.x < span.left - 4 || point.x > span.right + 4 { return nil }
        let rect = boxes(for: token, in: item).first ?? .zero
        return ReaderWordHit(item: item, range: token, rect: rect, phraseWord: phraseWord, tapOffset: offset)
      }
    }
    return nil
  }
}
