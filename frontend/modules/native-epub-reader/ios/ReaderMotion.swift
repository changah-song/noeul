import QuartzCore
import UIKit

// CSS-style cubic-bézier timing, for animations UIKit's curves can't express
// (the beam's scroll, its cross-fade).
struct CubicBezier {
  let x1: Double, y1: Double, x2: Double, y2: Double

  static let ease = CubicBezier(x1: 0.25, y1: 0.1, x2: 0.25, y2: 1)
  static let easeOutCubic = CubicBezier(x1: 0.33, y1: 1, x2: 0.68, y2: 1)
  static let panelLift = CubicBezier(x1: 0.22, y1: 0.61, x2: 0.36, y2: 1)
  static let selectionSlide = CubicBezier(x1: 0.2, y1: 0, x2: 0, y2: 1)

  private func sample(_ t: Double, _ a: Double, _ b: Double) -> Double {
    let u = 1 - t
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
  }

  // Progress (0...1) at time fraction x.
  func value(at x: Double) -> Double {
    let x = min(max(x, 0), 1)
    var lower = 0.0, upper = 1.0, t = x
    for _ in 0..<24 {
      let current = sample(t, x1, x2)
      if abs(current - x) < 1e-5 { break }
      if current < x { lower = t } else { upper = t }
      t = (lower + upper) / 2
    }
    return sample(t, y1, y2)
  }
}

// Runs a closure every frame for `duration`, with eased progress; a new run
// replaces the old one.
final class FrameAnimator {
  private var link: CADisplayLink?
  private var start: CFTimeInterval = 0
  private var duration: CFTimeInterval = 0
  private var curve = CubicBezier.ease
  private var step: ((Double) -> Void)?
  private var completion: (() -> Void)?

  var isRunning: Bool { link != nil }

  func run(duration: CFTimeInterval, curve: CubicBezier, step: @escaping (Double) -> Void, completion: (() -> Void)? = nil) {
    stop()
    guard duration > 0 else {
      step(1)
      completion?()
      return
    }
    self.duration = duration
    self.curve = curve
    self.step = step
    self.completion = completion
    start = CACurrentMediaTime()
    let link = CADisplayLink(target: self, selector: #selector(tick))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  func stop() {
    link?.invalidate()
    link = nil
    step = nil
    completion = nil
  }

  @objc private func tick() {
    let fraction = min((CACurrentMediaTime() - start) / duration, 1)
    step?(curve.value(at: fraction))
    if fraction >= 1 {
      let done = completion
      stop()
      done?()
    }
  }
}

// A picture of a view as it is now, laid over it, so whatever changes under it
// can be faded to rather than jumped to. One that is never told to go goes by
// itself.
final class ViewCover {
  private static let timeout: TimeInterval = 2
  private let picture: UIView
  private var fading = false
  // Where on the window the picture was taken.
  private let takenAt: CGPoint

  init?(over view: UIView) {
    guard view.bounds.width > 0, let picture = view.snapshotView(afterScreenUpdates: false) else { return nil }
    picture.isUserInteractionEnabled = false
    picture.frame = view.bounds
    view.addSubview(picture)
    self.picture = picture
    takenAt = view.convert(CGPoint.zero, to: nil)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) { [weak picture] in picture?.removeFromSuperview() }
  }

  // The view moved while it is covered (a reading mode with other room above
  // its text): the picture stays where it was on the screen.
  func keepInPlace() {
    guard let view = picture.superview else { return }
    picture.frame.origin = view.convert(takenAt, from: nil)
  }

  func fadeOut(duration: TimeInterval) {
    guard !fading else { return }
    fading = true
    let picture = picture
    let animator = UIViewPropertyAnimator(
      duration: duration,
      controlPoint1: CGPoint(x: 0.2, y: 0.8),
      controlPoint2: CGPoint(x: 0.2, y: 1)
    ) { picture.alpha = 0 }
    animator.addCompletion { _ in picture.removeFromSuperview() }
    animator.startAnimation()
  }
}

// Calls back once a few frames in a row have come on time: whatever was being
// drawn is on screen, and an animation begun now is seen from its start.
final class FrameSettle {
  private static let framesInARow = 3
  private static let longestWait: CFTimeInterval = 0.5
  private var link: CADisplayLink?
  private var settled: (() -> Void)?
  private let began = CACurrentMediaTime()
  private var last: CFTimeInterval = 0
  private var onTime = 0

  init(_ settled: @escaping () -> Void) {
    self.settled = settled
    let link = CADisplayLink(target: self, selector: #selector(tick))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  // Ends the wait early; the callback still runs.
  func cancel() {
    link?.invalidate()
    link = nil
    let callback = settled
    settled = nil
    callback?()
  }

  @objc private func tick(_ link: CADisplayLink) {
    let late = last > 0 && link.timestamp - last > link.duration * 1.5
    onTime = late ? 0 : onTime + 1
    last = link.timestamp
    if onTime > Self.framesInARow || CACurrentMediaTime() - began > Self.longestWait { cancel() }
  }
}

// The whole screen changing at once (light, sepia, dark): see
// services/crossfade.js. Sheets are drawn in the same window, so one picture
// covers them too. Main thread only.
enum ScreenCrossfade {
  private static var cover: ViewCover?
  private static var settling: FrameSettle?

  static func begin() {
    let windows = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .flatMap(\.windows)
    cover = (windows.first(where: \.isKeyWindow) ?? windows.first).flatMap { ViewCover(over: $0) }
  }

  static func finish(duration: TimeInterval, started: @escaping () -> Void) {
    let finished = cover
    cover = nil
    settling?.cancel()
    settling = FrameSettle {
      settling = nil
      finished?.fadeOut(duration: duration)
      started()
    }
  }
}
