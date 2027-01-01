package expo.modules.noeulglass

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Draws its children through one RenderNode, so that a GlassView over them can
 * draw the same node again, blurred. Nothing is copied to a bitmap: as the
 * children scroll, both places follow on the render thread.
 *
 * Below Android 12 there is no blur for it to feed, so it is a plain view.
 */
class GlassTargetView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // Glass only looks through to a target of its own group. The page's is "".
  internal var group = ""

  internal val content: RenderNode? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) RenderNode("NoeulGlassTarget") else null

  override fun dispatchDraw(canvas: Canvas) {
    val node = content
    if (
      node == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
      !canvas.isHardwareAccelerated || width == 0 || height == 0
    ) {
      super.dispatchDraw(canvas)
      return
    }
    node.setPosition(0, 0, width, height)
    val recording = node.beginRecording(width, height)
    try {
      super.dispatchDraw(recording)
    } finally {
      node.endRecording()
    }
    canvas.drawRenderNode(node)
  }

  // React Native places the children; Expo's base view, a LinearLayout, would
  // put them where it sees fit.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    attached.add(this)
  }

  override fun onDetachedFromWindow() {
    attached.remove(this)
    super.onDetachedFromWindow()
  }

  companion object {
    private val attached = LinkedHashSet<GlassTargetView>()

    /** The content on show behind `glass`: not a hidden tab's, nor its own parent. */
    internal fun behind(glass: GlassView): GlassTargetView? = attached.lastOrNull { target ->
      target.group == glass.group && target.rootView === glass.rootView &&
        target.width > 0 && target.isShown &&
        target.content?.hasDisplayList() == true &&
        isOpaqueEnough(target) && !isAncestor(target, glass)
    }

    private fun isAncestor(candidate: View, view: View): Boolean {
      var parent = view.parent
      while (parent is View) {
        if (parent === candidate) return true
        parent = parent.parent
      }
      return false
    }

    // A tab that has been left stays attached, faded out (TabFade).
    private fun isOpaqueEnough(view: View): Boolean {
      var current: Any? = view
      while (current is View) {
        if (current.alpha < 0.02f) return false
        current = current.parent
      }
      return true
    }
  }
}
