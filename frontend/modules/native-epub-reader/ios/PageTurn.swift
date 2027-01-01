import UIKit

// How a page leaves when the reader turns it (paged mode). Mirrors Android's
// PageTurn.kt.
enum PageTurnStyle {
  case slide  // pages side by side: the pager's own motion
  case curl   // the corner lifts and folds over, like paper
  case flip   // the page swings over on its left edge
  case cover  // the page slides off the one lying beneath it
  // Up over the top, like a clipboard's pages (the pager runs up and down):
  case fold   // the bottom edge comes up and the page folds over
  case swing  // the page swings up on its top edge
  case rise   // the page slides up off the one lying beneath it
  case fade   // the words change in place (focus mode's lone sentences)

  var goesUp: Bool { self == .fold || self == .swing || self == .rise }

  static func from(_ raw: String) -> PageTurnStyle {
    switch raw.lowercased() {
    case "curl": return .curl
    case "flip": return .flip
    case "cover": return .cover
    case "fold": return .fold
    case "swing": return .swing
    case "rise": return .rise
    default: return .slide
    }
  }
}

// What the turning pages share: the style, the paper's colours and the corner
// the finger took hold of.
struct PageTurnLook {
  var style = PageTurnStyle.slide
  var paper = UIColor.white
  var isDark = false
  // The fold starts from the bottom right corner, or the top one when the
  // finger came down near the top; `hold` is how far from the middle (0..1).
  var fromBottom = true
  var hold: CGFloat = 0.55
  // How far to the right of the middle it took hold (-1..1): a page folding up
  // slants a little towards that side.
  var side: CGFloat = 0.3
  // The pager runs up and down rather than sideways.
  var vertical = false

  // How far the pages are moved up to clear an open panel. Done here and not
  // by moving the pager, which would shift under the finger.
  var lift: CGFloat = 0

  var turnsSheets: Bool { style != .slide && style != .fade }

  // The back of the sheet, a shade off the page.
  var paperBack: UIColor {
    var (r, g, b, a): (CGFloat, CGFloat, CGFloat, CGFloat) = (0, 0, 0, 0)
    paper.getRed(&r, green: &g, blue: &b, alpha: &a)
    let (to, amount): (CGFloat, CGFloat) = isDark ? (1, 0.055) : (0, 0.028)
    return UIColor(red: r + (to - r) * amount, green: g + (to - g) * amount, blue: b + (to - b) * amount, alpha: 1)
  }
}

// The share of a fade in which the old words go, and the new ones come.
private let fadeShare: CGFloat = 0.52

private func black(_ alpha: CGFloat) -> CGColor { UIColor(white: 0, alpha: min(max(alpha, 0), 0.9)).cgColor }
private func white(_ alpha: CGFloat) -> CGColor { UIColor(white: 1, alpha: min(max(alpha, 0), 1)).cgColor }

// Shades running away from a line, always square to it. (A gradient layer
// over the whole page would skew them: it works in the layer's proportions.)
private final class FoldShade: CAGradientLayer {
  override init() {
    super.init()
    startPoint = CGPoint(x: 0, y: 0.5)
    endPoint = CGPoint(x: 1, y: 0.5)
    anchorPoint = CGPoint(x: 0, y: 0.5)
  }

  override init(layer: Any) { super.init(layer: layer) }
  required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

  func place(at point: CGPoint, angle: CGFloat, length: CGFloat, breadth: CGFloat, colors: [CGColor], stops: [CGFloat]) {
    setAffineTransform(.identity)
    bounds = CGRect(x: 0, y: 0, width: length, height: breadth)
    position = point
    setAffineTransform(CGAffineTransform(rotationAngle: angle))
    self.colors = colors
    locations = stops.map { NSNumber(value: Double($0)) }
  }
}

// One page of the pager and the sheet it is drawn on. The page inside is
// drawn once; a turn only moves and masks layers.
final class PageTurnSheet: UIView {
  let pageView = ReaderPageView(frame: .zero)
  // The header's room above the page. The page is laid out below it, but the
  // sheet that turns reaches to the top of the screen, bare paper there.
  var room: CGFloat = 0

  // The sheet's face: the page, and the paper above it.
  private let face = UIView()
  private let keptMask = CAShapeLayer()
  // Shade over the page (flip, cover).
  private let wash = CAGradientLayer()
  private let edgeShade = FoldShade()
  // The curl: the shadow on the page beneath, then the folded part.
  private let beneathClip = CALayer()
  private let beneathMask = CAShapeLayer()
  private let beneathShade = FoldShade()
  private let flapShadow = CAShapeLayer()
  private let flap = CALayer()
  private let flapMask = CAShapeLayer()
  private let flapPage = CALayer()
  private let flapShade = FoldShade()
  private var turning = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    face.addSubview(pageView)
    addSubview(face)
    beneathClip.mask = beneathMask
    beneathClip.addSublayer(beneathShade)
    flap.mask = flapMask
    flapPage.opacity = 0.13
    flap.addSublayer(flapPage)
    flap.addSublayer(flapShade)
    flapShadow.shadowOffset = .zero
    flapShadow.shadowColor = UIColor.black.cgColor
    flapShadow.shadowRadius = 9
    for extra in [wash, edgeShade, beneathClip, flapShadow, flap] {
      extra.isHidden = true
      layer.addSublayer(extra)
    }
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

  override func layoutSubviews() {
    super.layoutSubviews()
    let page = CGRect(x: 0, y: room, width: bounds.width, height: max(0, bounds.height - room))
    if face.frame != bounds { face.frame = bounds }
    if pageView.frame != page { pageView.frame = page }
  }

  // Fills `area` and the room above it, hung by its left edge so a flip
  // swings on it.
  func fill(_ page: CGRect) {
    guard !turning else { return }
    let area = CGRect(x: page.minX, y: page.minY - room, width: page.width, height: page.height + room)
    layer.anchorPoint = CGPoint(x: 0, y: 0.5)
    bounds = CGRect(origin: .zero, size: area.size)
    layer.position = CGPoint(x: area.minX, y: area.midY)
    setNeedsLayout()
  }

  func rest() {
    guard turning else { return }
    turning = false
    still {
      layer.transform = CATransform3DIdentity
      alpha = 1
      face.layer.mask = nil
      face.backgroundColor = nil
      flapPage.contents = nil
      for extra in [wash, edgeShade, beneathClip, flapShadow, flap] { extra.isHidden = true }
    }
  }

  // `position`: where the pager has this page, in pages from the one in full
  // view. The page before it (negative) is the one that moves; the page after
  // lies beneath.
  func turn(_ look: PageTurnLook, position: CGFloat) {
    let lifted = CATransform3DMakeTranslation(0, -look.lift, 0)
    // In points, not as a share of the page: both pages must come to rest on
    // the same frame. If the one on top settles first, it drops below the
    // other, which then flashes up over it.
    let along = look.vertical ? bounds.height - room : bounds.width
    guard look.style != .slide, abs(position) * along > 0.1, (1 - abs(position)) * along > 0.1, bounds.width > 0 else {
      rest()
      still {
        layer.transform = lifted
        // Above and below the page in view its neighbours wait, and the pager
        // doesn't clip them where sheets reach past it.
        alpha = look.vertical && look.turnsSheets && abs(position) > 0.5 ? 0 : 1
      }
      return
    }
    turning = true
    alpha = 1
    face.backgroundColor = look.turnsSheets ? look.paper : nil
    let size = bounds.size
    let beneath = position > 0
    let turned = beneath ? 1 - position : -position
    let left = 1 - turned
    let depth: CGFloat = look.isDark ? 2.1 : 1
    // A shadow fades as the sheet that drops it leaves, or it would still be
    // there, whole, when the sheet is gone.
    let drop = depth * min(1, left / 0.2)
    still {
      for extra in [wash, edgeShade, beneathClip, flapShadow, flap] { extra.isHidden = true }
      // Held in place against the pager's own movement, but for the sheet
      // that is meant to slide.
      let held = look.vertical
        ? CATransform3DMakeTranslation(0, -position * (size.height - room) - look.lift, 0)
        : CATransform3DMakeTranslation(-position * size.width, 0, 0)
      layer.transform = held
      if (look.style != .curl && look.style != .fold) || beneath { face.layer.mask = nil }
      switch look.style {
      case .slide:
        break
      case .fade:
        alpha = min(max(1 - abs(position) / fadeShare, 0), 1)
      case .cover where beneath:
        shadeAcross([black(0.07 * depth * left), black(0.07 * depth * left)])
        edgeShade.isHidden = false
        edgeShade.place(
          at: CGPoint(x: size.width * left, y: size.height / 2), angle: 0, length: 26, breadth: size.height,
          colors: [black(0.17 * drop), black(0.05 * drop), black(0)], stops: [0, 0.35, 1]
        )
      case .cover:
        layer.transform = CATransform3DIdentity
      case .flip where beneath:
        shadeAcross([black(0.3 * depth * left), black(0.05 * depth * left)])
      case .flip:
        var eye = CATransform3DIdentity
        eye.m34 = -1 / (size.width * 3.85)
        layer.transform = CATransform3DConcat(CATransform3DRotate(eye, -.pi / 2 * turned, 0, 1, 0), held)
        shadeAcross([black(0.34 * turned), black(0.1 * turned)])
      case .rise where beneath:
        shadeAcross([black(0.07 * depth * left), black(0.07 * depth * left)])
        edgeShade.isHidden = false
        edgeShade.place(
          at: CGPoint(x: size.width / 2, y: size.height * left), angle: .pi / 2, length: 26, breadth: size.width,
          colors: [black(0.17 * drop), black(0.05 * drop), black(0)], stops: [0, 0.35, 1]
        )
      case .rise:
        // The room above the page is to be cleared as well.
        layer.transform = CATransform3DMakeTranslation(0, -turned * room - look.lift, 0)
      case .swing where beneath:
        shadeAcross([black(0.28 * depth * left), black(0.05 * depth * left)], down: true)
      case .swing:
        // Hung by the middle of its top edge, and turned so far that its lower
        // edge rises with the finger.
        var eye = CATransform3DIdentity
        eye.m34 = -1 / (size.height * 4)
        // Eased in over the first few percent: a page one point from flat would
        // otherwise be tilted enough to show, and drop into place at the end.
        let ease: CGFloat = 0.05
        let angle = acos(1 - turned) * sqrt(turned * (1 + ease) / (turned + ease))
        let toHinge = CATransform3DMakeTranslation(-size.width / 2, size.height / 2, 0)
        let swung = CATransform3DConcat(toHinge, CATransform3DRotate(eye, angle, 1, 0, 0))
        layer.transform = CATransform3DConcat(
          CATransform3DConcat(swung, CATransform3DMakeTranslation(size.width / 2, -size.height / 2, 0)), held
        )
        shadeAcross([black(0.3 * turned), black(0.08 * turned)], down: true)
      case .fold where beneath, .curl where beneath:
        break
      case .fold:
        foldUp(look, turned: turned, size: size)
      case .curl:
        curl(look, turned: turned, size: size)
      }
    }
  }

  private func still(_ changes: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    changes()
    CATransaction.commit()
  }

  private func shadeAcross(_ colors: [CGColor], down: Bool = false) {
    wash.isHidden = false
    wash.startPoint = down ? CGPoint(x: 0.5, y: 0) : CGPoint(x: 0, y: 0.5)
    wash.endPoint = down ? CGPoint(x: 0.5, y: 1) : CGPoint(x: 1, y: 0.5)
    wash.frame = bounds
    wash.colors = colors
  }

  // The sheet folds along the line half way between its corner and where the
  // corner has been carried to.
  private func curl(_ look: PageTurnLook, turned t: CGFloat, size: CGSize) {
    let w = size.width
    let h = size.height
    let corner = CGPoint(x: w, y: look.fromBottom ? h : 0)
    let lift = look.hold * w * 0.62 * sqrt(t * (1 - t)) * (look.fromBottom ? -1 : 1)
    let heldAt = CGPoint(x: w - 2 * w * t, y: corner.y + lift)
    let far = hypot(heldAt.x - corner.x, heldAt.y - corner.y)
    guard far > 0.5 else {
      face.layer.mask = nil
      return
    }
    // Unit normal of the fold, pointing at the part that lies flat.
    let nx = (heldAt.x - corner.x) / far
    let ny = (heldAt.y - corner.y) / far
    let mid = CGPoint(x: (heldAt.x + corner.x) / 2, y: (heldAt.y + corner.y) / 2)
    fold(look, at: mid, nx: nx, ny: ny, far: far, leaving: min(1, (1 - t) / 0.2), size: size)
  }

  // The bottom edge comes up and over the top; the fold is half way between it
  // and where it lay, a touch slanted by the finger.
  private func foldUp(_ look: PageTurnLook, turned: CGFloat, size: CGSize) {
    let far = 2 * size.height * turned
    guard far > 0.5 else {
      face.layer.mask = nil
      return
    }
    let slant = look.side * 0.085 * sin(.pi * min(1, turned * 1.1))
    fold(look, at: CGPoint(x: size.width / 2, y: size.height - far / 2), nx: sin(slant), ny: -cos(slant), far: far, leaving: min(1, (1 - turned) / 0.2), size: size)
  }

  // Folds the sheet along the line through `mid` whose normal (nx, ny) points
  // at the part that lies flat; `far` is how far its edge has been carried.
  // Before the line the page lies flat; past it the page beneath shows; the
  // folded part is the same page, mirrored in the line, seen from the back.
  private func fold(_ look: PageTurnLook, at mid: CGPoint, nx: CGFloat, ny: CGFloat, far: CGFloat, leaving: CGFloat, size: CGSize) {
    let w = size.width
    let h = size.height
    let lifted = half(of: size, at: mid, nx: -nx, ny: -ny)
    let away = atan2(-ny, -nx)
    let breadth = 2 * (w + h)
    let reach = min(1, far / 160)
    let drop = reach * leaving

    keptMask.frame = bounds
    keptMask.path = half(of: size, at: mid, nx: nx, ny: ny)
    face.layer.mask = keptMask

    beneathClip.isHidden = false
    beneathClip.frame = bounds
    beneathMask.frame = bounds
    beneathMask.path = lifted
    beneathShade.place(
      at: mid, angle: away, length: 90, breadth: breadth,
      colors: look.isDark ? [black(0.62 * drop), black(0.3 * drop), black(0)] : [black(0.25 * drop), black(0.11 * drop), black(0)],
      stops: [0, 0.26, 1]
    )

    let offset = 2 * (mid.x * nx + mid.y * ny)
    let mirror = CGAffineTransform(
      a: 1 - 2 * nx * nx, b: -2 * nx * ny, c: -2 * nx * ny, d: 1 - 2 * ny * ny, tx: offset * nx, ty: offset * ny
    )
    for folded in [flapShadow, flap] {
      folded.isHidden = false
      folded.setAffineTransform(.identity)
      // Hung by the page's origin, which the mirror is worked out from.
      folded.anchorPoint = .zero
      folded.bounds = bounds
      folded.position = .zero
      folded.setAffineTransform(mirror)
    }
    flapShadow.path = lifted
    flapShadow.fillColor = look.paperBack.cgColor
    flapShadow.shadowPath = lifted
    flapShadow.shadowOpacity = Float((look.isDark ? 0.6 : 0.2) * reach)
    flapMask.frame = bounds
    flapMask.path = lifted
    flap.backgroundColor = look.paperBack.cgColor
    flapPage.frame = pageView.frame
    if flapPage.contents == nil { flapPage.contents = pageView.layer.contents }
    let length = max(far / 2, 74)
    flapShade.place(
      at: mid, angle: away, length: length, breadth: breadth,
      colors: look.isDark
        ? [black(0.5), black(0.16), white(0.09), white(0.02), black(0.14)]
        : [black(0.22), black(0.09), white(0.55), white(0), black(0.055)],
      stops: [0, 9 / length, 30 / length, 72 / length, 1]
    )
  }

  // The part of the page on the side of the fold that (nx, ny) points to.
  private func half(of size: CGSize, at mid: CGPoint, nx: CGFloat, ny: CGFloat) -> CGPath {
    let corners = [CGPoint.zero, CGPoint(x: size.width, y: 0), CGPoint(x: size.width, y: size.height), CGPoint(x: 0, y: size.height)]
    let side = { (p: CGPoint) in (p.x - mid.x) * nx + (p.y - mid.y) * ny }
    var outline: [CGPoint] = []
    for (i, from) in corners.enumerated() {
      let to = corners[(i + 1) % 4]
      let a = side(from)
      let b = side(to)
      if a >= 0 { outline.append(from) }
      if a * b < 0 {
        let u = a / (a - b)
        outline.append(CGPoint(x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u))
      }
    }
    let path = CGMutablePath()
    if outline.count > 2 {
      path.addLines(between: outline)
      path.closeSubpath()
    }
    return path
  }
}
