# Auditoría de los siete repositorios

Hecha el 22 de diciembre de 2026 sobre el código clonado, no sobre los README. `research/clonar.sh` baja los mismos commits.

| Proyecto | Versión | Commit | Lenguaje | Commits en 12 meses | Autores en 12 meses |
| --- | --- | --- | --- | --- | --- |
| cordova-cli | 13.0.0 (main dice 13.0.1-dev.0) | `981ddba7febff9a14a013668171159b49619e997` | JavaScript | 68 | 6 |
| capacitor | 9.2.0 | `4d6f62e645e1a96edc424ec3275f94f13533dddb` | TypeScript, Java, Swift | 303 | 49 |
| deploid | 2.5.5 en npm y etiqueta; el `package.json` del CLI en el repositorio dice 2.0.20 | `0f4d1a5e80fbb84b33c2faab7396ab3b5a31e68c` | TypeScript | 218 | 2 |
| goapk | Sin versiones | `260661035ee7fcd570758bf60081cb35644536fa` | Go, Java | 11 (todos) | 1 |
| native-run | 2.1.0 | `ee9e382b4f44c1126a4462ecb65e418910a87a7a` | TypeScript | 6 | 4 |
| go-ios | 1.3.2 | `abba4dfcc5a0d8235ada81a720b586ede981cc70` | Go | 318 | 31 |
| xtool | 1.26.0 estable | `6aa880a5d767e75980f0cb7e12d02625f45809f5` | Swift | 107 | 19 |
| xtool 2 | 2.0.0-beta.5 | `aa90c0bcd73e240b09cf7312c6acec33cd522ff5` | Swift | | |

## Qué se decidió con cada uno

| Proyecto | Decisión | Por qué |
| --- | --- | --- |
| Capacitor | Dependencia del proyecto del usuario | Sus plugins se resuelven desde el `package.json` del proyecto |
| Cordova | Programa externo, de respaldo | No aporta nada que Capacitor no cubra |
| Deploid | Programa externo, opcional | Su motor es Capacitor. Sirvieron sus ideas: no suponer un framework y buscar el SDK en varios lugares |
| goapk | Programa externo, opcional; motor ligero propio | No tiene licencia |
| native-run | Programa externo, último en la lista | Instalar y abrir son un solo paso |
| go-ios | Programa externo, primero para iPhone | Salida JSON y funciona en Windows |
| xtool | Programa externo | Único camino a iOS desde Linux |

## Hallazgos

**Capacitor 9.2.0.** Exige Node 24. Android: `minSdk` 26, `compileSdk` y `targetSdk` 37, plugin de Gradle 9.4.1. iOS 16, con Swift Package Manager por defecto, arranque en SwiftUI y un único storyboard, el de carga. `cap build` acepta contraseñas como argumentos de `apksigner`, visibles en la lista de procesos; por eso esta CLI firma por su cuenta. `cap add android` y `cap add ios` funcionan en Linux sin SDK.

**Cordova CLI 13.** Es una capa fina: casi todo está en `cordova-lib`. Tiene licencia y archivo NOTICE en regla.

**Deploid 2.5.5.** Empaqueta con Capacitor. Detecta Vite, Next.js, Create React App y archivos estáticos; no Angular. Su preparación de iOS se detiene en dejar el proyecto listo para llevarlo a un Mac. La licencia MIT aparece en el `package.json` raíz y en dos paquetes; no hay archivo.

**goapk.** Arma un APK sin SDK, de verdad: manifiesto binario, recursos, alineación y firma v2, y trae un `classes.dex` de 11,5 KB con el contenedor compilado. `AGENTS.md` dice que ese archivo es un relleno que fallaría en el teléfono; el que está en el repositorio sí contiene las clases, así que esa nota parece vieja. Detalles vistos en el código:
- Escribe cada carácter en 16 bits, así que un nombre con emoji quedaría dañado en sus textos.
- Permite contenido mixto (`MIXED_CONTENT_ALWAYS_ALLOW`) y fuerza `navigator.onLine` a verdadero.
- Siempre muestra la app a pantalla completa.

**native-run 2.1.0.** Con `--list --json` da una salida estable. En iOS lee la imagen de desarrollador desde Xcode, así que fuera de macOS abrir la app no es realista.

**go-ios 1.3.2.** Comandos `list --details`, `install --path`, `launch`, `syslog`, `pair` y `sign app`. En iOS 17 o superior abrir la app necesita `ios tunnel start`; con `--userspace` no requiere administrador. Hay cambios en `main` posteriores a la 1.3.2.

**xtool.** La 1.26 compila SwiftPM. La 2.0 habla directo con SwiftBuild y abre `.xcodeproj`. En Linux reemplaza `actool`, `xcstringstool`, `codesign` y otras; **no** `ibtool` ni el procesador de App Intents. El comando `xtool sdk` pasó a llamarse `xtool xcode` en la 2.0, y la CLI contempla ambos. Requiere Swift 6.4 y Xcode.

## Los tres enlaces de xtool

- **Issue 167:** pide compatibilidad con Capacitor. Solo se pudo leer una copia parcial, sin sus comentarios.
- **Issue 359: no se pudo leer.** El servicio de lectura limitó las visitas a GitHub en los tres intentos.
- **PR 449:** borrador de la 2.0, abierto. Según su texto del 16 de noviembre, en Linux faltaban catálogos de imágenes, App Intents y storyboards. El código del 21 de diciembre ya resuelve los catálogos.

## Lo que no se revisó

La auditoría cubrió arquitectura, dependencias, comandos, licencias, plantillas y los límites que afectan a esta CLI. No se ejecutaron las suites de pruebas de los siete proyectos ni se recorrieron sus issues, salvo los enlaces de arriba. Los commits y autores salen del historial de Git.
