# Probar en tu computador

Esto es lo que no se pudo hacer en la nube, porque no hay teléfono, Mac ni cuenta de Apple. Está en orden de más fácil a más difícil.

## 1. Android por USB, desde Windows

1. Instala [Node.js 24](https://nodejs.org).
2. Instala `adb`: viene con Android Studio, o en el paquete **SDK Platform-Tools** de Google. Agrega su carpeta al `PATH`. La licencia de Google la aceptas tú al descargarlo.
3. En el teléfono, toca siete veces **Número de compilación** en *Información del teléfono* y activa **Depuración por USB** en *Opciones de desarrollador*.
4. Instala la CLI desde la carpeta donde guardaste el paquete:

   ```powershell
   npm install -g .\universal-mobile-cli-0.2.1.tgz
   ```

5. Conecta el teléfono, desbloquéalo, acepta el aviso y revisa que aparezca como **listo**:

   ```powershell
   mobile devices
   ```

6. En tu proyecto:

   ```powershell
   cd C:\ruta\a\mi-proyecto-react
   mobile init
   mobile run --usb
   ```

Si tu app usa una API en tu computador, déjala corriendo en el puerto 3000: `mobile run --usb` conecta el teléfono con ella. La dirección se cambia en el `.env` de tu web; lee [proyecto-nativo.md](proyecto-nativo.md).

Para probar solo la demo ya compilada: `mobile install demo-react-vite-debug.apk`. Esa demo se firmó con una clave de prueba de la nube. Si después compilas tú el ejemplo, desinstala primero la demo: Android no deja actualizar una app firmada con otra clave.

Qué mirar: que abra, que cambie de pantalla, que el contador de **Datos** siga ahí al cerrar y abrir la app, que **API** responda, que funcione en modo avión salvo la API, y que el teclado no tape los campos.

Si algo falla, `mobile logs` muestra los errores de la app y `mobile -v run --usb` la salida completa de cada herramienta.

## 2. Motor estándar de Android (plugins y AAB para Google Play)

1. Instala Android Studio y ábrelo una vez para que baje el SDK. Acepta tú las licencias.
2. En tu proyecto:

   ```powershell
   mobile doctor --fix
   mobile prepare android
   mobile build android --engine standard
   ```

   `--fix` pregunta antes de agregar `@capacitor/core`, `@capacitor/cli` y `@capacitor/android`. La primera compilación descarga Gradle. También puedes abrir la carpeta `android/` en Android Studio.

3. Para Google Play necesitas tu clave de producción. Haz una copia en un lugar seguro:

   ```powershell
   $env:MOBILE_ANDROID_STORE_PASSWORD = Read-Host "Contraseña de la clave"
   mobile init --android-keystore signing/android/upload.p12
   mobile build android --aab
   ```

## 3. iPhone

Lee [ios.md](ios.md): hay un camino con WSL2 y otro con GitHub Actions. Los dos necesitan tu Apple ID para firmar.
