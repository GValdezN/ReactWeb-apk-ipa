package android.webkit;
public class WebResourceResponse {
    public final String mime, encoding; public final int status; public final java.io.InputStream data;
    public WebResourceResponse(String m, String e, int s, String reason, java.util.Map<String, String> h, java.io.InputStream d) {
        if (s < 100 || s > 599 || (s >= 300 && s < 400) || reason.isEmpty()) throw new IllegalArgumentException();
        mime = m; encoding = e; status = s; data = d;
    }
}
