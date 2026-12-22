# Compatibilidad real

Al 22 de diciembre de 2026. Cuatro estados, sin términos medios:

- **Verificado:** se ejecutó y se revisó el resultado.
- **Parcial:** se ejecutó una parte real; se dice cuál.
- **Simulado:** la CLI se probó con dobles de las herramientas. No prueba que la herramienta real responda igual.
- **No ejecutado:** está escrito, nada más.

## Frameworks web, con el motor ligero en Linux

Cada fila es un APK compilado con la CLI empaquetada y aceptado por `apksigner`, `zipalign` y `aapt`.

| Proyecto | Versión | APK | En un teléfono |
| --- | --- | --- | --- |
| React + Vite | React 19, Vite 8.4.5 | Verificado | No ejecutado |
| Vue + Vite | 3.5.48 | Verificado | No ejecutado |
| Svelte + Vite | 5.63.0 | Verificado | No ejecutado |
| Angular | 22.3.4 | Verificado | No ejecutado |
| Next.js exportado | 16.5.3 | Verificado | No ejecutado |
| PWA | Vite 8.4.5 | Verificado | No ejecutado |
| HTML suelto | | Verificado | No ejecutado |
| Sitio remoto por URL | | Verificado | No ejecutado |

SvelteKit con `adapter-static` se detecta, pero no se compiló ningún ejemplo.

## Motores

| Motor | Estado | Qué se comprobó y qué falta |
| --- | --- | --- |
| Android `lightweight` | Verificado, salvo en un teléfono | APK debug y release reales. El servidor de archivos del contenedor se ejecutó en una JVM contra el APK. Falta abrirlo en Android |
| Android `standard` | Parcial, sin compilar | `cap add android` 9.2.0 real y configurado. Gradle 8.14.3 leyó el raíz, el de `app/` y la firma, con un plugin de Android **simulado**. Aquí no hay Android SDK: el servidor de Google está bloqueado en esta máquina y su licencia te toca a ti. La firma de APK y de AAB sí se probó con `apksigner` y `jarsigner` |
| Android `goapk` | Simulado | No se compiló ni ejecutó goapk |
| Android `cordova` | Simulado | |
| Android `deploid` | Simulado | |
| iOS `xtool-capacitor` | Parcial | `cap add ios` real, proyecto transformado y sus paquetes resueltos con Swift 6.4.4. Sin compilar |
| iOS `xtool-webview` | Parcial | Manifiesto y servidor de archivos comprobados con Swift 6.4.4. Sin compilar |
| iOS `xcode` | Simulado | Falta un Mac o GitHub Actions |

## Conexión, permisos y firma

| Función | Estado | Qué se comprobó |
| --- | --- | --- |
| Permisos en Android | Verificado en el APK | `aapt` los lee en el APK del motor ligero. Falta ver el aviso en un teléfono |
| HTTP hacia el `.env` en Android | Parcial | El permiso queda en el APK y la dirección en la web. Ninguna petición salió desde un teléfono |
| `adb reverse` del puerto | Simulado | |
| Permiso de red local de Android 17 | Parcial | El código agregado compila contra las clases de Android 6 y clases simuladas de Capacitor. No se ha ejecutado |
| Textos, HTTP y firma en `ios/` | Parcial | Cambios hechos sobre un proyecto real de `cap add ios`. Sin compilar con Xcode |
| Firma de iOS en GitHub Actions | No ejecutado | |

## Dispositivos

| Acción | Android (adb) | iPhone (go-ios) | iPhone (xtool) | native-run |
| --- | --- | --- | --- | --- |
| Listar | Parcial: adb real, sin teléfono | Simulado | Simulado | Parcial: ejecutado, sin teléfono |
| Instalar | Simulado | Simulado | Simulado | No ejecutado |
| Abrir | Simulado | No ejecutado | No ejecutado | No ejecutado |
| Logs | Simulado | No ejecutado | No existe | No existe |
| Emparejar | El teléfono pide el permiso | No ejecutado | No existe | No existe |

## Sistemas donde corre la CLI

| Sistema | Estado |
| --- | --- |
| Ubuntu 24.04, Node 22 y 24 | Verificado |
| Contenedor `node:24-trixie-slim` | Verificado: instala la CLI y genera un APK. La construcción de `docker/Dockerfile` no se completó aquí por el certificado de esta red |
| Windows | Parcial: las pruebas automáticas pasan en GitHub Actions. Falta usar la CLI con un teléfono |
| WSL2 | Simulado (uso de `adb.exe` y rutas) |
| macOS | Parcial: las pruebas automáticas pasan en GitHub Actions |
| iPadOS como destino | No ejecutado. La plantilla lo declara |

En GitHub Actions pasan las pruebas unitarias y simuladas en Ubuntu, Windows y macOS, y la compilación del APK real en Ubuntu. El trabajo que compila el IPA sin firmar con Xcode todavía no ha llegado a ejecutarse: GitHub no tuvo un Mac libre.

## Pruebas exigidas

| Prueba | Resultado |
| --- | --- |
| Compilación reproducible | Verificada: otra carpeta, los mismos bytes |
| Recursos estáticos | Verificados dentro del APK |
| Navegación, API, persistencia y uso sin conexión | Simulados en jsdom, con la web extraída del APK |
| Generación y firma de APK | Verificadas |
| Actualización | Parcial: misma clave y número mayor. Falta instalarla encima de otra |
| Generación de IPA | No ejecutada |
| Instalación y despliegue por USB | Simulados. **No se inventó ningún resultado de instalación** |

Las pruebas automáticas están separadas: `tests/unit`, `tests/simulated` (todo doblado) y `tests/artifacts` (archivos reales).
