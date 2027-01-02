package expo.modules.nativeepubreader

import android.animation.ValueAnimator
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import android.view.animation.PathInterpolator
import androidx.annotation.RequiresApi
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The magnifier over the finger while text is being held or a selection handle
 * dragged: the words under the finger, a third larger. The reader draws it over
 * itself from its own display lists, so nothing is copied and the words stay
 * sharp.
 */
@RequiresApi(Build.VERSION_CODES.Q)
internal class SelectionLens(private val host: View) {
  private val density = host.resources.displayMetrics.density
  private val lensWidth = 176f * density
  private val lensHeight = 60f * density
  private val corner = lensHeight / 2f
  private val gapAboveFinger = 30f * density
  private val edge = 8f * density

  private val face = RenderNode("selectionLens")
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  // How far in it is: 0 gone, 1 fully there.
  private var presence = 0f
  private var animator: ValueAnimator? = null
  private var showing = false
  private var fingerX = 0f
  private var targetTop = 0f
  private var top = 0f
  private var targetLineY = 0f
  private var lineY = 0f
  private var left = 0f
  private var minTop = 0f

  val isVisible: Boolean get() = presence > 0.01f

  init {
    val outline = Outline().apply {
      setRoundRect(0, 0, lensWidth.toInt(), lensHeight.toInt(), corner)
      alpha = 1f
    }
    face.setPosition(0, 0, lensWidth.toInt(), lensHeight.toInt())
    face.setOutline(outline)
    face.setClipToOutline(true)
    face.setElevation(9f * density)
  }

  /** The finger is at (x, y); the line of text it is on is centred on `lineCenterY`. */
  fun moveTo(x: Float, y: Float, lineCenterY: Float, minTop: Float) {
    this.minTop = minTop
    fingerX = x
    targetLineY = lineCenterY
    left = (x - lensWidth / 2f).coerceIn(edge, max(edge, host.width - lensWidth - edge))
    targetTop = max(minTop + edge, min(y, lineCenterY) - gapAboveFinger - lensHeight)
    if (!showing) {
      showing = true
      top = targetTop
      lineY = targetLineY
      run(to = 1f, millis = 210L, curve = PathInterpolator(0.2f, 1.25f, 0.4f, 1f))
    }
    host.invalidate()
  }

  fun dismiss() {
    if (!showing) return
    showing = false
    run(to = 0f, millis = 130L, curve = PathInterpolator(0.4f, 0f, 1f, 1f))
  }

  /** Where it is now, in the host's coordinates: what the menu grows out of. */
  fun bounds(): RectF? = if (showing) RectF(left, top, left + lensWidth, top + lensHeight) else null

  fun cancel() {
    animator?.cancel()
    showing = false
    presence = 0f
  }

  private fun run(to: Float, millis: Long, curve: PathInterpolator) {
    animator?.cancel()
    animator = ValueAnimator.ofFloat(presence, to).apply {
      duration = millis
      interpolator = curve
      addUpdateListener {
        presence = it.animatedValue as Float
        host.invalidate()
      }
      start()
    }
  }

  fun draw(canvas: Canvas, page: Int, dark: Boolean, drawContent: (Canvas) -> Unit) {
    if (!isVisible || !canvas.isHardwareAccelerated) return
    // A change of line glides; along a line it stays with the finger.
    top += (targetTop - top) * LINE_GLIDE
    lineY += (targetLineY - lineY) * LINE_GLIDE
    if (abs(targetTop - top) > 0.5f || abs(targetLineY - lineY) > 0.5f) {
      host.postInvalidateOnAnimation()
    } else {
      top = targetTop
      lineY = targetLineY
    }

    val inside = face.beginRecording()
    try {
      inside.drawColor(page)
      val saved = inside.save()
      inside.translate(lensWidth / 2f, lensHeight / 2f)
      inside.scale(ZOOM, ZOOM)
      inside.translate(-fingerX, -lineY)
      drawContent(inside)
      inside.restoreToCount(saved)
      // On dark paper the shadow doesn't show, so the face is lifted a little.
      if (dark) inside.drawColor(Color.argb(0x14, 0xff, 0xff, 0xff))
      drawEdge(inside, dark)
    } finally {
      face.endRecording()
    }

    val scale = 0.5f + 0.5f * presence
    face.setPivotX((fingerX - left).coerceIn(0f, lensWidth))
    face.setPivotY(lensHeight + gapAboveFinger / 2f)
    face.setScaleX(scale)
    face.setScaleY(scale)
    face.setAlpha(presence.coerceIn(0f, 1f))
    face.setTranslationX(left)
    face.setTranslationY(top)
    canvas.enableZ()
    canvas.drawRenderNode(face)
    canvas.disableZ()
  }

  private fun drawEdge(canvas: Canvas, dark: Boolean) {
    val hair = max(1f, density / 2f)
    line.strokeWidth = hair
    line.color = if (dark) Color.argb(0x3d, 0xff, 0xff, 0xff) else Color.argb(0x33, 0x20, 0x26, 0x31)
    val at = hair / 2f
    canvas.drawRoundRect(at, at, lensWidth - at, lensHeight - at, corner - at, corner - at, line)
  }

  private companion object {
    const val ZOOM = 1.35f
    const val LINE_GLIDE = 0.34f
  }
}
