package dev.universalmobile.runtime;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Contenedor del motor ligero de Universal Mobile CLI.
 *
 * Muestra la web empaquetada en assets/www bajo el origen https://localhost, o una URL remota si
 * assets/mobile.json la define. No incluye plugins nativos: solo las API web estandar que el
 * WebView ofrece (ubicacion, camara, microfono y seleccion de archivos), y pide cada permiso al
 * usuario cuando la pagina lo solicita.
 */
public class MainActivity extends Activity {
    static final String TAG = "UniversalMobile";
    static final String LOCAL_ORIGIN = "https://localhost";

    private static final int ASK_MEDIA = 1;
    private static final int ASK_LOCATION = 2;
    private static final int PICK_FILES = 3;

    private WebView web;
    private String startUrl;
    private String home;
    private LocalSite site;

    private PermissionRequest waitingMedia;
    private GeolocationPermissions.Callback waitingLocation;
    private String waitingLocationOrigin;
    private ValueCallback<Uri[]> waitingFiles;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        JSONObject settings = readSettings();
        String url = settings.optString("url", "");
        String remote = url.startsWith("https://") || url.startsWith("http://") ? url : null;
        startUrl = remote == null ? LOCAL_ORIGIN + "/" : remote;
        home = Uri.parse(startUrl).getHost();
        site = remote == null ? new LocalSite(getAssets()) : null;

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        FrameLayout frame = new FrameLayout(this);
        web = new WebView(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        // Desde Android 15 la app se dibuja bajo las barras del sistema y el teclado.
        frame.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                        in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                return in.consumeSystemWindowInsets();
            }
        });
        if (Build.VERSION.SDK_INT >= 35) {
            // Barras transparentes sobre fondo claro: iconos oscuros arriba y abajo (0x10 = LIGHT_NAVIGATION_BAR).
            frame.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | 0x10);
        }
        setContentView(frame);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        if (settings.optBoolean("allowHttp", false)) {
            // La web va en https://localhost y la API de desarrollo en http: sin esto el WebView la bloquea.
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        s.setGeolocationEnabled(declares(Manifest.permission.ACCESS_FINE_LOCATION)
                || declares(Manifest.permission.ACCESS_COARSE_LOCATION));
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Device());

        if (state == null || web.restoreState(state) == null) {
            web.loadUrl(startUrl);
        }
    }

    WebView webView() {
        return web;
    }

    private JSONObject readSettings() {
        try {
            InputStream in = getAssets().open("mobile.json");
            try {
                return new JSONObject(new String(readAll(in), "UTF-8"));
            } finally {
                in.close();
            }
        } catch (IOException e) {
            return new JSONObject();
        } catch (JSONException e) {
            Log.w(TAG, "mobile.json no es valido", e);
            return new JSONObject();
        }
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private boolean declares(String permission) {
        try {
            PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), PackageManager.GET_PERMISSIONS);
            return p.requestedPermissions != null && Arrays.asList(p.requestedPermissions).contains(permission);
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    /** Navegacion y archivos locales. */
    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return site == null ? null : site.respond(request);
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            boolean inside = home != null && home.equals(uri.getHost())
                    && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()));
            if (inside || "about".equals(uri.getScheme()) || "blob".equals(uri.getScheme())) {
                return false;
            }
            // Un enlace externo se abre fuera de la app.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "Nadie puede abrir " + uri.getScheme() + ":");
            }
            return true;
        }
    }

    /** Permisos y selector de archivos. */
    private final class Device extends WebChromeClient {
        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.println(m.messageLevel() == ConsoleMessage.MessageLevel.ERROR ? Log.ERROR : Log.INFO,
                    TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            List<String> ask = new ArrayList<String>();
            for (String r : request.getResources()) {
                String p = androidPermission(r);
                if (p == null || !declares(p) || !startUrl.startsWith(origin(request.getOrigin()))) {
                    request.deny();
                    return;
                }
                if (!granted(p)) {
                    ask.add(p);
                }
            }
            if (ask.isEmpty()) {
                request.grant(request.getResources());
            } else {
                waitingMedia = request;
                requestPermissions(ask.toArray(new String[0]), ASK_MEDIA);
            }
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback done) {
            List<String> ask = new ArrayList<String>();
            for (String p : new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}) {
                if (declares(p)) {
                    if (granted(p)) {
                        done.invoke(origin, true, false);
                        return;
                    }
                    ask.add(p);
                }
            }
            if (ask.isEmpty()) {
                done.invoke(origin, false, false);
                return;
            }
            waitingLocation = done;
            waitingLocationOrigin = origin;
            requestPermissions(ask.toArray(new String[0]), ASK_LOCATION);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (waitingFiles != null) {
                waitingFiles.onReceiveValue(null);
            }
            waitingFiles = done;
            Intent i = params.createIntent();
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(i, PICK_FILES);
                return true;
            } catch (ActivityNotFoundException e) {
                waitingFiles = null;
                return false;
            }
        }
    }

    private static String origin(Uri u) {
        return u.getScheme() + "://" + u.getAuthority();
    }

    private static String androidPermission(String webResource) {
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(webResource)) {
            return Manifest.permission.CAMERA;
        }
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(webResource)) {
            return Manifest.permission.RECORD_AUDIO;
        }
        return null;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == ASK_MEDIA && waitingMedia != null) {
            boolean all = results.length > 0;
            for (int r : results) {
                all &= r == PackageManager.PERMISSION_GRANTED;
            }
            if (all) {
                waitingMedia.grant(waitingMedia.getResources());
            } else {
                waitingMedia.deny();
            }
            waitingMedia = null;
        } else if (code == ASK_LOCATION && waitingLocation != null) {
            boolean any = false;
            for (int r : results) {
                any |= r == PackageManager.PERMISSION_GRANTED;
            }
            waitingLocation.invoke(waitingLocationOrigin, any, false);
            waitingLocation = null;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK_FILES || waitingFiles == null) {
            return;
        }
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) {
                    files[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else {
                files = WebChromeClient.FileChooserParams.parseResult(result, data);
            }
        }
        waitingFiles.onReceiveValue(files);
        waitingFiles = null;
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
