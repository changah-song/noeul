import ExpoModulesCore
import UIKit

// A view filled with glass: Apple's own on iOS 26, a blur with a wash of
// colour before it. Its children sit on the glass. Props match the Android
// side; `page` and `solid` only mean something there.
public class GlassViewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NoeulGlass")

    View(GlassView.self) {
      Prop("radius") { (view: GlassView, radius: Double) in view.radius = CGFloat(radius) }
      Prop("wash") { (view: GlassView, color: UIColor?) in view.wash = color }
      Prop("rim") { (view: GlassView, color: UIColor?) in view.rim = color }
      Prop("edge") { (_: GlassView, _: UIColor?) in }
      Prop("page") { (_: GlassView, _: UIColor?) in }
      Prop("solid") { (_: GlassView, _: UIColor?) in }
      Prop("blur") { (_: GlassView, _: Double) in }
      Prop("bend") { (_: GlassView, _: Double) in }
      Prop("group") { (_: GlassView, _: String) in }
      // Little but the lens itself, for glass over a plain colour.
      Prop("clear") { (view: GlassView, clear: Bool) in view.clear = clear }
      // Panels hold text over text: they use a blur thick enough to read on.
      Prop("thick") { (view: GlassView, thick: Bool) in view.thick = thick }
      Prop("dark") { (view: GlassView, dark: Bool) in view.dark = dark }

      OnViewDidUpdateProps { (view: GlassView) in view.refresh() }
    }
  }
}

final class GlassView: ExpoView {
  var radius: CGFloat = 22
  var wash: UIColor?
  var rim: UIColor?
  var clear = false
  var thick = false
  var dark = false

  private let effectView = UIVisualEffectView(effect: nil)
  private var shown = ""

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backgroundColor = .clear
    effectView.isUserInteractionEnabled = false
    effectView.clipsToBounds = true
    addSubview(effectView)
  }

  // Prop changes come in one batch; the effect is only made again when one of
  // them changed, or it would flash.
  func refresh() {
    let key = "\(radius)|\(String(describing: wash))|\(String(describing: rim))|\(clear)|\(thick)|\(dark)"
    guard key != shown else { return }
    shown = key
    // The app picks its own theme, whatever the phone is set to.
    effectView.overrideUserInterfaceStyle = dark ? .dark : .light
    effectView.layer.cornerRadius = radius
    effectView.layer.cornerCurve = .continuous

    #if compiler(>=6.2)
    if #available(iOS 26.0, *), !thick {
      let glass = UIGlassEffect(style: clear ? .clear : .regular)
      // Apple's glass already brightens what it covers; a wash on top of that
      // would bleach the colour that clear glass is there to show.
      glass.tintColor = clear ? nil : wash
      effectView.cornerConfiguration = .corners(radius: .fixed(Double(radius)))
      effectView.effect = glass
      effectView.contentView.backgroundColor = nil
      effectView.layer.borderWidth = 0
      layer.shadowOpacity = 0
      return
    }
    #endif

    effectView.effect = UIBlurEffect(
      style: clear
        ? (dark ? .systemUltraThinMaterialDark : .systemUltraThinMaterialLight)
        : (dark ? .systemThinMaterialDark : .systemThinMaterialLight)
    )
    effectView.contentView.backgroundColor = wash
    effectView.layer.borderWidth = 1 / UIScreen.main.scale
    effectView.layer.borderColor = rim?.cgColor
    layer.shadowColor = UIColor.black.cgColor
    layer.shadowOpacity = dark ? 0.36 : 0.12
    layer.shadowRadius = thick ? 20 : 10
    layer.shadowOffset = CGSize(width: 0, height: thick ? 10 : 6)
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    effectView.frame = bounds
    sendSubviewToBack(effectView)
    layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: radius).cgPath
  }
}
