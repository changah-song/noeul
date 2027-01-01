package expo.modules.noeulglass

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The glass itself: a bar, button or panel that shows what is behind it. */
class GlassViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NoeulGlass")

    View(GlassView::class) {
      Prop("radius") { view: GlassView, value: Float -> view.setRadiusDp(value) }
      Prop("wash") { view: GlassView, value: Int -> view.setWash(value) }
      Prop("rim") { view: GlassView, value: Int -> view.setRim(value) }
      Prop("edge") { view: GlassView, value: Int -> view.setEdge(value) }
      Prop("page") { view: GlassView, value: Int -> view.setPage(value) }
      Prop("solid") { view: GlassView, value: Int -> view.setSolid(value) }
      Prop("blur") { view: GlassView, value: Float -> view.setBlurDp(value) }
      Prop("bend") { view: GlassView, value: Float -> view.setBendDp(value) }
      Prop("group") { view: GlassView, value: String -> view.setGroup(value) }
      // iOS picks its material with these.
      Prop("clear") { _: GlassView, _: Boolean -> }
      Prop("thick") { _: GlassView, _: Boolean -> }
      Prop("dark") { _: GlassView, _: Boolean -> }
    }
  }
}

/** Wraps the content that glass drawn over it looks through to. */
class GlassTargetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NoeulGlassTarget")
    View(GlassTargetView::class) {
      Prop("group") { view: GlassTargetView, value: String -> view.group = value }
    }
  }
}
