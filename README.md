# Universal Mobile CLI

Convierte un proyecto web que ya tienes en una app instalable, sin reescribirlo.

```bash
cd mi-proyecto-react
mobile init
mobile build          # APK de Android
mobile run --usb      # compila, instala y abre en el teléfono conectado
```

Reconoce React, Vue y Svelte con Vite, Angular, Next.js con exportación estática, HTML suelto, PWA y sitios remotos.

> **Estado: 0.2.0.** El APK del motor ligero se compila de verdad y pasa las herramientas de Android.
> Nada se ha probado todavía en un teléfono, y no se ha generado ningún IPA real.
> El detalle, sin adornos, está en [docs/compatibilidad.md](docs/compatibilidad.md).

## Instalar

Necesitas Node.js 22.12 o superior (24 si vas a usar Capacitor). Todavía no está publicada en npm: se instala desde el archivo `.tgz`.

```bash
npm install -g ./universal-mobile-cli-0.2.0.tgz
```

El `./` importa: sin él, npm cree que es un repositorio de GitHub. También están `scripts/install.sh` y `scripts/install.ps1`.

La dirección de tu API sale del `.env` de tu web (`VITE_API_URL=http://localhost:3000`). Eso, los permisos del teléfono y la firma están en [docs/proyecto-nativo.md](docs/proyecto-nativo.md).

Para probar en tu teléfono desde Windows, sigue [docs/probar-en-tu-computador.md](docs/probar-en-tu-computador.md).

## Comandos

| Comando | Qué hace |
| --- | --- |
| `mobile init` | Detecta el proyecto y crea `mobile.config.json`. `--url` empaqueta un sitio remoto, `--ios` agrega iOS, `--android-keystore <ruta>` crea tu clave de producción |
| `mobile prepare [android\|ios]` | Crea `android/` e `ios/` y las deja listas: permisos, Gradle, firma y HTTP hacia tu `.env`. No compila |
| `mobile doctor` | Dice qué hay, qué falta y qué puedes compilar aquí. `--fix` arregla solo lo que está dentro del proyecto |
| `mobile build [android\|ios]` | Compila. `--all`, `--release`, `--aab`, `--engine <motor>`, `--skip-web` |
| `mobile run [android\|ios]` | Compila, instala y abre. `--usb`, `--device <id>` |
| `mobile devices` | Lista los dispositivos |
| `mobile install app.apk` | Instala un `.apk` o `.ipa` ya compilado |
| `mobile logs` | Logs de la app. `--all` muestra todo el dispositivo |
| `mobile watch` | Recompila al guardar. Con `--usb` o `--device` también reinstala |
| `mobile clean` | Borra `mobile-dist/` y `.mobile/` |

Antes de instalar siempre pregunta; `--yes` lo autoriza de antemano. Nunca desinstala nada. Con varios dispositivos exige `--device`.

## Motores

| Android | Para qué | Necesita |
| --- | --- | --- |
| `lightweight` | APK rápido, sin plugins nativos | Solo Node.js |
| `standard` | APK y AAB, con plugins de Capacitor | Android SDK, JDK 21, Node 24 |
| `goapk`, `cordova`, `deploid` | Alternativas, si ya las usas | Tenerlas instaladas |

| iOS | Para qué | Necesita |
| --- | --- | --- |
| `xcode` (C) | El camino estable | macOS con Xcode, o GitHub Actions |
| `xtool-webview` (B) | Plantilla propia, desde Linux o WSL2 | xtool, Swift y tu Xcode.xip |
| `xtool-capacitor` (A) | Capacitor con plugins, desde Linux o WSL2 | Lo anterior, con xtool 2.0 beta |

Con `auto`, el valor inicial, se usa el primero que sirva y la CLI dice cuál eligió. El motor ligero **no** equivale al estándar:
no admite plugins nativos ni genera AAB.

## Qué deja

```
mobile-dist/
├── android/app-debug.apk, app-release.apk, app-release.aab
├── ios/app.ipa
├── logs/
├── checksums.sha256
└── manifest.json      versión, motor, firma, commit, suma, dónde se compiló y cada validación
```

Un archivo solo llega ahí si existe y pasa sus validaciones.

## Desarrollo

```bash
pnpm install
pnpm typecheck
pnpm test:unit                                   # unitarias y simuladas
(cd examples/react-vite && npm ci) && pnpm test:artifacts   # APK real
pnpm pack:cli                                    # deja el .tgz en dist-packages/
node scripts/compat-matrix.mts                   # un APK real por framework
scripts/check-android-runtime.sh ruta/app.apk
scripts/check-gradle.sh ruta/proyecto            # lee los build.gradle, con un plugin de Android simulado
scripts/check-ios-template.sh                    # necesita Docker
scripts/build-android-runtime.sh                 # solo si cambias el contenedor Java
```

- [Arquitectura](docs/arquitectura.md)
- [Las carpetas android/ e ios/](docs/proyecto-nativo.md)
- [Compatibilidad real](docs/compatibilidad.md)
- [iOS](docs/ios.md)
- [Dependencias, licencias y limitaciones](docs/licencias-y-limitaciones.md)
- [Auditoría de los siete repositorios](research/auditoria.md)

Licencia MIT.
