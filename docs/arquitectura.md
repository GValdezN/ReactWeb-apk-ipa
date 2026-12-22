# Arquitectura

```
cli ── web-builder ── framework-detector
 │
 ├── android-engine ── adapters: capacitor, cordova, deploid, goapk
 ├── ios-engine ────── adapters: capacitor, xtool
 ├── device-manager ── adapters: adb, go-ios, xtool, native-run
 ├── signing-manager   claves de Android, firma APK v2, perfiles y entitlements de Apple
 ├── plugin-manager    plugins nativos del proyecto y conflictos con cada motor
 ├── artifact-manager  validación, sumas y manifiesto
 └── core              configuración, procesos, ZIP, registro de motores y contratos
```

## Tres contratos

Están en `packages/core/src/types.ts`.

- **`Adapter`** es la ficha de una herramienta externa: capacidades, requisitos, sistemas, limitaciones, versión y commit auditados, licencia y nivel de evidencia. `check()` dice si está lista.
- **`Engine`** convierte la web en un archivo. `suitable()` devuelve los motivos por los que no sirve y `build()` deja un archivo sin publicar.
- **`DeviceProvider`** lista, instala, abre y lee logs.

Para agregar o cambiar un motor se escribe otro `Engine` y se suma a la lista de `packages/android-engine/src/index.ts` o `packages/ios-engine/src/index.ts`. Lo demás no cambia.

## Flujo de `mobile build`

1. Lee `mobile.config.json` y lo valida con Zod. El mismo esquema genera el JSON Schema.
2. Elige el motor antes de compilar nada, para avisar enseguida si falta algo.
3. Compila la web y hace una copia limpia en `.mobile/www`, sin claves, `.env` ni `node_modules`.
4. El motor genera el archivo.
5. `artifact-manager` lo abre y lo valida: identificador, versión, contenido y firma. Si falla, no se publica.
6. Escribe `manifest.json` y `checksums.sha256`.

## Decisiones

- **Procesos externos por una sola puerta.** Todo pasa por `Runner`. Las pruebas lo reemplazan, así que lo simulado nunca se confunde con lo real.
- **Motor ligero propio.** goapk no tiene licencia, así que no se podía incluir. El reemplazo está en TypeScript, a partir de los formatos públicos de Android. Durante la auditoría se leyó el código de goapk; no se copió nada.
- **Contenedor Android precompilado.** `classes.dex` sale de dos archivos Java en `templates/android-lightweight`. Quien usa la CLI no necesita Java.
- **Origen `https://localhost`.** La web se sirve con un origen seguro y estable, así `localStorage` sobrevive a las actualizaciones. Coincide con el que usa Capacitor en Android.
- **HTTP según el `.env`.** La dirección de la API sale de un solo lugar, el `.env` de la web. Si es `http` se permite solo hacia ese servidor; si es `https` no queda ninguna excepción. El motor ligero lo permite para toda la app, porque su tabla de recursos solo lleva el icono.
- **Los proyectos nativos son del usuario.** La CLI escribe en `android/` e `ios/` solo dentro de bloques marcados o en archivos propios, como `mobile.gradle`, y repetirlo no cambia nada.
- **Secretos.** La configuración guarda nombres de variables, nunca contraseñas. Los logs pasan por un filtro que las oculta, y la CLI se niega a firmar con una clave que Git guardaría.
- **Sin efectos sorpresa.** No instala en un teléfono ni agrega paquetes sin permiso, no desinstala nada y no acepta licencias.
