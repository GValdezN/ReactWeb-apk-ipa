import Foundation
@MainActor open class UIResponder { public init() {} }
@MainActor open class UIView: UIResponder { public var window: UIWindow? }
@MainActor open class UIWindow: UIView { public var rootViewController: UIViewController? }
@MainActor open class UIViewController: UIResponder {
    public var presentedViewController: UIViewController?
    open func present(_ c: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {}
}
@MainActor public class UITextField: UIView { public var text: String? }
@MainActor public class UIAlertAction {
    public enum Style { case `default`, cancel, destructive }
    public init(title: String?, style: Style, handler: ((UIAlertAction) -> Void)? = nil) {}
}
@MainActor public class UIAlertController: UIViewController {
    public enum Style { case actionSheet, alert }
    public init(title: String?, message: String?, preferredStyle: Style) { super.init() }
    public var textFields: [UITextField]?
    public func addAction(_ a: UIAlertAction) {}
    public func addTextField(configurationHandler: ((UITextField) -> Void)? = nil) {}
}
@MainActor public class UIApplication: UIResponder {
    public static let shared = UIApplication()
    public struct OpenExternalURLOptionsKey: Hashable, Sendable {}
    public func open(_ url: URL, options: [OpenExternalURLOptionsKey: Any] = [:]) async -> Bool { true }
}
