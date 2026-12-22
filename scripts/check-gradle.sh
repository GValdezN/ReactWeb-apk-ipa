#!/usr/bin/env bash
# Hace que un Gradle real lea los build.gradle de un proyecto preparado, con un plugin de Android SIMULADO.
# No necesita Android SDK, no descarga nada y no compila la app.
# Uso: scripts/check-gradle.sh ruta/al/proyecto   (con "mobile prepare android" ya ejecutado)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
app="$(cd "$1" && pwd)/android"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
home="$(dirname "$(dirname "$(readlink -f "$(command -v gradle)")")")"
mkdir -p "$out/classes/META-INF/gradle-plugins" "$out/repo"
java -cp "$home/lib/*" org.codehaus.groovy.tools.FileSystemCompiler -cp "$(ls "$home"/lib/*.jar "$home"/lib/plugins/*.jar | tr '\n' ':')" -d "$out/classes" "$root/tests/gradle-stubs/FakeAndroid.groovy"
for id in com.android.application com.android.library; do echo 'implementation-class=FakeAndroid' > "$out/classes/META-INF/gradle-plugins/$id.properties"; done
(cd "$out/classes" && jar cf "$out/fake.jar" .)
# Cualquier dependencia de los buildscript se responde con el plugin simulado.
cat > "$out/init.gradle" <<GRADLE
allprojects { p ->
  p.buildscript.configurations.classpath.withDependencies { deps ->
    deps.clear()
    deps.add(p.buildscript.dependencies.create(p.files('$out/fake.jar')))
  }
}
GRADLE
cd "$app"
gradle --offline --no-daemon --console=plain -q --project-cache-dir "$out/cache" -g "$out/home" -I "$out/init.gradle" :app:mobileReport
