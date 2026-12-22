#!/usr/bin/env bash
# Ejecuta el servidor de archivos del motor ligero contra un APK real, en una JVM normal. Necesita JDK 17+.
# Uso: scripts/check-android-runtime.sh ruta/al/app.apk
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
find "$root/tests/android-stubs" -name '*.java' -print0 | xargs -0 javac -d "$out" "$root/templates/android-lightweight/src/dev/universalmobile/runtime/LocalSite.java"
java -cp "$out" dev.universalmobile.runtime.LocalSiteTest "${1:-$root/examples/react-vite/mobile-dist/android/app-debug.apk}"
