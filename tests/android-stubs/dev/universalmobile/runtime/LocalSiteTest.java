package dev.universalmobile.runtime;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.*;
import java.util.*;
public class LocalSiteTest {
    static int failures;
    static LocalSite site;
    static WebResourceResponse get(final String url, final boolean main, final String accept) {
        return site.respond(new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse(url); }
            public boolean isForMainFrame() { return main; }
            public Map<String, String> getRequestHeaders() { return accept == null ? null : Collections.singletonMap("Accept", accept); }
        });
    }
    static void check(String what, boolean ok) { if (!ok) { failures++; System.out.println("FALLA " + what); } }
    public static void main(String[] a) throws Exception {
        site = new LocalSite(new AssetManager(a[0]));
        String o = "https://localhost";
        WebResourceResponse home = get(o + "/", true, "text/html");
        String html = new String(home.data.readAllBytes(), "UTF-8");
        check("inicio", home.status == 200 && home.mime.equals("text/html") && "utf-8".equals(home.encoding) && html.contains("id=\"root\""));
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(?:src|href)=\"(/assets/[^\"]+)\"").matcher(html);
        int n = 0;
        while (m.find()) {
            WebResourceResponse r = get(o + m.group(1), false, "*/*");
            check(m.group(1), r.status == 200 && r.mime.equals(m.group(1).endsWith(".js") ? "text/javascript" : "text/css") && r.data.readAllBytes().length > 100);
            n++;
        }
        check("js y css enlazados", n >= 2);
        check("json", get(o + "/datos.json", false, null).mime.equals("application/json"));
        check("svg", get(o + "/logo.svg", false, "image/*").mime.equals("image/svg+xml"));
        check("ruta del frontend al recargar", get(o + "/perfil/42", true, null).status == 200);
        check("iframe con ruta", get(o + "/perfil/42", false, "text/html,*/*").status == 200);
        check("archivo que falta", get(o + "/no.png", false, "image/*").status == 404);
        check("api local inexistente", get(o + "/api/x", false, "application/json").status == 404);
        check("salir de www", get(o + "/../mobile.json", true, "text/html").status == 404);
        check("otro sitio va a la red", get("https://api.example.com/v1", false, null) == null);
        check("otro puerto va a la red", get(o + ":3000/", true, null) == null);
        check("http va a la red", get("http://localhost/", true, null) == null);
        System.out.println(failures == 0 ? "LocalSite: ok con " + a[0] : failures + " fallas");
        System.exit(failures == 0 ? 0 : 1);
    }
}
