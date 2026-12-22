# Las carpetas android/ e ios/

`mobile init` crea la configuración y `mobile prepare` deja las dos carpetas listas, para compilar con la CLI o para abrirlas en Android Studio y Xcode. Puedes repetirlo cuando quieras: solo cambia lo suyo y respeta lo que agregues tú.

```bash
mobile init --ios
mobile doctor --fix     # agrega los paquetes de Capacitor, preguntando antes
mobile prepare
```

## La dirección de tu API: el `.env` de tu web

`mobile init` agrega esta línea si no existe:

```
VITE_API_URL=http://localhost:3000
```

En tu código: `fetch(import.meta.env.VITE_API_URL + "/productos")`. Con Next.js la variable es `NEXT_PUBLIC_API_URL` y se lee con `process.env`. En Angular y HTML suelto es `API_URL`: la CLI la usa para los permisos, pero tu web no la ve, porque esos proyectos no leen `.env`. Para usar otro nombre, ponlo en `web.apiEnv`.

La dirección queda dentro de la app al compilar. Si la cambias, compila otra vez.

| Valor | Qué hace la app |
| --- | --- |
| `http://...` | Acepta HTTP sin cifrar hacia ese servidor. En el motor ligero de Android el permiso es para toda la app |
| `https://...` | No acepta HTTP. Es lo que va en producción |

### `localhost` en un teléfono

En un teléfono, `localhost` es el propio teléfono, no tu computador.

- **Android por USB:** funciona igual. `mobile run --usb` une el puerto 3000 del teléfono con el de tu computador mientras el cable siga puesto. A mano: `adb reverse tcp:3000 tcp:3000`.
- **iPhone, o Android sin cable:** no se puede unir el puerto. Pon la dirección de tu computador en el WiFi, por ejemplo `http://192.168.1.20:3000`. El servidor debe escuchar en `0.0.0.0`, no solo en `localhost`, y el firewall de Windows tiene que dejarlo pasar. El teléfono pedirá permiso para usar la red local en iPhone y desde Android 17.

Tu servidor también debe aceptar por CORS a la app: `https://localhost` en Android, `app://localhost` o `capacitor://localhost` en iPhone.

## Funciones del teléfono

Están en `permissions` de `mobile.config.json`, cada una con el motivo que lee la persona en el iPhone:

```json
"permissions": {
  "camera": "Para sacar fotos de tus productos.",
  "microphone": "Para grabar notas de voz.",
  "location": "Para mostrar tiendas cercanas."
}
```

De ahí salen los permisos de `AndroidManifest.xml` y los textos de `Info.plist`. Elegir archivos, vibrar y saber si hay conexión no necesitan nada más. Contactos, notificaciones o Bluetooth necesitan un plugin de Capacitor y el motor estándar. Para otro permiso de Android usa `android.permissions`.

**Quita las que tu app no use antes de publicar.** Google y Apple piden explicar cada una y pueden rechazar la app.

## Android: Gradle y firma

| Archivo | Para qué |
| --- | --- |
| `android/build.gradle` y `variables.gradle` | El Gradle raíz y las versiones que comparten los módulos |
| `android/app/build.gradle` | Identificador, versión y dependencias de tu app |
| `android/app/mobile.gradle` | Lo genera la CLI: conecta tu clave con la versión release |
| `android/keystore.properties` | Dónde está tu clave. Git lo ignora |

`prepare` y `build` revisan que el raíz y el de `app/` calcen, y dicen qué arreglar si no.

La clave se crea una sola vez. Guarda una copia: sin ella no puedes actualizar la app.

```powershell
$env:MOBILE_ANDROID_STORE_PASSWORD = Read-Host "Contraseña de la clave"
mobile init --android-keystore signing/android/upload.p12
mobile prepare android
mobile build android --aab
```

Desde Android Studio, abre la carpeta `android/`. Para que firme ahí, agrega `storePassword=tu contraseña` a `android/keystore.properties`.

La firma demuestra que la app es tuya y que nadie la cambió. **No certifica que esté libre de virus:** eso lo revisa Google Play Protect. Una app instalada fuera de Google Play puede mostrar igual un aviso de origen desconocido.

## iPhone: Swift y firma

Los archivos Swift quedan en `ios/App/App/`. Sin los paquetes de Capacitor, la plantilla propia queda en `.mobile/ios-webview/`.

- **Sin Mac, con xtool:** xtool crea los certificados con tu cuenta. No hay que copiar nada.
- **Con Xcode o GitHub Actions:** guarda tu perfil `.mobileprovision` en `signing/ios/`. La CLI revisa que sea de tu app y no esté vencido, saca de ahí el equipo y lo pone en el proyecto. En un Mac también lo copia a la carpeta de Xcode; el certificado `.p12` lo instalas tú abriéndolo.
- **Entitlements:** pon la ruta en `ios.entitlements` y se copia a `ios/App/App/App.entitlements`.

El perfil y el certificado salen de tu cuenta de Apple. Git ignora los dos.

## Lista para producción

1. `VITE_API_URL` con tu dirección `https`.
2. Un `appId` definitivo, no `com.example...`. Después de publicar no se puede cambiar.
3. `version` y un `buildNumber` mayor que el anterior.
4. Solo las funciones que uses en `permissions`.
5. `mobile prepare` sin errores, y luego `mobile build android --aab`.
