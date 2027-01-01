package expo.modules.noeulglass

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.util.Log
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Glass over a GlassTargetView: what is behind it, blurred (Android 12), bent
 * inwards along its rim (Android 13), under a wash of colour. Where there is
 * nothing to look through to it is filled with `solid`, the colour the glass
 * has over the bare page. Its children are drawn on top.
 *
 * It always fills itself edge to edge with an opaque colour, so its elevation
 * shadow never shows through.
 */
class GlassView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val density = resources.displayMetrics.density
  private var radius = 22f * density
  private var blur = 9f * density
  private var bend = 10f * density
  private var wash = Color.TRANSPARENT
  private var rim = Color.TRANSPARENT
  private var edge = Color.TRANSPARENT
  private var page = Color.WHITE
  private var solid = Color.WHITE

  private val node: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) RenderNode("NoeulGlass") else null
  // Which GlassTargetView it looks through to: the page's, unless named.
  internal var group = ""
    private set
  private var effectKey = ""
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

  private val here = IntArray(2)
  private val there = IntArray(2)
  private var drawnTarget: GlassTargetView? = null
  private var drawnX = 0
  private var drawnY = 0

  // The content redraws itself in here by reference; only a move of the glass
  // over it, or another screen coming into view, needs a new drawing.
  private val onPreDraw = ViewTreeObserver.OnPreDrawListener {
    if (node != null && isShown) {
      val target = GlassTargetView.behind(this)
      if (target !== drawnTarget || (target != null && offsetFrom(target))) invalidate()
    }
    true
  }

  init {
    setWillNotDraw(false)
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, minOf(radius, view.height / 2f))
      }
    }
  }

  fun setGroup(value: String) { group = value; invalidate() }
  fun setRadiusDp(value: Float) { radius = value * density; invalidateOutline(); invalidate() }
  fun setBlurDp(value: Float) { blur = value * density; invalidate() }
  fun setBendDp(value: Float) { bend = value * density; invalidate() }
  fun setWash(value: Int) { wash = value; invalidate() }
  fun setRim(value: Int) { rim = value; invalidate() }
  fun setEdge(value: Int) { edge = value; invalidate() }
  fun setPage(value: Int) { page = value; invalidate() }
  fun setSolid(value: Int) { solid = value; invalidate() }

  // React Native places the children; Expo's base view, a LinearLayout, would
  // put them where it sees fit.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(onPreDraw)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(onPreDraw)
    drawnTarget = null
    super.onDetachedFromWindow()
  }

  private fun offsetFrom(target: View): Boolean {
    getLocationInWindow(here)
    target.getLocationInWindow(there)
    return here[0] - there[0] != drawnX || here[1] - there[1] != drawnY
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (width == 0 || height == 0) return
    val target = if (canvas.isHardwareAccelerated) GlassTargetView.behind(this) else null
    drawnTarget = target
    val content = target?.content
    if (
      target != null && content != null && node != null &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    ) {
      offsetFrom(target)
      drawnX = here[0] - there[0]
      drawnY = here[1] - there[1]
      node.setPosition(0, 0, width, height)
      val recording = node.beginRecording(width, height)
      try {
        recording.drawColor(page)
        recording.translate(-drawnX.toFloat(), -drawnY.toFloat())
        recording.drawRenderNode(content)
      } finally {
        node.endRecording()
      }
      applyEffect(node)
      canvas.drawRenderNode(node)
      canvas.drawColor(wash)
    } else {
      canvas.drawColor(solid)
    }
    drawRim(canvas)
  }

  // A hairline where the glass ends, and light caught along its top edge.
  private fun drawRim(canvas: Canvas) {
    val corner = minOf(radius, height / 2f)
    fun stroke(inset: Float, thickness: Float) {
      line.strokeWidth = thickness
      val at = inset + thickness / 2
      canvas.drawRoundRect(at, at, width - at, height - at, corner - at, corner - at, line)
    }
    val hair = maxOf(1f, density / 2)
    line.shader = null
    line.color = edge
    stroke(0f, hair)
    line.color = Color.WHITE
    line.shader = LinearGradient(
      0f, 0f, 0f, height.toFloat(),
      intArrayOf(rim, faded(rim, 0.25f), faded(rim, 0.6f)), floatArrayOf(0f, 0.5f, 1f),
      Shader.TileMode.CLAMP
    )
    stroke(hair, density)
  }

  private fun faded(color: Int, by: Float) =
    Color.argb((Color.alpha(color) * by).toInt(), Color.red(color), Color.green(color), Color.blue(color))

  @RequiresApi(Build.VERSION_CODES.S)
  private fun applyEffect(node: RenderNode) {
    val key = "$width|$height|$radius|$blur|$bend"
    if (key == effectKey) return
    effectKey = key
    val richer = ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(1.5f) })
    val blurred = RenderEffect.createColorFilterEffect(
      richer,
      RenderEffect.createBlurEffect(blur, blur, Shader.TileMode.CLAMP)
    )
    node.setRenderEffect(
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && bend > 0f) {
        bentAtRim(blurred) ?: blurred
      } else {
        blurred
      }
    )
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun bentAtRim(source: RenderEffect): RenderEffect? = try {
    val shader = RuntimeShader(RIM_LENS)
    shader.setFloatUniform("size", width.toFloat(), height.toFloat())
    shader.setFloatUniform("corner", minOf(radius, height / 2f))
    shader.setFloatUniform("reach", minOf(bend * 1.4f, height / 2f))
    shader.setFloatUniform("bend", bend)
    RenderEffect.createChainEffect(
      RenderEffect.createRuntimeShaderEffect(shader, "content"),
      source
    )
  } catch (error: RuntimeException) {
    // A graphics driver that won't take the shader: plain blur.
    Log.w("NoeulGlass", "No rim lens", error)
    null
  }

  private companion object {
    // Within `reach` of the rim, look further in than straight down, more so
    // the closer to the rim: the edge of a thick piece of glass.
    const val RIM_LENS = """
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
