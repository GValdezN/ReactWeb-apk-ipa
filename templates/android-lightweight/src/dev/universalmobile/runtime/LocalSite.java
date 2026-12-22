package dev.universalmobile.runtime;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Sirve assets/www como si fuera un sitio en https://localhost. */
final class LocalSite {
    private static final String[][] TYPES = {
        {"html", "text/html"}, {"htm", "text/html"}, {"js", "text/javascript"}, {"mjs", "text/javascript"},
        {"css", "text/css"}, {"json", "application/json"}, {"map", "application/json"},
        {"webmanifest", "application/manifest+json"}, {"wasm", "application/wasm"}, {"svg", "image/svg+xml"},
        {"ico", "image/x-icon"}, {"webp", "image/webp"}, {"avif", "image/avif"}, {"woff", "font/woff"},
        {"woff2", "font/woff2"}, {"ttf", "font/ttf"}, {"otf", "font/otf"}, {"txt", "text/plain"},
    };

    private final AssetManager assets;

    LocalSite(AssetManager assets) {
        this.assets = assets;
    }

    /** null deja pasar la peticion a la red: solo se atiende el origen local. */
    WebResourceResponse respond(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!"https".equals(uri.getScheme()) || !"localhost".equals(uri.getAuthority())) {
            return null;
        }
        String path = uri.getPath() == null ? "/" : uri.getPath();
        if (path.contains("..")) {
            return missing();
        }
        InputStream body = open(path);
        String served = path;
        if (body == null) {
            String folder = path.endsWith("/") ? path : path + "/";
            served = folder + "index.html";
            body = open(served);
        }
        if (body == null && !path.endsWith("/")) {
            served = path + ".html";
            body = open(served);
        }
        if (body == null && isPage(request, path)) {
            // Rutas del enrutador del frontend, como /perfil/42.
            served = "/index.html";
            body = open(served);
        }
        return body == null ? missing() : response(200, "OK", type(served), body);
    }

    private static boolean isPage(WebResourceRequest request, String path) {
        if (request.isForMainFrame()) {
            return true;
        }
        Map<String, String> h = request.getRequestHeaders();
        String accept = h == null ? null : h.get("Accept");
        return accept != null && accept.contains("text/html") && path.lastIndexOf('.') < path.lastIndexOf('/');
    }

    private InputStream open(String path) {
        if (path.endsWith("/")) {
            return null;
        }
        try {
            return assets.open("www" + path);
        } catch (IOException e) {
            return null;
        }
    }

    static String type(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        for (String[] t : TYPES) {
            if (t[0].equals(ext)) {
                return t[1];
            }
        }
        String known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return known == null ? "application/octet-stream" : known;
    }

    private static WebResourceResponse missing() {
        return response(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse response(int status, String reason, String type, InputStream body) {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-cache");
        boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("+xml");
        return new WebResourceResponse(type, text ? "utf-8" : null, status, reason, headers, body);
    }
}
