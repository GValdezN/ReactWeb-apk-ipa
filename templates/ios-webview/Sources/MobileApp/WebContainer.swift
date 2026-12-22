import Foundation
import SwiftUI
import UIKit
import WebKit

/// WKWebView que muestra la web empaquetada en `www`, o la URL remota de `mobile.json`.
struct WebContainer: UIViewRepresentable {
    func makeCoordinator() -> WebCoordinator { WebCoordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.setURLSchemeHandler(context.coordinator, forURLScheme: WebCoordinator.scheme)
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        #if DEBUG
        view.isInspectable = true
        #endif
        view.load(URLRequest(url: context.coordinator.startURL))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}

@MainActor
final class WebCoordinator: NSObject, WKURLSchemeHandler, WKNavigationDelegate, WKUIDelegate {
    static let scheme = "app"

    let startURL: URL
    private let site: SiteFiles

    override init() {
        struct Settings: Decodable { var url: String? }
        let bundle = Bundle.main
        site = SiteFiles(root: bundle.bundleURL.appendingPathComponent("www", isDirectory: true))
        let settings = bundle.url(forResource: "mobile", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
            .flatMap { try? JSONDecoder().decode(Settings.self, from: $0) }
        startURL = settings?.url.flatMap(URL.init(string:)) ?? URL(string: "\(Self.scheme)://localhost/")!
        super.init()
    }

    // MARK: Archivos locales

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let accept = task.request.value(forHTTPHeaderField: "Accept") ?? ""
        let reply = site.reply(
            path: url.path(percentEncoded: false),
            range: task.request.value(forHTTPHeaderField: "Range"),
            acceptsHTML: accept.contains("text/html") || task.request.mainDocumentURL == url
        )
        guard let response = HTTPURLResponse(url: url, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers) else { return }
        // La respuesta es síncrona, así que la tarea no puede haberse cancelado en el intermedio.
        task.didReceive(response)
        task.didReceive(reply.body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    // MARK: Navegación

    // Se usan las variantes async: su firma no cambia entre versiones del SDK de iOS, mientras que las que
    // reciben un bloque dejan de llamarse, sin error, si no coinciden las anotaciones de concurrencia.

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true else { return .allow }
        let inside = url.host() == startURL.host() || ["about", "blob", "data"].contains(url.scheme ?? "")
        if inside && action.targetFrame != nil { return .allow }
        if inside {
            webView.load(action.request)
        } else {
            _ = await UIApplication.shared.open(url)
        }
        return .cancel
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: alert, confirm y prompt de JavaScript

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {
        _ = await ask(message, over: webView, cancellable: false, input: nil)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool {
        await ask(message, over: webView, cancellable: true, input: nil) != nil
    }

    func webView(
        _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?, initiatedByFrame frame: WKFrameInfo
    ) async -> String? {
        await ask(prompt, over: webView, cancellable: true, input: defaultText ?? "")
    }

    /// Devuelve el texto escrito (vacío si no se pide texto) o nil si se cancela.
    private func ask(_ message: String, over webView: WKWebView, cancellable: Bool, input: String?) async -> String? {
        var top = webView.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        guard let top else { return nil }
        return await withCheckedContinuation { done in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            if let input { alert.addTextField { $0.text = input } }
            if cancellable {
                alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in done.resume(returning: nil) })
            }
            alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
                done.resume(returning: alert?.textFields?.first?.text ?? "")
            })
            top.present(alert, animated: true)
        }
    }
}
