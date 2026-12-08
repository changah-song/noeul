import CoreGraphics

// A word the reader just marked "I know this word" (from the lookup panel):
// its level colour settles the rest of the way back to the ink over fadeMs,
// while a few pixel sparks in that colour lift off the word and fade, as if
// the colour left it. After that it is drawn as plain text. Paint only.
// Mirrors KnownFade.kt on Android.
enum ReaderKnownFade {
  static let fadeMs: Double = 700
  // How far (pt) a spark rises, plus up to riseExtra more for some.
  static let rise: CGFloat = 12
  static let riseExtra: CGFloat = 8
  // One spark per this much (pt) of the word's width, within these bounds.
  static let sparkSpacing: CGFloat = 10
  static let minSparks = 3
  static let maxSparks = 7
  // Sparks start at different times, up to this share of the fade.
  static let sparkStagger: CGFloat = 0.3

  struct Spark {
    let x: CGFloat
    let y: CGFloat
    let alpha: CGFloat
  }

  // The fade's progress: 0 when marked, 1 once settled (and after).
  static func progress(elapsedMs: Double) -> CGFloat {
    CGFloat(min(max(elapsedMs / fadeMs, 0), 1))
  }

  private static func easeOut(_ t: CGFloat) -> CGFloat {
    let u = 1 - min(max(t, 0), 1)
    return 1 - u * u * u
  }

  // How far the word's colour has gone back toward the ink (0 none, 1 all),
  // starting from where a tap already settled it.
  static func inkAmount(tapSettle: CGFloat, progress: CGFloat) -> CGFloat {
    let start = min(max(tapSettle, 0), 1)
    return start + (1 - start) * easeOut(progress)
  }

  // Fixed pseudo-random 0...1 for a spark.
  private static func hash(_ a: Int, _ b: Int) -> CGFloat {
    CGFloat(((a &* 73856093) ^ (b &* 19349663)) & 0xffff) / 65535
  }

  // A word's term, as a seed for its sparks (stable across frames and runs).
  static func seed(_ term: String) -> Int {
    term.unicodeScalars.reduce(0) { ($0 &* 31) &+ Int($1.value) }
  }

  // The sparks over a word spanning left...right on one line, whose glyphs'
  // middle is at middleY, at `progress`.
  static func sparks(left: CGFloat, right: CGFloat, middleY: CGFloat, seed: Int, progress: CGFloat) -> [Spark] {
    guard progress > 0 && progress < 1 else { return [] }
    let width = max(0, right - left)
    let count = min(maxSparks, max(minSparks, Int(width / sparkSpacing)))
    var out: [Spark] = []
    for i in 0..<count {
      let start = hash(i + 1, seed) * sparkStagger
      let t = (progress - start) / (1 - start)
      guard t > 0 && t < 1 else { continue }
      let jitter = (hash(seed, i + 7) - 0.5) * 4
      let x = left + width * (CGFloat(i) + 0.5) / CGFloat(count) + jitter
      let lift = (rise + riseExtra * hash(seed, i + 13)) * easeOut(t)
      // In fast, out slowly.
      let alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85
      out.append(Spark(x: x, y: middleY - lift, alpha: min(max(alpha, 0), 1)))
    }
    return out
  }
}
