package expo.modules.nativeepubreader

import android.animation.ValueAnimator
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.util.Log
import android.view.View
import android.view.animation.PathInterpolator
import androidx.annotation.RequiresApi
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The drop of glass over the finger while text is being held or a selection
 * handle dragged: the words under the finger, a third larger, bent a little
 * towards the rim (Android 13). The reader draws it over itself from its own
 * display lists, so nothing is copied and the words stay sharp.
 */
@RequiresApi(Build.VERSION_CODES.Q)
internal class SelectionLens(private val host: View) {
  private val density = host.resources.displayMetrics.density
  private val lensWidth = 176f * density
  private val lensHeight = 60f * density
  private val corner = lensHeight / 2f
  private val gapAboveFinger = 30f * density
  private val edge = 8f * density

  private val glass = RenderNode("selectionLens")
  private val content = RenderNode("selectionLensContent")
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
    glass.setPosition(0, 0, lensWidth.toInt(), lensHeight.toInt())
    glass.setOutline(outline)
    glass.setClipToOutline(true)
    glass.setElevation(9f * density)
    content.setPosition(0, 0, lensWidth.toInt(), lensHeight.toInt())
    bendAtRim()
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

    val inside = content.beginRecording()
    try {
      inside.drawColor(page)
      inside.translate(lensWidth / 2f, lensHeight / 2f)
      inside.scale(ZOOM, ZOOM)
      inside.translate(-fingerX, -lineY)
      drawContent(inside)
    } finally {
      content.endRecording()
    }

    val face = glass.beginRecording()
    try {
      face.drawRenderNode(content)
      face.drawColor(if (dark) Color.argb(0x14, 0xff, 0xff, 0xff) else Color.argb(0x1f, 0xff, 0xff, 0xff))
      drawRim(face, dark)
    } finally {
      glass.endRecording()
    }

    val scale = 0.5f + 0.5f * presence
    glass.setPivotX((fingerX - left).coerceIn(0f, lensWidth))
    glass.setPivotY(lensHeight + gapAboveFinger / 2f)
    glass.setScaleX(scale)
    glass.setScaleY(scale)
    glass.setAlpha(presence.coerceIn(0f, 1f))
    glass.setTranslationX(left)
    glass.setTranslationY(top)
    canvas.enableZ()
    canvas.drawRenderNode(glass)
    canvas.disableZ()
  }

  private fun drawRim(canvas: Canvas, dark: Boolean) {
    fun stroke(inset: Float, thickness: Float) {
      line.strokeWidth = thickness
      val at = inset + thickness / 2f
      canvas.drawRoundRect(at, at, lensWidth - at, lensHeight - at, corner - at, corner - at, line)
    }
    val hair = max(1f, density / 2f)
    line.shader = null
    line.color = if (dark) Color.argb(0x73, 0, 0, 0) else Color.argb(0x29, 0x20, 0x26, 0x31)
    stroke(0f, hair)
    val light = if (dark) 0x57 else 0xf2
    line.color = Color.WHITE
    line.shader = LinearGradient(
      0f, 0f, 0f, lensHeight,
      intArrayOf(
        Color.argb(light, 0xff, 0xff, 0xff),
        Color.argb(light / 5, 0xff, 0xff, 0xff),
        Color.argb(light * 3 / 5, 0xff, 0xff, 0xff)
      ),
      floatArrayOf(0f, 0.5f, 1f),
      Shader.TileMode.CLAMP
    )
    stroke(hair, 1.25f * density)
  }

  private fun bendAtRim() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    try {
      val shader = RuntimeShader(RIM_BEND)
      shader.setFloatUniform("size", lensWidth, lensHeight)
      shader.setFloatUniform("corner", corner)
      shader.setFloatUniform("reach", 13f * density)
      shader.setFloatUniform("bend", 8f * density)
      content.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"))
    } catch (error: RuntimeException) {
      // A graphics driver that won't take the shader: a plain magnifier.
      Log.w("NativeEpubReader", "No rim bend", error)
    }
  }

  private companion object {
    const val ZOOM = 1.35f
    const val LINE_GLIDE = 0.34f

    const val RIM_BEND = """
      uniform shader content;
      uniform float2 size;
      uniform float corner;
      uniform float reach;
      uniform float bend;

      float outside(float2 p) {
        float2 q = abs(p - size * 0.5) - size * 0.5 + corner;
        return length(max(q, float2(0.0))) + min(max(q.x, q.y), 0.0) - corner;
      }

      half4 main(float2 p) {
        float near = clamp(1.0 + outside(p) / reach, 0.0, 1.0);
        float2 slope = float2(
          outside(p + float2(1.0, 0.0)) - outside(p - float2(1.0, 0.0)),
          outside(p + float2(0.0, 1.0)) - outside(p - float2(0.0, 1.0))
        );
        float steep = length(slope);
        float2 away = steep > 0.001 ? slope / steep : float2(0.0);
        return content.eval(p - away * near * near * bend);
      }
    """
  }
}
