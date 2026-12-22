package android.content.res;
import java.io.*;
import java.util.zip.*;
/** Igual que Android: abre assets/ dentro del APK y falla si la entrada no existe. */
public final class AssetManager {
    private final ZipFile apk;
    public AssetManager(String path) throws IOException { apk = new ZipFile(path); }
    public InputStream open(String name) throws IOException {
        ZipEntry e = apk.getEntry("assets/" + name);
        if (e == null || e.isDirectory()) throw new FileNotFoundException(name);
        return apk.getInputStream(e);
    }
}
