package expo.modules.nativeepubreader

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.viewpager2.widget.ViewPager2
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

// The share of a fade in which the old words go, and the new ones come.
private const val FADE_SHARE = 0.52f

// How a page leaves when the reader turns it (paged mode).
enum class PageTurnStyle {
  SLIDE, // pages side by side: the pager's own motion
  CURL, // the corner lifts and folds over, like paper
  FLIP, // the page swings over on its left edge
  COVER, // the page slides off the one lying beneath it
  // Up over the top, like a clipboard's pages (the pager runs up and down):
  FOLD, // the bottom edge comes up and the page folds over
  SWING, // the page swings up on its top edge
  RISE, // the page slides up off the one lying beneath it
  FADE; // the words change in place (focus mode's lone sentences)

  val goesUp: Boolean
    get() = this == FOLD || this == SWING || this == RISE

  companion object {
    fun from(name: String?): PageTurnStyle =
      values().firstOrNull { it.name.equals(name?.trim(), ignoreCase = true) } ?: SLIDE
  }
}

// What the turning pages share: the style, the paper's colours and the corner
// the finger took hold of.
class PageTurnLook {
  var style = PageTurnStyle.SLIDE
  var paper = Color.WHITE
  var isDark = false
  // The pager runs up and down rather than sideways.
  var vertical = false
  // The fold starts from the bottom right corner, or the top one when the
  // finger came down near the top; `hold` is how far from the middle (0..1).
  var fromBottom = true
  var hold = 0.55f
  // How far to the right of the middle it took hold (-1..1): a page folding up
  // slants a little towards that side.
  var side = 0.3f
  // The screen above the pages. They are laid out below the header, but the
  // sheet that turns reaches to the top.
  var room = 0
  // How far the pages are moved up to clear an open panel. Done here and not
  // by moving the pager, which would shift under the finger.
  var lift = 0f

  val turnsSheets: Boolean
    get() = style != PageTurnStyle.SLIDE && style != PageTurnStyle.FADE

  // The back of the sheet, a shade off the page.
  val paperBack: Int
    get() = mix(paper, if (isDark) Color.WHITE else Color.BLACK, if (isDark) 0.055f else 0.028f)

  private fun mix(from: Int, to: Int, amount: Float): Int {
    fun channel(a: Int, b: Int) = (a + (b - a) * amount).toInt().coerceIn(0, 255)
    return Color.rgb(
      channel(Color.red(from), Color.red(to)),
      channel(Color.green(from), Color.green(to)),
      channel(Color.blue(from), Color.blue(to))
    )
  }
}

// Turned so far that its lower edge rises with the finger. Eased in over the
// first few percent: by that rule alone a page one pixel from flat is already
// tilted enough to show, and would drop into place at the end of a turn back.
private fun swingAngle(turned: Float): Float =
  acos(1f - turned) * sqrt(turned * (1f + SWING_EASE) / (turned + SWING_EASE))

private const val SWING_EASE = 0.05f

// Places the two pages in view for every step of a turn, by hand or not. The
// earlier page is always the one that moves: it leaves going forward and comes
// back going back.
// `roomAbove` says how far down the screen the pages start (it is lent an array
// to measure with).
class PageTurnTransformer(
  private val look: PageTurnLook,
  private val roomAbove: (IntArray) -> Int
) : ViewPager2.PageTransformer {
  private val place = IntArray(2)

  override fun transformPage(view: View, position: Float) {
    if (look.turnsSheets) look.room = roomAbove(place).coerceAtLeast(0)
    (view as? PageTurnFrame)?.turn(look, position)
  }
}

// One page of the pager. The page inside is drawn once and reused through the
// turn (its display list is replayed), so no text is laid out or drawn again
// while the sheet moves.
class PageTurnFrame(context: Context) : FrameLayout(context) {
  private var look: PageTurnLook? = null
  // How far the page over this spot has turned, 0..1; 0 when at rest.
  private var turned = 0f
  // This page is the one lying beneath.
  private var beneath = false

  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val kept = Path()
  private val lifted = Path()
  private val mirror = Matrix()
  private val mirrorValues = FloatArray(9)

  init {
    outlineProvider = null
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
  }

  fun rest() {
    look = null
    turned = 0f
    beneath = false
    translationX = 0f
    translationY = 0f
    translationZ = 0f
    alpha = 1f
    rotationX = 0f
    rotationY = 0f
    invalidate()
  }

  fun turn(look: PageTurnLook, position: Float) {
    // In pixels, not as a share of the page: both pages must come to rest on
    // the same frame. If the one on top settles first, it drops below the other,
    // which then flashes up over it.
    val along = (if (look.vertical) height else width).toFloat()
    val moving = look.style != PageTurnStyle.SLIDE && abs(position) * along > 0.5f && (1f - abs(position)) * along > 0.5f
    if (!moving || width == 0) {
      if (this.look != null) rest()
      // Above and below the page in view its neighbours wait, and the pager
      // doesn't clip them where sheets reach past it.
      alpha = if (look.vertical && look.turnsSheets && abs(position) > 0.5f) 0f else 1f
      translationY = -look.lift
      return
    }
    this.look = look
    beneath = position > 0f
    if (look.style == PageTurnStyle.FADE) {
      // Both pages in place, the old words gone before the new ones come.
      if (look.vertical) translationY = -position * height - look.lift else translationX = -position * width
      alpha = (1f - abs(position) / FADE_SHARE).coerceIn(0f, 1f)
      return
    }
    turned = if (beneath) 1f - position else -position
    translationZ = if (beneath) 0f else 1f
    alpha = 1f
    if (look.vertical) {
      turnUp(look, position)
      invalidate()
      return
    }
    // Held in place against the pager's own movement, but for the sheet that
    // is meant to slide.
    translationX = if (!beneath && look.style == PageTurnStyle.COVER) 0f else -position * width
    if (!beneath && look.style == PageTurnStyle.FLIP) {
      pivotX = 0f
      pivotY = height / 2f
      // The eye at about four page widths (the camera counts in 1/72 inch).
      cameraDistance = width * 3.85f * resources.displayMetrics.densityDpi / 72f
      rotationY = -90f * turned
    } else {
      rotationY = 0f
    }
    invalidate()
  }

  private fun turnUp(look: PageTurnLook, position: Float) {
    val rises = !beneath && look.style == PageTurnStyle.RISE
    // The sheet that slides has the room above the page to clear as well.
    translationY = (if (rises) -turned * look.room else -position * height) - look.lift
    if (!beneath && look.style == PageTurnStyle.SWING) {
      pivotX = width / 2f
      pivotY = -look.room.toFloat()
      cameraDistance = sheetHeight * 4f * resources.displayMetrics.densityDpi / 72f
      rotationX = Math.toDegrees(swingAngle(turned).toDouble()).toFloat()
    } else {
      rotationX = 0f
    }
  }

  override fun dispatchDraw(canvas: Canvas) {
    val look = look
    if (look == null || !look.turnsSheets) {
      super.dispatchDraw(canvas)
      return
    }
    // From here on y = 0 is the top of the sheet, `room` above the page.
    canvas.save()
    canvas.translate(0f, -look.room.toFloat())
    when {
      look.style == PageTurnStyle.CURL && !beneath -> drawCurl(canvas, look)
      look.style == PageTurnStyle.FOLD && !beneath -> drawFoldUp(canvas, look)
      else -> {
        drawSheet(canvas, look)
        shadeSheet(canvas, look)
      }
    }
    canvas.restore()
  }

  // A shadow fades as the sheet that drops it leaves, or it would still be
  // there, whole, when the sheet is gone.
  private val leaving: Float
    get() = min(1f, (1f - turned) / 0.2f)

  private val sheetHeight: Float
    get() = height.toFloat() + (look?.room ?: 0)

  // The page, with bare paper in the room above it.
  private fun drawSheet(canvas: Canvas, look: PageTurnLook) {
    val page = getChildAt(0) ?: return
    val room = look.room.toFloat()
    if (room > 0f) {
      paint.color = look.paper
      canvas.drawRect(0f, 0f, width.toFloat(), room, paint)
      paint.color = Color.BLACK
    }
    canvas.save()
    canvas.translate(0f, room)
    drawChild(canvas, page, drawingTime)
    canvas.restore()
  }

  private fun shadeSheet(canvas: Canvas, look: PageTurnLook) {
    val depth = if (look.isDark) 2.1f else 1f
    val left = 1f - turned
    val w = width.toFloat()
    val h = sheetHeight
    when {
      look.style == PageTurnStyle.RISE && beneath -> {
        wash(canvas, black(0.07f * depth * left))
        val edge = h * left
        down(canvas, edge, edge + dp(26f),
          intArrayOf(black(0.17f * depth * leaving), black(0.05f * depth * leaving), 0), floatArrayOf(0f, 0.35f, 1f))
      }
      look.style == PageTurnStyle.SWING && beneath ->
        down(canvas, 0f, h, intArrayOf(black(0.28f * depth * left), black(0.05f * depth * left)), null)
      look.style == PageTurnStyle.SWING ->
        down(canvas, 0f, h, intArrayOf(black(0.3f * turned), black(0.08f * turned)), null)
      look.style == PageTurnStyle.COVER && beneath -> {
        wash(canvas, black(0.07f * depth * left))
        // The edge of the sheet above, and its shadow.
        val edge = w * left
        gradient(canvas, edge, 0f, edge + dp(26f), 0f, edge, edge + dp(26f),
          intArrayOf(black(0.17f * depth * leaving), black(0.05f * depth * leaving), 0), floatArrayOf(0f, 0.35f, 1f))
      }
      look.style == PageTurnStyle.FLIP && beneath ->
        gradient(canvas, 0f, 0f, w, 0f, 0f, w,
          intArrayOf(black(0.3f * depth * left), black(0.05f * depth * left)), null)
      look.style == PageTurnStyle.FLIP ->
        gradient(canvas, 0f, 0f, w, 0f, 0f, w, intArrayOf(black(0.34f * turned), black(0.1f * turned)), null)
    }
  }

  // The curl: the sheet folds along the line half way between its corner and
  // where the corner has been carried to.
  private fun drawCurl(canvas: Canvas, look: PageTurnLook) {
    val w = width.toFloat()
    val h = sheetHeight
    val t = turned
    val cornerY = if (look.fromBottom) h else 0f
    val raise = look.hold * w * 0.62f * sqrt(t * (1f - t)) * (if (look.fromBottom) -1f else 1f)
    val heldX = w - 2f * w * t
    val heldY = cornerY + raise
    val far = hypot(heldX - w, heldY - cornerY)
    if (far < 0.5f) {
      drawSheet(canvas, look)
      return
    }
    // Unit normal of the fold, pointing at the part that lies flat.
    val nx = (heldX - w) / far
    val ny = (heldY - cornerY) / far
    drawFolded(canvas, look, (heldX + w) / 2f, (heldY + cornerY) / 2f, nx, ny, far, cornerY)
  }

  // The bottom edge comes up and over the top; the fold is half way between it
  // and where it lay, a touch slanted by the finger.
  private fun drawFoldUp(canvas: Canvas, look: PageTurnLook) {
    val h = sheetHeight
    val far = 2f * h * turned
    if (far < 0.5f) {
      drawSheet(canvas, look)
      return
    }
    val slant = look.side * 0.085f * sin(PI.toFloat() * min(1f, turned * 1.1f))
    drawFolded(canvas, look, width / 2f, h - far / 2f, sin(slant), -cos(slant), far, h)
  }

  // A sheet folded along the line through (midX, midY), whose normal (nx, ny)
  // points at the part that lies flat; `far` is how far its edge has been
  // carried. Before the line the page lies flat; past it the page beneath
  // shows; the folded part is the same page, mirrored in the line, seen from
  // the back.
  private fun drawFolded(
    canvas: Canvas, look: PageTurnLook, midX: Float, midY: Float, nx: Float, ny: Float, far: Float, cornerY: Float
  ) {
    val w = width.toFloat()
    val h = sheetHeight
    halfPage(kept, w, h, midX, midY, nx, ny)
    halfPage(lifted, w, h, midX, midY, -nx, -ny)

    val reach = min(1f, far / dp(160f))
    val dark = look.isDark

    if (!kept.isEmpty) {
      canvas.save()
      canvas.clipPath(kept)
      drawSheet(canvas, look)
      canvas.restore()
    }

    // The shadow the fold drops on the page beneath.
    val drop = reach * leaving
    canvas.save()
    canvas.clipPath(lifted)
    alongFold(
      canvas, midX, midY, -nx, -ny, w, h, dp(90f),
      if (dark) intArrayOf(black(0.62f * drop), black(0.3f * drop), 0) else intArrayOf(black(0.25f * drop), black(0.11f * drop), 0),
      floatArrayOf(0f, 0.26f, 1f)
    )
    canvas.restore()

    val offset = 2f * (midX * nx + midY * ny)
    mirrorValues[0] = 1f - 2f * nx * nx
    mirrorValues[1] = -2f * nx * ny
    mirrorValues[2] = offset * nx
    mirrorValues[3] = -2f * nx * ny
    mirrorValues[4] = 1f - 2f * ny * ny
    mirrorValues[5] = offset * ny
    mirrorValues[6] = 0f
    mirrorValues[7] = 0f
    mirrorValues[8] = 1f
    mirror.setValues(mirrorValues)

    canvas.save()
    canvas.concat(mirror)
    // The folded part's own shadow, past its two free edges.
    val soft = dp(18f)
    val shade = intArrayOf(black((if (dark) 0.42f else 0.13f) * reach), 0)
    val upward = look.style == PageTurnStyle.FOLD
    if (!upward) {
      val foldAtEdge = foldCrossing(w, midX, midY, nx, ny, h)
      canvas.save()
      canvas.clipRect(w, min(foldAtEdge, cornerY), w + soft, max(foldAtEdge, cornerY))
      gradient(canvas, w, 0f, w + soft, 0f, w, w + soft, shade, null)
      canvas.restore()
    }
    if (abs(ny) > 0.01f) {
      val outward = if (upward || look.fromBottom) 1f else -1f
      val startX = if (upward) 0f else midX + (midY - cornerY) * ny / nx
      paint.shader = LinearGradient(0f, cornerY, 0f, cornerY + outward * soft, shade, null, Shader.TileMode.CLAMP)
      canvas.drawRect(
        startX.coerceIn(0f, w), min(cornerY, cornerY + outward * soft),
        w, max(cornerY, cornerY + outward * soft), paint
      )
      paint.shader = null
    }

    canvas.clipPath(lifted)
    canvas.drawColor(look.paperBack)
    drawSheet(canvas, look)
    // The print shows through only faintly.
    canvas.drawColor((look.paperBack and 0x00FFFFFF) or (0xDE shl 24))
    val half = max(far / 2f, dp(74f))
    alongFold(
      canvas, midX, midY, -nx, -ny, w, h, half,
      if (dark) intArrayOf(black(0.5f), black(0.16f), white(0.09f), white(0.02f), black(0.14f))
      else intArrayOf(black(0.22f), black(0.09f), white(0.55f), 0, black(0.055f)),
      floatArrayOf(0f, dp(9f) / half, dp(30f) / half, dp(72f) / half, 1f)
    )
    canvas.restore()
  }

  // The part of the page on the side of the fold that (nx, ny) points to.
  private fun halfPage(out: Path, w: Float, h: Float, midX: Float, midY: Float, nx: Float, ny: Float) {
    out.reset()
    val xs = floatArrayOf(0f, w, w, 0f)
    val ys = floatArrayOf(0f, 0f, h, h)
    fun side(x: Float, y: Float) = (x - midX) * nx + (y - midY) * ny
    var started = false
    fun add(x: Float, y: Float) {
      if (started) out.lineTo(x, y) else out.moveTo(x, y)
      started = true
    }
    for (i in 0..3) {
      val j = (i + 1) % 4
      val a = side(xs[i], ys[i])
      val b = side(xs[j], ys[j])
      if (a >= 0f) add(xs[i], ys[i])
      if (a * b < 0f) {
        val u = a / (a - b)
        add(xs[i] + (xs[j] - xs[i]) * u, ys[i] + (ys[j] - ys[i]) * u)
      }
    }
    if (started) out.close()
  }

  // Where the fold meets the page's right edge, within the page.
  private fun foldCrossing(x: Float, midX: Float, midY: Float, nx: Float, ny: Float, h: Float): Float {
    if (abs(ny) < 0.0001f) return if (look?.fromBottom == true) 0f else h
    return (midY - (x - midX) * nx / ny).coerceIn(0f, h)
  }

  // Shades running away from the fold along (ux, uy), `length` long.
  private fun alongFold(
    canvas: Canvas, midX: Float, midY: Float, ux: Float, uy: Float, w: Float, h: Float,
    length: Float, colors: IntArray, stops: FloatArray
  ) {
    paint.shader = LinearGradient(
      midX, midY, midX + ux * length, midY + uy * length, colors, stops, Shader.TileMode.CLAMP
    )
    canvas.drawRect(0f, 0f, w, h, paint)
    paint.shader = null
  }

  private fun gradient(
    canvas: Canvas, x0: Float, y0: Float, x1: Float, y1: Float,
    left: Float, right: Float, colors: IntArray, stops: FloatArray?
  ) {
    paint.shader = LinearGradient(x0, y0, x1, y1, colors, stops, Shader.TileMode.CLAMP)
    canvas.drawRect(left, 0f, right, sheetHeight, paint)
    paint.shader = null
  }

  // The same from `top` down to `bottom`, right across the sheet.
  private fun down(canvas: Canvas, top: Float, bottom: Float, colors: IntArray, stops: FloatArray?) {
    paint.shader = LinearGradient(0f, top, 0f, bottom, colors, stops, Shader.TileMode.CLAMP)
    canvas.drawRect(0f, top, width.toFloat(), bottom, paint)
    paint.shader = null
  }

  private fun wash(canvas: Canvas, color: Int) {
    paint.color = color
    canvas.drawRect(0f, 0f, width.toFloat(), sheetHeight, paint)
    paint.color = Color.BLACK
  }

  private fun black(alpha: Float): Int = Color.argb((alpha.coerceIn(0f, 0.9f) * 255).toInt(), 0, 0, 0)

  private fun white(alpha: Float): Int = Color.argb((alpha.coerceIn(0f, 1f) * 255).toInt(), 255, 255, 255)

  private fun dp(value: Float): Float = value * resources.displayMetrics.density
}
