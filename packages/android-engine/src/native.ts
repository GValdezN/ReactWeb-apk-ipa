import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { assetPath, httpHosts, MobileError, xmlEscape, type BuildContext, type MobileConfig } from '@universal-mobile/core';

export interface AndroidAccess { permissions: string[]; features: string[] }

const p = (n: string): string => `android.permission.${n}`;

/** Lo que declara el manifiesto para que la web use las funciones del teléfono. */
export function androidAccess(c: MobileConfig): AndroidAccess {
  const permissions = [...c.android.permissions, p('ACCESS_NETWORK_STATE'), p('VIBRATE')];
  const features: string[] = [];
  if (c.permissions.camera) { permissions.push(p('CAMERA')); features.push('android.hardware.camera', 'android.hardware.camera.autofocus'); }
  if (c.permissions.microphone) { permissions.push(p('RECORD_AUDIO'), p('MODIFY_AUDIO_SETTINGS')); features.push('android.hardware.microphone'); }
  if (c.permissions.location) { permissions.push(p('ACCESS_COARSE_LOCATION'), p('ACCESS_FINE_LOCATION')); features.push('android.hardware.location', 'android.hardware.location.gps'); }
  return { permissions: [...new Set(permissions)], features };
}

const BEGIN = '<!-- mobile: inicio. Se genera desde mobile.config.json -->';
const END = '<!-- mobile: fin -->';
const NSC = '@xml/mobile_network_security';

/** Reescribe solo el bloque propio y respeta todo lo que haya puesto el usuario. */
export function patchManifest(xml: string, a: AndroidAccess): { xml: string; ownNetworkConfig: boolean } {
  const block = new RegExp(`[ \\t]*${BEGIN}[\\s\\S]*?${END}\\n?`, 'g');
  let out = xml.replace(block, '');
  const visible = out.replace(/<!--[\s\S]*?-->/g, '');
  const has = (tag: string, name: string): boolean => new RegExp(`<${tag}\\b[^>]*android:name="${name.replace(/\./g, '\\.')}"`).test(visible);
  const lines = [
    ...a.permissions.filter((n) => !has('uses-permission', n)).map((n) => `<uses-permission android:name="${n}" />`),
    // required="false": Google Play no esconde la app en equipos que no traen esa pieza.
    ...a.features.filter((n) => !has('uses-feature', n)).map((n) => `<uses-feature android:name="${n}" android:required="false" />`),
  ];
  const end = out.lastIndexOf('</manifest>');
  if (end < 0 || !/<application\b/.test(visible)) throw new MobileError('ANDROID_MANIFEST', 'AndroidManifest.xml no tiene la forma esperada.');
  if (lines.length) out = `${out.slice(0, end).trimEnd()}\n\n    ${BEGIN}\n${lines.map((l) => `    ${l}\n`).join('')}    ${END}\n${out.slice(end)}`;
  const current = visible.match(/<application\b[^>]*?android:networkSecurityConfig="([^"]*)"/)?.[1];
  if (current === undefined) out = out.replace(/<application\b/, `<application\n        android:networkSecurityConfig="${NSC}"`);
  return { xml: out, ownNetworkConfig: current === undefined || current === NSC };
}

export function networkSecurityXml(hosts: string[]): string {
  const allow = hosts.length ? `
    <!-- HTTP sin cifrar, solo hacia el servidor del .env. Con una dirección https este bloque desaparece. -->
    <domain-config cleartextTrafficPermitted="true">
${hosts.map((h) => `        <domain includeSubdomains="false">${xmlEscape(h.replace(/^\[|\]$/g, ''))}</domain>`).join('\n')}
    </domain-config>` : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Generado por Universal Mobile CLI. No lo edites. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />${allow}
</network-security-config>
`;
}

/** Deja app/build.gradle de acuerdo con mobile.config.json y con variables.gradle, el de la carpeta madre. */
export function patchAppGradle(gradle: string, v: { appId: string; version: string; build: number }): string {
  if (!/\bversionCode\b/.test(gradle) || !/\bversionName\b/.test(gradle)) {
    throw new MobileError('GRADLE_VERSION', 'No encontré versionCode y versionName en android/app/build.gradle.', 'Agrégalos en defaultConfig.');
  }
  let out = gradle
    .replace(/\bapplicationId(\s*=?\s*)(["'])[^"']*\2/, `applicationId$1"${v.appId}"`)
    .replace(/\bversionCode(\s*=?\s*)\d+/, `versionCode$1${v.build}`)
    .replace(/\bversionName(\s*=?\s*)(["'])[^"']*\2/, `versionName$1"${v.version}"`);
  if (!/\btargetSdk(Version)?\b/.test(out)) out = out.replace(/^([ \t]*)minSdkVersion\s+rootProject\.ext\.minSdkVersion[ \t]*$/m, '$&\n$1targetSdkVersion rootProject.ext.targetSdkVersion');
  if (!/apply from:\s*['"]mobile\.gradle['"]/.test(out)) out = `${out.trimEnd()}\n\napply from: 'mobile.gradle'\n`;
  return out;
}

/** Revisa que el Gradle raíz y el de app/ calcen. Devuelve lo que esté roto. */
export function gradleProblems(android: string): string[] {
  const read = (...f: string[]): string => { const x = join(android, ...f); return existsSync(x) ? readFileSync(x, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '') : ''; };
  const root = read('build.gradle');
  const vars = read('variables.gradle');
  const app = read('app', 'build.gradle');
  const settings = read('settings.gradle');
  const out: string[] = [];
  if (!root) out.push('falta android/build.gradle, el Gradle raíz');
  else {
    if (!/com\.android\.tools\.build:gradle:|id\s*\(?['"]com\.android\.application['"]/.test(root)) out.push('android/build.gradle no declara el plugin de Android');
    if (!/\bgoogle\(\)/.test(root + settings)) out.push('android/build.gradle no tiene el repositorio google()');
    if (vars && !/apply from:\s*["']variables\.gradle["']/.test(root)) out.push('android/build.gradle no carga variables.gradle, y app/build.gradle toma de ahí sus versiones');
  }
  if (!/include\s*\(?\s*['"]:app['"]/.test(settings)) out.push('android/settings.gradle no incluye el módulo :app');
  if (!existsSync(join(android, 'gradle', 'wrapper', 'gradle-wrapper.properties')) || !existsSync(join(android, 'gradlew'))) out.push('falta el Gradle Wrapper (gradlew)');
  if (!/com\.android\.application/.test(app)) out.push('android/app/build.gradle no aplica com.android.application');
  if (!/\bnamespace\b/.test(app)) out.push('android/app/build.gradle no define namespace');
  const num = (k: string): number => Number(vars.match(new RegExp(`\\b${k}\\s*=\\s*(\\d+)`))?.[1] ?? 0);
  for (const m of new Set([...app.matchAll(/rootProject\.ext\.(\w+)/g)].map((x) => x[1]!))) {
    if (!new RegExp(`\\b${m}\\s*=`).test(vars + root)) out.push(`app/build.gradle usa ${m}, que no está definido en variables.gradle`);
  }
  const [min, target, compile] = [num('minSdkVersion'), num('targetSdkVersion'), num('compileSdkVersion')];
  if (compile && target > compile) out.push(`targetSdkVersion (${target}) no puede ser mayor que compileSdkVersion (${compile})`);
  if (target && min > target) out.push(`minSdkVersion (${min}) no puede ser mayor que targetSdkVersion (${target})`);
  return out;
}

/** Ruta y alias de la clave para Gradle y Android Studio. Nunca escribe contraseñas, y conserva las que haya puesto el usuario. */
export function keystoreProperties(existing: string, s: { storeFile: string; keyAlias: string; storePasswordEnv: string }): string {
  const own = existing.split(/\r?\n/).filter((l) => /^\s*storePassword\s*[=:]/.test(l));
  return `# Generado por Universal Mobile CLI. Git ignora este archivo: no lo compartas.
# Para compilar desde Android Studio, agrega aquí una línea: storePassword=tu contraseña
storeFile=${s.storeFile.replace(/\\/g, '/')}
keyAlias=${s.keyAlias}
storePasswordEnv=${s.storePasswordEnv}
${own.map((l) => `${l}\n`).join('')}`;
}

/** Desde Android 17 hay que pedir permiso para hablar con equipos de la red local; Capacitor no lo pide. */
export function patchMainActivity(java: string): string | null {
  if (java.includes('ACCESS_LOCAL_NETWORK')) return java;
  const ask = `
        // Agregado por Universal Mobile CLI: la API del .env está en la red local y Android 17 exige este permiso.
        String localNetwork = "android.permission.ACCESS_LOCAL_NETWORK";
        if (android.os.Build.VERSION.SDK_INT >= 37
                && checkSelfPermission(localNetwork) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {localNetwork}, 9137);
        }`;
  if (/^[ \t]*super\.onCreate\(\w+\);/m.test(java)) return java.replace(/^[ \t]*super\.onCreate\(\w+\);/m, (m) => m + ask);
  const out = java.replace(/(class MainActivity extends BridgeActivity\s*\{)\s*\}/, (_m, head: string) => `${head}

    @Override
    protected void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);${ask}
    }
}`);
  return out === java ? null : out;
}

function findFile(dir: string, name: string): string | null {
  if (!existsSync(dir)) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) { const r = findFile(f, name); if (r) return r; } else if (e.name === name) return f;
  }
  return null;
}

/** Deja el proyecto android/ de Capacitor listo para Gradle y para Android Studio. Repetirlo no cambia nada. Devuelve los archivos tocados. */
export function configureAndroid(ctx: BuildContext, keyAlias?: string): string[] {
  const { config: c, api } = ctx;
  const android = join(ctx.projectDir, 'android');
  const main = join(android, 'app', 'src', 'main');
  const touched: string[] = [];
  const write = (file: string, text: string): void => {
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    touched.push(relative(ctx.projectDir, file).replace(/\\/g, '/'));
  };
  const read = (file: string): string => {
    if (!existsSync(file)) throw new MobileError('ANDROID_PROJECT', `Falta ${relative(ctx.projectDir, file)}.`, 'Si borraste algo de android/, borra la carpeta completa y repite el comando para crearla de nuevo.');
    return readFileSync(file, 'utf8');
  };

  const gradle = join(android, 'app', 'build.gradle');
  write(gradle, patchAppGradle(read(gradle), { appId: c.appId, version: c.version, build: c.buildNumber }));
  write(join(android, 'app', 'mobile.gradle'), readFileSync(assetPath('android-standard', 'mobile.gradle'), 'utf8'));
  const s = c.android.signing;
  if (s) {
    const file = join(android, 'keystore.properties');
    const store = isAbsolute(s.keystore) ? s.keystore : resolve(ctx.projectDir, s.keystore);
    write(file, keystoreProperties(existsSync(file) ? readFileSync(file, 'utf8') : '', { storeFile: store, keyAlias: keyAlias ?? s.alias ?? 'upload', storePasswordEnv: s.storePasswordEnv }));
  }

  const access = androidAccess(c);
  if (api?.scope === 'lan') access.permissions.push(p('ACCESS_LOCAL_NETWORK'));
  const manifest = join(main, 'AndroidManifest.xml');
  const m = patchManifest(read(manifest), access);
  write(manifest, m.xml);
  const hosts = httpHosts(c, api);
  if (m.ownNetworkConfig) write(join(main, 'res', 'xml', 'mobile_network_security.xml'), networkSecurityXml(hosts));
  else if (hosts.length) ctx.logger.warn(`Tu AndroidManifest.xml usa su propio networkSecurityConfig. Permite ahí HTTP hacia ${hosts.join(', ')}.`);

  allowMixedContent(join(main, 'assets', 'capacitor.config.json'), hosts.length > 0);
  if (api?.scope === 'lan') {
    const activity = findFile(join(main, 'java'), 'MainActivity.java');
    const java = activity ? patchMainActivity(readFileSync(activity, 'utf8')) : null;
    if (activity && java) write(activity, java);
    else ctx.logger.warn('Tu MainActivity es propia: en Android 17 debe pedir el permiso ACCESS_LOCAL_NETWORK para llegar a la API de tu red local.');
  }
  return touched;
}

/** Sobre la copia que genera "cap sync", no sobre tu capacitor.config: la web va en https://localhost y la API en http. */
function allowMixedContent(file: string, on: boolean): void {
  if (!on || !existsSync(file)) return;
  const cfg = JSON.parse(readFileSync(file, 'utf8')) as { android?: object };
  writeFileSync(file, `${JSON.stringify({ ...cfg, android: { ...cfg.android, allowMixedContent: true } }, null, '\t')}\n`);
}

