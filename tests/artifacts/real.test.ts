/** Compila el ejemplo de React + Vite de verdad y revisa el APK con las herramientas de Android, si están instaladas. */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { signGradleOutput } from '@universal-mobile/android-engine';
import { ConsoleLogger, findExecutable, SystemRunner, writeZip, ZipReader } from '@universal-mobile/core';
import { createKeystore, loadKeystore } from '@universal-mobile/signing-manager';
import { main } from '../../packages/cli/src/cli.ts';
import { extractWeb, openPage, until } from '../helpers/webapp.ts';
import { buildCtx, tmp, toolCtx } from '../helpers/fake.ts';

const example = join(import.meta.dirname, '../../examples/react-vite');
const has = (t: string): boolean => findExecutable(t, process.env, process.platform) !== null;
const out = (c: string, a: string[]): string => execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe.runIf(existsSync(join(example, 'node_modules')))('APK real de React + Vite', () => {
  let dir: string;
  let apk: string;
  const run = (args: string[], cwd: string, env: Record<string, string> = {}): Promise<number> => {
    const logger = new ConsoleLogger({ quiet: true });
    return main(['node', 'mobile', ...args], () => ({ cwd, env: { ...process.env, ANDROID_HOME: undefined, UNIVERSAL_MOBILE_HOME: join(dir, 'home'), ...env }, host: 'linux', logger, runner: new SystemRunner(logger), ask: null }));
  };
  const copy = (): string => {
    const d = join(tmp(), 'app');
    mkdirSync(d);
    for (const f of ['index.html', 'package.json', 'vite.config.js', 'src', 'public', 'mobile.config.json', '.env']) cpSync(join(example, f), join(d, f), { recursive: true });
    symlinkSync(join(example, 'node_modules'), join(d, 'node_modules'));
    return d;
  };
  beforeAll(async () => {
    dir = copy();
    expect(await run(['build', 'android', '--engine', 'lightweight'], dir)).toBe(0);
    apk = join(dir, 'mobile-dist/android/app-debug.apk');
  });

  it('la compilación es reproducible: otra carpeta, mismos bytes', async () => {
    const other = copy();
    expect(await run(['build', 'android', '--engine', 'lightweight'], other)).toBe(0);
    expect(readFileSync(join(other, 'mobile-dist/android/app-debug.apk')).equals(readFileSync(apk))).toBe(true);
  });
  it.runIf(has('sha256sum'))('checksums.sha256 sirve para comprobar', () => {
    expect(spawnSync('sha256sum', ['-c', 'checksums.sha256'], { cwd: join(dir, 'mobile-dist') }).status).toBe(0);
  });
  it.runIf(has('apksigner'))('apksigner acepta la firma', () => {
    expect(out('apksigner', ['verify', '--verbose', '--min-sdk-version', '24', apk])).toContain('Verified using v2 scheme (APK Signature Scheme v2): true');
  });
  it.runIf(has('apksigner'))('apksigner rechaza el APK si se altera', () => {
    const b = readFileSync(apk);
    b[b.length >> 1]! ^= 1;
    const f = join(dir, 'alterado.apk');
    writeFileSync(f, b);
    expect(spawnSync('apksigner', ['verify', f]).status).not.toBe(0);
  });
  it.runIf(has('zipalign'))('zipalign confirma la alineación', () => { expect(spawnSync('zipalign', ['-c', '4', apk]).status).toBe(0); });
  it.runIf(has('aapt'))('aapt lee paquete, versión, nombre, icono y pantalla inicial', () => {
    const b = out('aapt', ['dump', 'badging', apk]);
    for (const s of ["name='cl.universalmobile.demo' versionCode='1' versionName='1.0.0'", "targetSdkVersion:'35'", "label='Demo React ⚛' icon='res/mipmap-xxxhdpi-v4/ic_launcher.png'", "launchable-activity: name='dev.universalmobile.runtime.MainActivity'"]) expect(b).toContain(s);
  });
  it('una actualización conserva la clave y sube la versión', async () => {
    const before = loadKeystore(join(dir, 'home/debug.p12'), 'android').sha256;
    const up = copy();
    const cfg = JSON.parse(readFileSync(join(up, 'mobile.config.json'), 'utf8'));
    writeFileSync(join(up, 'mobile.config.json'), JSON.stringify({ ...cfg, version: '1.1.0', buildNumber: 2 }));
    expect(await run(['build', 'android', '--engine', 'lightweight'], up)).toBe(0);
    const m = JSON.parse(readFileSync(join(up, 'mobile-dist/manifest.json'), 'utf8')).artifacts[0];
    expect(m).toMatchObject({ version: '1.1.0', buildNumber: 2, signing: { identity: before } });
  });

  describe('la web que quedó dentro del APK (jsdom, simulado)', () => {
    let web: string;
    let html: string;
    beforeAll(() => { const z = new ZipReader(readFileSync(apk)); web = extractWeb(z); html = z.read('assets/www/index.html').toString(); });
    it('carga sin red, con sus recursos', async () => {
      const d = (await openPage(web, html)).window.document;
      await until(() => d.querySelector('#local')?.textContent?.includes('empaquetado'));
      expect(existsSync(join(web, d.querySelector('img')!.getAttribute('src')!))).toBe(true);
    });
    it('navega entre pantallas y recarga en una ruta interna', async () => {
      const w = (await openPage(web, html)).window;
      (await until(() => w.document.querySelector<HTMLElement>('a[href="/datos"]'))).click();
      await until(() => w.document.querySelector('#contador'));
      expect(w.location.pathname).toBe('/datos');
      const again = (await openPage(web, html, { path: '/datos' })).window;
      await until(() => again.document.querySelector('#contador'));
    });
    it('guarda datos y los recupera', async () => {
      const w = (await openPage(web, html, { path: '/datos', storage: { contador: '4' } })).window;
      (await until(() => w.document.querySelector<HTMLElement>('#sumar'))).click();
      await until(() => w.localStorage.getItem('contador') === '5');
    });
    it('consulta una API y avisa si no hay conexión', async () => {
      const page = async (fetch: (u: string) => Promise<{ json(): Promise<unknown> }>): Promise<Document> => {
        const w = (await openPage(web, html, { path: '/api', fetch })).window;
        (await until(() => w.document.querySelector<HTMLElement>('#consultar'))).click();
        return w.document as unknown as Document;
      };
      const ok = await page(async () => ({ json: async () => ({ title: 'dato remoto' }) }));
      await until(() => ok.querySelector('#api')?.textContent === 'Respuesta: dato remoto');
      const ko = await page(async () => { throw new Error('sin red'); });
      await until(() => ko.querySelector('#api')?.textContent === 'Sin conexión');
    });
  });
});

describe('compatibilidad con las herramientas de Java', () => {
  it.runIf(has('keytool'))('keytool abre las claves de la CLI y la CLI abre las de keytool', () => {
    const d = tmp();
    createKeystore(join(d, 'a.p12'), { password: 'secreta1', commonName: 'Prueba', alias: 'upload' });
    expect(out('keytool', ['-list', '-keystore', join(d, 'a.p12'), '-storetype', 'PKCS12', '-storepass', 'secreta1'])).toMatch(/upload.*PrivateKeyEntry/);
    out('keytool', ['-genkeypair', '-keystore', join(d, 'b.p12'), '-storetype', 'PKCS12', '-storepass', 'secreta1', '-alias', 'java', '-keyalg', 'RSA', '-keysize', '2048', '-dname', 'CN=Java']);
    expect(loadKeystore(join(d, 'b.p12'), 'secreta1', 'java').subject).toBe('CN=Java');
  });
  it.runIf(has('jarsigner'))('jarsigner firma un paquete con forma de AAB sin exponer la contraseña', async () => {
    const d = tmp();
    const file = join(d, 'up.p12');
    createKeystore(file, { password: 'secreta1', commonName: 'Prueba', alias: 'upload' });
    writeFileSync(join(d, 'in.aab'), writeZip([{ name: 'BundleConfig.pb', data: Buffer.from('x') }]));
    const t = toolCtx(new SystemRunner(new ConsoleLogger({ quiet: true })), { dir: d, env: { PW: 'secreta1' } });
    const signed = await signGradleOutput(buildCtx(t, { mode: 'release' }), 'aab', join(d, 'in.aab'), { ...loadKeystore(file, 'secreta1'), debug: false, file, storePasswordEnv: 'PW' }, null);
    expect(out('jarsigner', ['-verify', signed])).toContain('jar verified');
    // Como cuando ya lo firmó Gradle: con la misma clave se deja igual y con otra se rechaza.
    const key = { ...loadKeystore(file, 'secreta1'), debug: false, file, storePasswordEnv: 'PW' };
    expect(await signGradleOutput(buildCtx(t, { mode: 'release' }), 'aab', signed, key, null)).toBe(signed);
    const other = join(d, 'otra.p12');
    createKeystore(other, { password: 'secreta1', commonName: 'Otra', alias: 'upload' });
    await expect(signGradleOutput(buildCtx(t, { mode: 'release' }), 'aab', signed, { ...loadKeystore(other, 'secreta1'), debug: false, file: other, storePasswordEnv: 'PW' }, null)).rejects.toThrow(/otra clave/);
  });
});
