import Foundation
import UIKit
@MainActor public protocol View { associatedtype Body: View; @ViewBuilder var body: Body { get } }
extension Never: View { public var body: Never { fatalError() } }
@resultBuilder public struct ViewBuilder { public static func buildBlock<V: View>(_ v: V) -> V { v } }
public struct SafeAreaRegions: OptionSet, Sendable { public let rawValue: Int; public init(rawValue: Int) { self.rawValue = rawValue }; public static let container = SafeAreaRegions(rawValue: 1) }
public enum Edge { public struct Set: OptionSet, Sendable { public let rawValue: Int; public init(rawValue: Int) { self.rawValue = rawValue }; public static let bottom = Set(rawValue: 4) } }
extension View { public func ignoresSafeArea(_ r: SafeAreaRegions = .container, edges: Edge.Set = .bottom) -> some View { self } }
public struct UIViewRepresentableContext<R: UIViewRepresentable> { public let coordinator: R.Coordinator }
@MainActor public protocol UIViewRepresentable: View where Body == Never {
    associatedtype UIViewType: UIView
    associatedtype Coordinator = Void
    typealias Context = UIViewRepresentableContext<Self>
    func makeUIView(context: Context) -> UIViewType
    func updateUIView(_ v: UIViewType, context: Context)
    func makeCoordinator() -> Coordinator
}
extension UIViewRepresentable { public var body: Never { fatalError() } }
@MainActor public protocol Scene { associatedtype Body: Scene; @SceneBuilder var body: Body { get } }
extension Never: Scene {}
@resultBuilder public struct SceneBuilder { public static func buildBlock<S: Scene>(_ s: S) -> S { s } }
public struct WindowGroup<V: View>: Scene { public init(@ViewBuilder content: () -> V) {}; public var body: Never { fatalError() } }
@MainActor public protocol App { associatedtype Body: Scene; @SceneBuilder var body: Body { get }; init() }
extension App { public static func main() {} }
