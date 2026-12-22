/** PRUEBAS SIMULADAS: Gradle, xtool, adb, go-ios y Xcode son dobles. No demuestran nada sobre un teléfono real. */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assembleApk, readIcon } from '@universal-mobile/android-engine';
import { readManifest } from '@universal-mobile/artifact-manager';
import { ConsoleLogger, type HostOS } from '@universal-mobile/core';
import { createKeystore, loadKeystore, signApkV2 } from '@universal-mobile/signing-manager';
import { main } from '../../packages/cli/src/cli.ts';
import type { AppDeps } from '../../packages/cli/src/context.ts';
import { FakeRunner, fakeIpa, tmp, type Handler } from '../helpers/fake.ts';

const APP = 'cl.prueba.app';
let dir: string;
let log: string[];
let home: string;
beforeAll(() => { home = tmp(); });
beforeEach(() => { dir = tmp(); log = []; put('www/index.html', '<h1>hola</h1>'); config({}); });

const put = (f: string, c: string | object): void => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), typeof c === 'string' ? c : JSON.stringify(c)); };
const config = (extra: object): void => put('mobile.config.json', { appName: 'Prueba', appId: APP, web: { framework: 'static', webDir: 'www' }, ...extra });

async function mobile(args: string[], runner: FakeRunner, o: { host?: HostOS; env?: Record<string, string>; ask?: AppDeps['ask'] } = {}): Promise<number> {
  const logger = new ConsoleLogger({ quiet: true });
  for (const k of ['info', 'step', 'warn', 'error'] as const) { const orig = logger[k].bind(logger); logger[k] = (m) => { log.push(logger.redactor.apply(m)); if (k === 'info' || k === 'step') orig(m); }; }
  return main(['node', 'mobile', ...args], () => ({ cwd: dir, env: { UNIVERSAL_MOBILE_HOME: home, ...o.env }, host: o.host ?? 'linux', logger, runner, ask: o.ask ?? null }));
}
const out = (): string => log.join('\n');
const native = join(import.meta.dirname, '../fixtures/capacitor');

const adb = (devices: string, more: Handler = () => undefined): FakeRunner => new FakeRunner(['adb'], (c, a, opt) => more(c, a, opt) ?? (a[0] === 'devices' ? { stdout: `List of devices attached\n${devices}\n` } : a.includes('install') ? { stdout: 'Performing Streamed Install\nSuccess\n' } : { stdout: 'Events injected: 1\n' }));

describe('Android por USB (simulado)', () => {
  it('compila, instala y abre con un solo comando', async () => {
    const r = adb('R1 device usb:1 model:Pixel');
    expect(await mobile(['run', '--usb', '--yes'], r)).toBe(0);
    const apk = join(dir, 'mobile-dist/android/app-debug.apk');
    expect(r.lines()).toContain(`adb -s R1 install -r ${apk}`);
    expect(r.lines().at(-1)).toBe(`adb -s R1 shell monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
  });
  it('conecta localhost del teléfono con el computador antes de abrir la app', async () => {
    put('.env', 'API_URL=http://localhost:3000');
    const r = adb('R1 device');
    expect(await mobile(['run', '--yes'], r)).toBe(0);
    expect(r.lines().at(-2)).toBe('adb -s R1 reverse tcp:3000 tcp:3000');
    put('.env', 'API_URL=https://api.x.cl');
    const s = adb('R1 device');
    expect(await mobile(['run', '--yes'], s)).toBe(0);
    expect(s.lines().some((l) => l.includes('reverse'))).toBe(false);
  });
  it('no instala sin permiso', async () => {
    const r = adb('R1 device');
    expect(await mobile(['run'], r)).toBe(1);
    expect(out()).toContain('--yes');
    expect(await mobile(['run'], r, { ask: async () => 'n' })).toBe(1);
    expect(r.lines().some((l) => l.includes('install'))).toBe(false);
  });
  it('con varios teléfonos exige elegir', async () => {
    const r = adb('R1 device\nR2 device');
    expect(await mobile(['run', '--yes'], r)).toBe(1);
    expect(out()).toMatch(/2 dispositivos[\s\S]*R1[\s\S]*R2/);
    expect(existsSync(join(dir, 'mobile-dist'))).toBe(false);
    expect(await mobile(['run', '--yes', '--device', 'r2'], r)).toBe(0);
  });
  it('--usb ignora emuladores y redes', async () => {
    expect(await mobile(['run', '--usb', '--yes'], adb('emulator-5554 device\n10.0.0.2:5555 device'))).toBe(1);
    expect(out()).toContain('por USB');
  });
  it('sin autorizar explica qué hacer', async () => {
    expect(await mobile(['run', '--yes'], adb('R1 unauthorized'))).toBe(1);
    expect(out()).toContain('depuración por USB');
  });
  it('traduce el rechazo por firma distinta y no desinstala nada', async () => {
    const r = adb('R1 device', (_c, a) => (a.includes('install') ? { code: 1, stderr: 'adb: failed to install: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: x]' } : undefined));
    expect(await mobile(['run', '--yes'], r)).toBe(1);
    expect(out()).toContain('otra firma');
    expect(r.lines().some((l) => l.includes('uninstall'))).toBe(false);
  });
  it('en WSL usa adb.exe con rutas de Windows', async () => {
    const r = new FakeRunner(['adb.exe', 'adb'], (c, a) => (c === 'wslpath' ? { stdout: 'C:\\app.apk\n' } : a[0] === 'devices' ? { stdout: 'R1 device\n' } : { stdout: 'Success\n' }));
    expect(await mobile(['run', '--yes'], r, { host: 'wsl' })).toBe(0);
    expect(r.lines()).toContain('adb.exe -s R1 install -r C:\\app.apk');
  });
  it('install valida el archivo antes de tocar el teléfono', async () => {
    put('malo.apk', 'esto no es un apk');
    const r = adb('R1 device');
    expect(await mobile(['install', 'malo.apk', '--yes'], r)).toBe(1);
    expect(r.lines().some((l) => l.includes(' install '))).toBe(false);
    expect(await mobile(['install', 'x.exe', '--yes'], r)).toBe(1);
  });
  it('logs filtra por la app', async () => {
    const r = adb('R1 device', (_c, a) => (a.includes('pidof') ? { stdout: '4321\n' } : a.includes('logcat') ? { stdout: 'I/UniversalMobile: hola\n' } : undefined));
    expect(await mobile(['logs'], r)).toBe(0);
    expect(r.lines().at(-1)).toContain('--pid=4321');
    expect(out()).toContain('hola');
  });
});

describe('motor estándar con Gradle (simulado)', () => {
  function project(): { env: Record<string, string> } {
    const sdk = tmp();
    mkdirSync(join(sdk, 'licenses')); writeFileSync(join(sdk, 'licenses/android-sdk-license'), 'x'); mkdirSync(join(sdk, 'platforms/android-37'), { recursive: true });
    for (const p of ['core', 'cli', 'android']) put(`node_modules/@capacitor/${p}/package.json`, { version: Number.parseInt(process.versions.node, 10) >= 24 ? '9.2.0' : '8.0.0' });
    return { env: { ANDROID_HOME: sdk } };
  }
  const gradle: Handler = (c, a, o) => {
    if (c === 'java') return { stderr: 'openjdk version "21.0.1"' };
    if (c === process.execPath && a.includes('add')) cpSync(join(native, a.at(-1)!), join(dir, a.at(-1)!), { recursive: true });
    if (c === 'sh') {
      const g = readFileSync(join(dir, 'android/app/build.gradle'), 'utf8');
      const apk = assembleApk({ appId: APP, appName: 'P', version: g.match(/versionName "(.+)"/)![1]!, buildNumber: Number(g.match(/versionCode (\d+)/)![1]), minSdk: 26, targetSdk: 37, permissions: [], debuggable: false, webDir: join(dir, 'www'), icon: readIcon(dir, undefined), dex: Buffer.from('dex\n035') });
      mkdirSync(join(o.cwd!, 'app/build/outputs/apk/release'), { recursive: true });
      writeFileSync(join(o.cwd!, 'app/build/outputs/apk/release/app-release-unsigned.apk'), apk);
    }
    return undefined;
  };
  it('compila, firma con tu clave y no deja la contraseña en ningún log ni comando', async () => {
    const { env } = project();
    const ks = join(tmp(), 'up.p12');
    createKeystore(ks, { password: 'supersecreta', commonName: 'Prod', alias: 'upload' });
    config({ version: '2.0.0', buildNumber: 5, android: { engine: 'standard', signing: { keystore: ks, alias: 'upload', storePasswordEnv: 'PW' } } });
    const r = new FakeRunner(['java'], gradle);
    expect(await mobile(['build', 'android', '--release'], r, { env: { ...env, PW: 'supersecreta' } }), out()).toBe(0);
    const m = readManifest(dir)!.artifacts[0]!;
    expect(m).toMatchObject({ file: 'android/app-release.apk', engine: 'standard', version: '2.0.0', buildNumber: 5, signing: { state: 'signed' } });
    const logs = readdirSync(join(dir, 'mobile-dist/logs')).map((f) => readFileSync(join(dir, 'mobile-dist/logs', f), 'utf8')).join();
    expect(logs + out() + r.lines().join()).not.toContain('supersecreta');
  });
  it('si Gradle ya firmó con tu clave, se publica tal cual', async () => {
    const { env } = project();
    const ks = join(tmp(), 'up.p12');
    createKeystore(ks, { password: 'supersecreta', commonName: 'Prod', alias: 'upload' });
    config({ android: { engine: 'standard', signing: { keystore: ks, alias: 'upload', storePasswordEnv: 'PW' } } });
    let signed: Buffer | undefined;
    const r = new FakeRunner(['java'], (c, a, o) => {
      const x = gradle(c, a, o);
      if (c === 'sh') {
        expect(o.env!.PW).toBe('supersecreta');
        const d = join(o.cwd!, 'app/build/outputs/apk/release');
        signed = signApkV2(readFileSync(join(d, 'app-release-unsigned.apk')), loadKeystore(ks, 'supersecreta', 'upload'));
        writeFileSync(join(d, 'app-release.apk'), signed);
        writeFileSync(join(d, 'output-metadata.json'), '{"elements":[{"outputFile":"app-release.apk"}]}');
      }
      return x;
    });
    expect(await mobile(['build', 'android', '--release'], r, { env: { ...env, PW: 'supersecreta' } }), out()).toBe(0);
    expect(readFileSync(join(dir, 'mobile-dist/android/app-release.apk')).equals(signed!)).toBe(true);
  });
  it('prepare crea y configura android/ e ios/ sin compilar la app', async () => {
    const { env } = project();
    put('node_modules/@capacitor/ios/package.json', { version: '8.0.0' });
    put('.env', 'API_URL=http://localhost:3000');
    config({ platforms: ['android', 'ios'], permissions: { camera: 'Para fotos' } });
    const r = new FakeRunner(['java'], gradle);
    expect(await mobile(['prepare'], r, { env }), out()).toBe(0);
    expect(readFileSync(join(dir, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).toContain('permission.CAMERA');
    expect(readFileSync(join(dir, 'ios/App/App/Info.plist'), 'utf8')).toContain('NSCameraUsageDescription');
    expect(out()).toMatch(/calzan[\s\S]*En un iPhone, localhost es el propio iPhone/);
    expect(r.calls.some((c) => c.cmd === 'sh')).toBe(false);
  });
  it('si Gradle falla no publica nada', async () => {
    const { env } = project();
    const r = new FakeRunner(['java'], (c, a, o) => (c === 'sh' ? { code: 1, stderr: 'FAILURE: Build failed' } : gradle(c, a, o)));
    expect(await mobile(['build', 'android', '--engine', 'standard'], r, { env })).toBe(1);
    expect(out()).toContain('Build failed');
    expect(readManifest(dir)).toBeNull();
  });
  it('sin clave de firma no hay release', async () => {
    expect(await mobile(['build', '--release'], new FakeRunner([]))).toBe(1);
    expect(out()).toContain('android.signing');
  });
});

describe('iOS (simulado)', () => {
  const xtool = (o: { login?: boolean; version?: string; ipa?: Buffer } = {}): FakeRunner => new FakeRunner(['xtool', 'swift'], (_c, a, opt) => {
    if (a[0] === '--version') return { stdout: o.version ?? '2.0.0-beta.5' };
    if (a[0] === 'auth') return { stdout: o.login ? 'Logged in.' : 'Logged out' };
    if (a[0] === 'devices') return { stdout: 'iPhone [usb]: 00008110-001A2B3C4D5E6F70' };
    if (a[0] === 'dev') { mkdirSync(join(opt.cwd!, 'xtool'), { recursive: true }); writeFileSync(join(opt.cwd!, 'xtool/MobileApp.ipa'), o.ipa ?? fakeIpa({ appId: APP, version: '1.0.0', signed: !!o.login })); return { stdout: 'Planning...\nWrote to xtool/MobileApp.ipa\n' }; }
    return {};
  });
  it('genera el paquete SwiftPM y dice que el IPA está sin firmar', async () => {
    config({ appName: 'A & "B"' });
    const r = xtool();
    expect(await mobile(['build', 'ios'], r), out()).toBe(0);
    expect(out()).toContain('SIN FIRMAR');
    expect(readManifest(dir)!.artifacts[0]).toMatchObject({ kind: 'ipa', engine: 'xtool-webview', signing: { state: 'unsigned' } });
    const pkg = join(dir, '.mobile/ios-webview');
    expect(readFileSync(join(pkg, 'Info.plist'), 'utf8')).toContain('A &amp; &quot;B&quot;');
    expect(readFileSync(join(pkg, 'xtool.yml'), 'utf8')).toContain(`bundleID: ${APP}`);
    expect(existsSync(join(pkg, 'www/index.html'))).toBe(true);
    expect(walk(pkg).some((t) => /__[A-Z_]+__/.test(t))).toBe(false);
  });
  it('no publica un IPA con otro identificador', async () => {
    expect(await mobile(['build', 'ios'], xtool({ ipa: fakeIpa({ appId: 'cl.otra.app', version: '1.0.0' }) }))).toBe(1);
    expect(out()).toContain('cl.otra.app');
  });
  it('un IPA sin firma solo se instala con xtool; uno firmado va por go-ios', async () => {
    writeFileSync(join(dir, 'a.ipa'), fakeIpa({ appId: APP, version: '1.0.0' }));
    writeFileSync(join(dir, 'b.ipa'), fakeIpa({ appId: APP, version: '1.0.0', signed: true }));
    const list = '{"deviceList":[{"Udid":"UDID-1","ProductType":"iPhone15,2","ConnectionType":"USB"}]}';
    const only = new FakeRunner(['ios'], (_c, a) => (a[0] === 'list' ? { stdout: list } : {}));
    expect(await mobile(['install', 'a.ipa', '--yes'], only)).toBe(1);
    expect(await mobile(['install', 'b.ipa', '--yes'], only)).toBe(0);
    expect(only.lines().at(-1)).toBe(`ios install --path=${join(dir, 'b.ipa')} --udid=UDID-1`);
    const x = xtool({ login: true });
    expect(await mobile(['install', 'a.ipa', '--yes'], x)).toBe(0);
    expect(x.lines().at(-1)).toContain('xtool install --udid 00008110');
  });
  it('Windows directo explica el camino', async () => {
    expect(await mobile(['build', 'ios'], new FakeRunner([]), { host: 'windows' })).toBe(1);
    expect(out()).toMatch(/WSL2[\s\S]*|macOS/);
  });
  it('--all publica lo que resulta, pero termina con error si falta una plataforma', async () => {
    expect(await mobile(['build', '--all'], new FakeRunner([]))).toBe(1);
    expect(readManifest(dir)!.artifacts.map((a) => a.file)).toEqual(['android/app-debug.apk']);
    expect(out()).toContain('falló otra plataforma');
  });
  it('Xcode sin equipo compila sin firma; con equipo archiva y exporta', async () => {
    for (const p of ['core', 'cli', 'ios']) put(`node_modules/@capacitor/${p}/package.json`, { version: '8.0.0' });
    cpSync(join(native, 'ios'), join(dir, 'ios'), { recursive: true });
    const r = new FakeRunner(['xcodebuild'], (c, a, o) => {
      const val = (k: string): string => a[a.indexOf(k) + 1]!;
      if (c === 'xcodebuild' && a.includes('build')) mkdirSync(join(val('-derivedDataPath'), 'Build/Products/Release-iphoneos/App.app'), { recursive: true });
      if (c === 'ditto' && a[0] === '-c') writeFileSync(a.at(-1)!, fakeIpa({ appId: APP, version: '1.0.0' }));
      if (a.includes('-exportArchive')) { mkdirSync(val('-exportPath'), { recursive: true }); writeFileSync(join(val('-exportPath'), 'App.ipa'), fakeIpa({ appId: APP, version: '1.0.0', signed: true })); }
      return o ? {} : {};
    });
    const signing = { state: 'unsigned' };
    config({ android: { signing: { keystore: 'x' } } });
    expect(await mobile(['build', 'ios', '--engine', 'xcode', '--release'], r, { host: 'macos' }), out()).toBe(0);
    expect(r.lines().find((l) => l.includes(' build '))).toContain('CODE_SIGNING_ALLOWED=NO');
    expect(readManifest(dir)!.artifacts[0]!.signing).toEqual(signing);
    config({ ios: { teamId: 'ABCDE12345' } });
    expect(await mobile(['build', 'ios', '--engine', 'xcode', '--release'], r, { host: 'macos' }), out()).toBe(0);
    expect(readManifest(dir)!.artifacts[0]!.signing).toMatchObject({ state: 'signed', identity: 'ABCDE12345' });
  });
});

describe('proyecto', () => {
  it('init detecta, crea la configuración y no la pisa', async () => {
    dir = tmp();
    put('package.json', { name: '@yo/mi-tienda', version: '3.1.0', scripts: { build: 'vite build' }, dependencies: { react: '1', vite: '1' } });
    put('.gitignore', 'node_modules');
    expect(await mobile(['init', '--yes'], new FakeRunner([]))).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'mobile.config.json'), 'utf8'))).toMatchObject({ appName: 'Mi tienda', appId: 'com.example.mitienda', version: '3.1.0', web: { framework: 'vite-react' } });
    expect(readFileSync(join(dir, '.env'), 'utf8')).toMatch(/^VITE_API_URL=http:\/\/localhost:3000$/m);
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toMatch(/^node_modules\n[\s\S]*\*\.p12/);
    expect(await mobile(['init', '--yes'], new FakeRunner([]))).toBe(1);
  });
  it('init --android-keystore crea la clave sin escribir la contraseña', async () => {
    expect(await mobile(['init', '--android-keystore', 'claves/up.p12'], new FakeRunner([]))).toBe(1);
    expect(await mobile(['init', '--android-keystore', 'claves/up.p12'], new FakeRunner([]), { env: { MOBILE_ANDROID_STORE_PASSWORD: 'clave-larga' } })).toBe(0);
    expect(readFileSync(join(dir, 'mobile.config.json'), 'utf8')).not.toContain('clave-larga');
    expect(await mobile(['build', '--release'], new FakeRunner([]), { env: { MOBILE_ANDROID_STORE_PASSWORD: 'clave-larga' } }), out()).toBe(0);
    expect(readManifest(dir)!.artifacts[0]!.signing.state).toBe('signed');
  });
  it('clean borra solo lo generado', async () => {
    await mobile(['build'], new FakeRunner([]));
    put('android/mio.txt', 'x');
    expect(await mobile(['clean'], new FakeRunner([]))).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(['android', 'mobile.config.json', 'www']);
  });
  it('doctor funciona sin herramientas y sin proyecto', async () => {
    expect(await mobile(['doctor'], new FakeRunner([]))).toBe(0);
    dir = tmp();
    expect(await mobile(['doctor'], new FakeRunner([]))).toBe(0);
  });
  it('watch recompila al guardar', async () => {
    const { watch } = await import('../../packages/cli/src/watch.ts');
    const logger = new ConsoleLogger({ quiet: true });
    const stop = new AbortController();
    const done = watch({ cwd: dir, env: { UNIVERSAL_MOBILE_HOME: home }, host: 'linux', logger, runner: new FakeRunner([]), ask: null }, undefined, { signal: stop.signal, debounceMs: 30 });
    const sha = (): string | undefined => readManifest(dir)?.artifacts[0]?.sha256;
    const wait = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBe(true); };
    await wait(() => !!sha());
    await new Promise((r) => setTimeout(r, 200));
    const first = sha();
    put('www/index.html', '<h1>cambio</h1>');
    await wait(() => sha() !== first);
    stop.abort();
    expect(await done).toBe(0);
  });
});

function walk(d: string): string[] {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(swift|yml|plist|json)$/.test(e.name) ? [readFileSync(join(d, e.name), 'utf8')] : []));
}
