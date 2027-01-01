package expo.modules.noeulglass

import android.content.Context
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

/** Draws what is inside it with its colour drained, as a daily read's cover once it is read. */
class FadedView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** How much of the colour is left: 1 is all of it, 0 is grey. */
  fun setColour(left: Float) {
    if (left >= 1f) {
      setLayerType(LAYER_TYPE_NONE, null)
      return
    }
    val matrix = ColorMatrix().apply { setSaturation(left.coerceAtLeast(0f)) }
    setLayerType(LAYER_TYPE_HARDWARE, Paint().apply { colorFilter = ColorMatrixColorFilter(matrix) })
  }
}

class FadedViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NoeulFaded")
    View(FadedView::class) {
      Prop("colour") { view: FadedView, left: Float -> view.setColour(left) }
    }
  }
}
