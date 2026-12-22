import Foundation

let root = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("www", isDirectory: true)
try FileManager.default.createDirectory(at: root.appendingPathComponent("sub"), withIntermediateDirectories: true)
for (name, body) in [("index.html", "home"), ("v.mp4", "0123456789"), ("sub/index.html", "sub"), ("acerca.html", "acerca")] {
    try Data(body.utf8).write(to: root.appendingPathComponent(name))
}
let site = SiteFiles(root: root)
var failures = 0
func expect(_ path: String, range: String? = nil, html: Bool = false, _ status: Int, _ body: String) {
    let r = site.reply(path: path, range: range, acceptsHTML: html)
    let got = String(decoding: r.body, as: UTF8.self)
    if r.status != status || got != body || r.headers["Content-Length"] != String(r.body.count) {
        failures += 1
        print("FALLA \(path) \(range ?? ""): \(r.status) '\(got)', se esperaba \(status) '\(body)'")
    }
}
expect("/", 200, "home")
expect("/sub", 200, "sub")
expect("/sub/", 200, "sub")
expect("/acerca", 200, "acerca")
expect("/perfil/42", html: true, 200, "home")
expect("/perfil/42", 404, "")
expect("/x.png", html: true, 404, "")
expect("/../etc/passwd", html: true, 404, "")
expect("/v.mp4", range: "bytes=2-4", 206, "234")
expect("/v.mp4", range: "bytes=-3", 206, "789")
expect("/v.mp4", range: "bytes=8-", 206, "89")
expect("/v.mp4", range: "bytes=50-", 200, "0123456789")
print(failures == 0 ? "SiteFiles: 12 casos ok" : "SiteFiles: \(failures) fallas")
exit(failures == 0 ? 0 : 1)
