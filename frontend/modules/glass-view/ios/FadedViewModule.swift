import ExpoModulesCore
import UIKit

// Draws what is inside it with its colour drained, as a daily read's cover
// once it is read. `colour` is how much is left: 1 is all of it, 0 is grey.
public class FadedViewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NoeulFaded")

    View(FadedView.self) {
      Prop("colour") { (view: FadedView, left: Double) in view.colour = CGFloat(left) }
    }
  }
}

final class FadedView: ExpoView {
  var colour: CGFloat = 1 {
    didSet { drain.alpha = 1 - min(max(colour, 0), 1) }
  }

  // Grey laid over the cover that changes its saturation only.
  private let drain = UIView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    drain.isUserInteractionEnabled = false
    drain.backgroundColor = .gray
    drain.alpha = 0
    drain.layer.compositingFilter = "saturationBlendMode"
    addSubview(drain)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    drain.frame = bounds
    bringSubviewToFront(drain)
  }
}
