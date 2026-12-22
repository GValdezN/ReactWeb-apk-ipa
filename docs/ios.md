# iOS

Ningún IPA real se ha generado todavía. Los tres motores están escritos; esta página dice qué se comprobó de cada uno y qué falta.

## Por qué no salió un IPA en la nube

Para compilar una app de iOS hace falta el SDK de Apple, que solo viene dentro de Xcode. Descargarlo exige entrar con un Apple ID y aceptar su licencia, y eso le corresponde al dueño de la cuenta. xtool no evita ese paso: también pide `Xcode.xip`.

## Motor A: Capacitor con xtool 2.0 (`xtool-capacitor`)

Lo que se encontró en el código de xtool 2.0.0-beta.5 y de Capacitor 9.2.0:

| Tema | Resultado |
| --- | --- |
| Proyectos `.xcodeproj` | La 2.0 los abre. La 1.26, la última estable, solo compila SwiftPM |
| Storyboards y xib | No funcionan en Linux: no hay reemplazo de `ibtool` |
| Catálogos de imágenes | Funcionan en Linux desde el 18 de diciembre de 2026 (cambio #531). La descripción del PR #449 todavía dice que no |
| Metadatos de App Intents | Se omiten en Linux |
| CocoaPods | No |
| Plugins | Solo los que traen `Package.swift` |

Capacitor 9 ya arranca con SwiftUI y conserva **un solo** storyboard, el de la pantalla de carga. Este motor copia `ios/App` a `.mobile/ios-xtool`, lo reemplaza por `UILaunchScreen` y deja intacto el proyecto original.

Comprobado: la transformación se aplicó a un proyecto real creado con `cap add ios` 9.2.0, el resultado no tiene referencias rotas y Swift 6.4.4 resuelve sus paquetes en Linux. **No comprobado:** la compilación.

## Motor B: plantilla con WKWebView (`xtool-webview`)

Un paquete SwiftPM mínimo con tu carpeta compilada adentro. No escribes Swift. Sirve los archivos en `app://localhost`, con rutas internas, tipos correctos y tramos para video.

Comprobado: el manifiesto es válido para Swift 6.4.4, el servidor de archivos pasa 12 casos ejecutados en Linux y el resto pasa la revisión de tipos contra declaraciones **simuladas** de UIKit y WebKit. **No comprobado:** la compilación con el SDK real.

Límite conocido: iOS no trata un esquema propio como contexto seguro, así que `crypto.subtle`, los service workers y algunas API web no están disponibles ahí.

## Motor C: Xcode (`xcode`)

El camino estable. Necesita macOS, o una máquina macOS de GitHub Actions. Sin `ios.teamId` ni un perfil en `signing/ios/` genera un IPA **sin firmar**. Cómo se ordena la firma está en [proyecto-nativo.md](proyecto-nativo.md).

## Camino 1: Windows con WSL2

1. Instala WSL2 con Ubuntu y [usbipd-win](https://learn.microsoft.com/windows/wsl/connect-usb) para pasarle el iPhone.
2. Dentro de Ubuntu instala Swift 6.4, `usbmuxd` y [xtool](https://xtool.sh).
3. Descarga `Xcode.xip` desde la web de desarrolladores de Apple con tu cuenta y ejecuta `xtool setup`.
4. En tu proyecto: `mobile init --ios` y luego `mobile run ios --usb`.

Con un Apple ID gratuito la app deja de abrir a los 7 días y hay que reinstalarla. En ese modo xtool usa API privadas de Apple; su documentación sugiere una cuenta aparte.

## Camino 2: GitHub Actions

Copia `templates/ci/mobile-build.yml` a tu proyecto y sigue sus comentarios. Compila en una máquina de GitHub, y el manifiesto lo registra con `builtOn.remote: true`. Para instalarlo en un iPhone hay que firmarlo: con tu certificado y tu perfil en los secretos del repositorio, o después con `mobile install app.ipa` usando xtool.

La firma en GitHub usa tres secretos del repositorio: `IOS_CERTIFICATE_P12` y `IOS_PROFILE`, los dos en base64, e `IOS_CERTIFICATE_PASSWORD`. Los pasos ya están en la plantilla y no se han ejecutado.

## En el iPhone

1. Conéctalo y acepta **Confiar en este computador**.
2. Activa *Ajustes > Privacidad y seguridad > Modo de desarrollador*.
3. Con go-ios en iOS 17 o superior, abrir la app requiere dejar corriendo `ios tunnel start --userspace`.
