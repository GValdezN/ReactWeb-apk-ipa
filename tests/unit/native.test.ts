/** Los proyectos nativos de Capacitor tal como los deja la CLI. Solo revisa archivos: aquí no se compila nada. */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { configureAndroid, gradleProblems, keystoreProperties, patchMainActivity } from '@universal-mobile/android-engine';
import { apiVariable, parseConfig, parseEnv, readApi, scopeOf, type BuildContext, type MobileConfigInput } from '@universal-mobile/core';
import { configureIos, exportOptions, installProfile, iosSigning, setPlistKey } from '@universal-mobile/ios-engine';
import { readPlistDict } from '@universal-mobile/artifact-manager';
import { buildCtx, FakeRunner, profileXml, tmp, toolCtx } from '../helpers/fake.ts';

const fixture = join(import.meta.dirname, '../fixtures/capacitor');
let dir: string;
beforeEach(() => { dir = tmp(); cpSync(fixture, dir, { recursive: true }); });
const put = (f: string, c: string): void => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), c, 'latin1'); };
const get = (f: string): string => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');

const all = { camera: 'Para "fotos" & videos', microphone: 'Para notas', location: 'Para el mapa' };
function ctx(input: Partial<MobileConfigInput> = {}, url?: string): BuildContext {
  const t = toolCtx(new FakeRunner([]), { dir });
  const c = buildCtx(t, { input: { permissions: all, ...input } });
  return { ...c, api: url ? readApi(dir, c.config, { API_URL: url }).api : null };
}

describe('dirección de la API en el .env', () => {
  it('lee el formato .env', () => {
    expect(parseEnv('\uFEFFA=1\r\nexport B = "dos # no" # si\nC=http://x:1/#ancla\nD=v # nota\n# E=5\nF=')).toEqual({ A: '1', B: 'dos # no', C: 'http://x:1/#ancla', D: 'v', F: '' });
  });
  it('usa la variable y la prioridad de cada framework', () => {
    put('.env', 'VITE_API_URL=http://localhost:3000\nNEXT_PUBLIC_API_URL=http://localhost:1');
    put('.env.local', 'VITE_API_URL=http://localhost:4000\nNEXT_PUBLIC_API_URL=http://localhost:2');
    put('.env.production', 'VITE_API_URL=https://api.x.cl\nNEXT_PUBLIC_API_URL=http://localhost:3');
    const cfg = (framework: 'vite-react' | 'next') => parseConfig({ appName: 'P', appId: 'cl.a.b', web: { framework } });
    expect(readApi(dir, cfg('vite-react'), {}).api).toMatchObject({ url: 'https://api.x.cl', file: '.env.production', http: false, port: 443, scope: 'public' });
    expect(readApi(dir, cfg('next'), {}).api).toMatchObject({ port: 2, file: '.env.local' });
    expect(readApi(dir, cfg('vite-react'), { VITE_API_URL: 'http://10.0.0.5' }).api).toMatchObject({ file: null, http: true, port: 80, scope: 'lan' });
    expect(apiVariable({ framework: 'vite', apiEnv: 'VITE_BACKEND' })).toBe('VITE_BACKEND');
  });
  it('rechaza un valor que la app no podría usar', () => {
    put('.env', 'API_URL=/api');
    expect(readApi(dir, ctx().config, {}).problem).toContain('"/api"');
  });
  it('distingue el propio aparato, la red local e internet', () => {
    expect(['localhost', '127.0.0.1', '[::1]', '192.168.1.20', '172.20.0.1', 'mi-pc', 'mi-pc.local', '172.40.0.1', 'api.x.cl', '10.x.cl'].map(scopeOf)).toEqual(['loopback', 'loopback', 'loopback', 'lan', 'lan', 'lan', 'lan', 'public', 'public', 'public']);
  });
});

describe('android/', () => {
  const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
  const NSC = 'android/app/src/main/res/xml/mobile_network_security.xml';

  it('declara los permisos una sola vez y repetirlo no cambia nada', () => {
    expect(configureAndroid(ctx({}, 'http://localhost:3000')).length).toBeGreaterThan(3);
    const m = get(MANIFEST);
    for (const p of ['INTERNET', 'ACCESS_NETWORK_STATE', 'VIBRATE', 'CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION']) expect(m.split(`"android.permission.${p}"`)).toHaveLength(2);
    expect(m).toContain('android.hardware.camera" android:required="false"');
    expect(configureAndroid(ctx({}, 'http://localhost:3000'))).toEqual([]);
  });
  it('quitar una función de la configuración la quita del manifiesto, y lo del usuario se respeta', () => {
    writeFileSync(join(dir, MANIFEST), get(MANIFEST).replace('</manifest>', '    <uses-permission android:name="android.permission.NFC" />\n</manifest>'));
    configureAndroid(ctx());
    configureAndroid(ctx({ permissions: {} }));
    expect(get(MANIFEST)).not.toContain('CAMERA');
    expect(get(MANIFEST)).toContain('permission.NFC');
  });
  it('acepta HTTP solo hacia el servidor del .env y con https lo cierra', () => {
    configureAndroid(ctx({}, 'http://localhost:3000'));
    expect(get(MANIFEST)).toContain('android:networkSecurityConfig="@xml/mobile_network_security"');
    expect(get(NSC)).toMatch(/base-config cleartextTrafficPermitted="false"[\s\S]*domain-config cleartextTrafficPermitted="true"[\s\S]*>localhost</);
    configureAndroid(ctx({}, 'https://api.x.cl'));
    expect(get(NSC)).not.toContain('domain-config');
  });
  it('no toca un networkSecurityConfig ajeno', () => {
    writeFileSync(join(dir, MANIFEST), get(MANIFEST).replace('<application', '<application android:networkSecurityConfig="@xml/mio"'));
    const c = ctx({}, 'http://localhost:3000');
    configureAndroid(c);
    expect(get(MANIFEST)).toContain('@xml/mio');
    expect(get(MANIFEST)).not.toContain('mobile_network_security');
  });
  it('en la red local pide el permiso de Android 17', () => {
    configureAndroid(ctx({}, 'http://192.168.1.20:3000'));
    expect(get(MANIFEST)).toContain('ACCESS_LOCAL_NETWORK');
    const java = get('android/app/src/main/java/com/getcapacitor/myapp/MainActivity.java');
    expect(java).toContain('requestPermissions(new String[] {localNetwork}');
    expect(patchMainActivity(java)).toBe(java);
    expect(patchMainActivity('public class MainActivity extends BridgeActivity {}')).toContain('super.onCreate');
    expect(patchMainActivity('class Otra {}')).toBeNull();
  });
  it('el Gradle de app/ queda de acuerdo con la configuración y con el de la carpeta madre', () => {
    configureAndroid(ctx({ version: '2.3.0', buildNumber: 8 }));
    const g = get('android/app/build.gradle');
    expect(g).toContain('applicationId "cl.prueba.app"');
    expect(g).toMatch(/minSdkVersion rootProject[^\n]*\n\s+targetSdkVersion rootProject\.ext\.targetSdkVersion\n\s+versionCode 8\n\s+versionName "2\.3\.0"/);
    expect(g.match(/apply from: 'mobile\.gradle'/g)).toHaveLength(1);
    expect(gradleProblems(join(dir, 'android'))).toEqual([]);
  });
  it('encuentra un Gradle raíz que no calza con el de app/', () => {
    writeFileSync(join(dir, 'android/build.gradle'), get('android/build.gradle').replace('apply from: "variables.gradle"', '// apply from: "variables.gradle"'));
    writeFileSync(join(dir, 'android/variables.gradle'), get('android/variables.gradle').replace(/targetSdkVersion = \d+/, 'targetSdkVersion = 99').replace(/.*junitVersion.*/, ''));
    expect(gradleProblems(join(dir, 'android')).join()).toMatch(/no carga variables\.gradle[\s\S]*junitVersion[\s\S]*99/);
  });
  it('la firma apunta a la clave, no escribe la contraseña y conserva la que puso el usuario', () => {
    configureAndroid(ctx({ android: { signing: { keystore: 'signing/android/up.p12', alias: 'upload' } } }));
    const k = get('android/keystore.properties');
    expect(k).toContain(`storeFile=${join(dir, 'signing/android/up.p12').replace(/\\/g, '/')}`);
    expect(k).not.toMatch(/^storePassword=/m);
    const again = keystoreProperties(`${k}storePassword=mía\n`, { storeFile: 'C:\\claves\\up.p12', keyAlias: 'x', storePasswordEnv: 'PW' });
    expect(again).toMatch(/^storeFile=C:\/claves\/up\.p12$/m);
    expect(again).toMatch(/^storePassword=mía$/m);
  });
});

describe('ios/', () => {
  const PLIST = 'ios/App/App/Info.plist';
  const PROJECT = 'ios/App/App.xcodeproj/project.pbxproj';
  const plist = (): Record<string, unknown> => readPlistDict(readFileSync(join(dir, PLIST)));

  it('pone los motivos de uso, HTTP hacia el .env y repetirlo no cambia nada', () => {
    configureIos(ctx({}, 'http://192.168.1.20:3000'));
    expect(plist()).toMatchObject({ NSCameraUsageDescription: all.camera, NSMicrophoneUsageDescription: 'Para notas', NSLocationWhenInUseUsageDescription: 'Para el mapa', CFBundleName: '$(PRODUCT_NAME)' });
    expect(get(PLIST)).toMatch(/NSExceptionDomains<\/key>\s*<dict>\s*<key>192\.168\.1\.20<\/key>/);
    expect(plist().NSLocalNetworkUsageDescription).toBeTruthy();
    expect(configureIos(ctx({}, 'http://192.168.1.20:3000'))).toEqual([]);
  });
  it('con https y sin funciones queda como estaba', () => {
    const before = plist();
    const text = get(PLIST);
    configureIos(ctx({}, 'http://localhost:3000'));
    configureIos(ctx({ permissions: {} }, 'https://api.x.cl'));
    expect(plist()).toEqual(before);
    expect(get(PLIST)).toBe(text);
  });
  it('respeta una clave que ya puso el usuario', () => {
    const own = '<plist><dict><!-- <key>K</key> --><key>A</key><dict><key>K</key><true/></dict><key>K</key><string>mía</string></dict></plist>';
    expect(setPlistKey(own, 'K', '<string>x</string>')).toEqual({ xml: own, owned: false });
  });
  it('mueve entitlements y deja la firma en el proyecto', () => {
    put('mi.entitlements', '<plist><dict/></plist>');
    put('signing/ios/tienda.mobileprovision', profileXml('cl.prueba.app'));
    configureIos(ctx({ version: '2.0.0', ios: { entitlements: 'mi.entitlements' } }));
    const p = get(PROJECT);
    expect(get('ios/App/App/App.entitlements')).toContain('<plist>');
    for (const s of ['PRODUCT_BUNDLE_IDENTIFIER = cl.prueba.app;', 'MARKETING_VERSION = 2.0.0;', 'DEVELOPMENT_TEAM = ABCDE12345;', 'CODE_SIGN_STYLE = Manual;', 'PROVISIONING_PROFILE_SPECIFIER = Perfil;', 'CODE_SIGN_ENTITLEMENTS = App/App.entitlements;', 'CODE_SIGN_IDENTITY = "Apple Distribution";']) expect(p.split(s)).toHaveLength(3);
    expect(p.match(/CODE_SIGN_IDENTITY = "iPhone Developer";/g)).toHaveLength(2);
  });
  it('un perfil vencido o de otra app se rechaza con el motivo', () => {
    put('signing/ios/a.mobileprovision', profileXml('cl.otra.app'));
    put('signing/ios/b.mobileprovision', profileXml('cl.prueba.app', '2020-01-01T00:00:00Z'));
    expect(() => iosSigning(dir, ctx().config)).toThrow(/cl\.otra\.app[\s\S]*venció/);
  });
  it('deduce cómo exportar y, en macOS, copia el perfil donde Xcode lo busca', () => {
    put('signing/ios/a.mobileprovision', profileXml('cl.prueba.app').replace('<key>Name', '<key>UUID</key><string>AAAA-1</string><key>Name'));
    const c = ctx();
    const s = iosSigning(dir, c.config);
    expect(s).toMatchObject({ teamId: 'ABCDE12345', exportMethod: 'release-testing', uuid: 'AAAA-1' });
    expect(exportOptions(c.config, s)).toMatch(/release-testing[\s\S]*manual[\s\S]*Perfil/);
    installProfile({ ...c, host: 'macos' }, s, dir);
    expect(readFileSync(join(dir, 'Library/Developer/Xcode/UserData/Provisioning Profiles/AAAA-1.mobileprovision'), 'latin1')).toContain('AAAA-1');
  });
});

it('con archivos CRLF, como los deja Git en Windows, configura igual y conserva los saltos de línea', () => {
  const files = ['android/app/build.gradle', 'android/variables.gradle', 'android/build.gradle', 'android/app/src/main/AndroidManifest.xml', 'android/app/src/main/java/com/getcapacitor/myapp/MainActivity.java', 'ios/App/App/Info.plist', 'ios/App/App.xcodeproj/project.pbxproj'];
  for (const f of files) writeFileSync(join(dir, f), get(f).replace(/\n/g, '\r\n'));
  const c = ctx({ version: '2.0.0' }, 'http://192.168.1.20:3000');
  configureAndroid(c);
  configureIos(c);
  for (const f of files) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/[^\r]\n/);
  expect(get('android/app/build.gradle')).toContain('targetSdkVersion rootProject.ext.targetSdkVersion');
  expect(get('ios/App/App.xcodeproj/project.pbxproj')).toContain('MARKETING_VERSION = 2.0.0;');
  expect(gradleProblems(join(dir, 'android'))).toEqual([]);
  expect([...configureAndroid(c), ...configureIos(c)]).toEqual([]);
});
