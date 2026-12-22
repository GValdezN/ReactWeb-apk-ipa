#!/usr/bin/env bash
# Recompila templates/android-lightweight/classes.dex. Solo hace falta si cambias el código Java:
# quien usa la CLI recibe el DEX ya compilado y no necesita Java ni Android SDK.
#
# Ubuntu/Debian: apt install libandroid-23-java dalvik-exchange   (AOSP, Apache-2.0)
# También sirve cualquier android.jar y D8: ANDROID_JAR=... DEXER=d8
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
jar="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
mkdir -p "$out/classes"
javac --release 8 -Xlint:-options -Werror -g:source,lines -classpath "$jar" -d "$out/classes" \
  "$root"/templates/android-lightweight/src/dev/universalmobile/runtime/*.java
if [ "${DEXER:-dx}" = "d8" ]; then
  find "$out/classes" -name '*.class' -exec d8 --release --min-api 24 --lib "$jar" --output "$out" {} +
else
  dalvik-exchange --dex --min-sdk-version=24 --output="$out/classes.dex" "$out/classes"
fi
cp "$out/classes.dex" "$root/templates/android-lightweight/classes.dex"
ls -l "$root/templates/android-lightweight/classes.dex"
