package android.webkit;
public class MimeTypeMap {
    public static MimeTypeMap getSingleton() { return new MimeTypeMap(); }
    public String getMimeTypeFromExtension(String e) { return "png".equals(e) ? "image/png" : null; }
}
