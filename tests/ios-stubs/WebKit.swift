import Foundation
import UIKit
#if canImport(FoundationNetworking)
@_exported import FoundationNetworking
#endif
@MainActor public class WKFrameInfo { public var isMainFrame = true }
@MainActor public class WKNavigationAction { public var request = URLRequest(url: URL(string: "about:blank")!); public var targetFrame: WKFrameInfo? }
public enum WKNavigationActionPolicy: Sendable { case cancel, allow }
@MainActor public protocol WKURLSchemeTask { var request: URLRequest { get }; func didReceive(_ r: URLResponse); func didReceive(_ d: Data); func didFinish() }
@MainActor public protocol WKURLSchemeHandler: AnyObject {
    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask)
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask)
}
// En el SDK estos métodos son opcionales. Aquí son obligatorios: así un nombre mal escrito no pasa inadvertido.
@MainActor public protocol WKNavigationDelegate: AnyObject {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView)
}
@MainActor public protocol WKUIDelegate: AnyObject {
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo) async -> String?
}
@MainActor public class WKWebViewConfiguration { public init() {}; public var allowsInlineMediaPlayback = false; public func setURLSchemeHandler(_ h: (any WKURLSchemeHandler)?, forURLScheme s: String) {} }
@MainActor public class WKWebView: UIView {
    public struct Frame { public static let zero = Frame() }
    public init(frame: Frame, configuration: WKWebViewConfiguration) { super.init() }
    public weak var navigationDelegate: (any WKNavigationDelegate)?
    public weak var uiDelegate: (any WKUIDelegate)?
    public var allowsBackForwardNavigationGestures = false
    public var isInspectable = false
    @discardableResult public func load(_ r: URLRequest) -> Any? { nil }
    @discardableResult public func reload() -> Any? { nil }
}
