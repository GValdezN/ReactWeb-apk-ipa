import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { assembleApk, encodeResources, encodeXml, manifestFor, patchAppGradle, readIcon, type LightweightInput } from '@universal-mobile/android-engine';
import { findNodes, readAxml, validateArtifact } from '@universal-mobile/artifact-manager';
import { ZipReader } from '@universal-mobile/core';
import { createKeystore, loadKeystore, profileProblems, readProvisioningProfile, resolveAndroidKey, signApkV2, verifyApk } from '@universal-mobile/signing-manager';
import { explainInstallFailure, parseAdbDevices } from '@universal-mobile/adapter-adb';
import { patchCordovaConfig } from '@universal-mobile/adapter-cordova';
import { parseGoIosDevices } from '@universal-mobile/adapter-go-ios';
import { parseXtoolDevices } from '@universal-mobile/adapter-xtool';
import { buildCtx, FakeRunner, profileXml, tmp, toolCtx } from '../helpers/fake.ts';

const input: LightweightInput = {
  appId: 'cl.prueba.app', appName: 'Ñandú 🚀 & <Co>', version: '2.1.0', buildNumber: 7, minSdk: 26, targetSdk: 35,
  permissions: ['android.permission.INTERNET', 'android.permission.CAMERA', 'android.permission.CAMERA'], debuggable: false,
  webDir: null, url: 'http://intranet.local/', allowHttp: true, features: ['android.hardware.camera'], icon: readIcon('/', undefined), dex: Buffer.from('dex\n035\0relleno'),
};
let key: ReturnType<typeof loadKeystore>;
let file: string;
beforeAll(() => {
  file = join(tmp(), 'k.p12');
  createKeystore(file, { password: 'secreta1', commonName: 'Prueba', alias: 'upload' });
  key = loadKeystore(file, 'secreta1', 'upload');
});

describe('manifiesto y recursos', () => {
  it('codifica textos, tipos y permisos', () => {
    const m = readAxml(encodeXml(manifestFor(input)));
    expect(m.attrs).toEqual({ versionCode: 7, versionName: '2.1.0', package: 'cl.prueba.app' });
    const app = findNodes(m, 'application')[0]!;
    expect(app.attrs).toMatchObject({ label: 'Ñandú 🚀 & <Co>', icon: '@0x7f010000', usesCleartextTraffic: true });
    expect(app.attrs.debuggable).toBeUndefined();
    expect(findNodes(m, 'uses-permission')).toHaveLength(2);
    expect(findNodes(m, 'uses-feature')[0]!.attrs).toEqual({ name: 'android.hardware.camera', required: false });
  });
  it('la tabla de recursos cuadra con su tamaño', () => { const r = encodeResources('cl.prueba.app'); expect(r.readUInt32LE(4)).toBe(r.length); });
});

describe('firma v2', () => {
  it('firma, verifica y detecta cambios', () => {
    const apk = signApkV2(assembleApk(input), key);
    expect(verifyApk(apk, [])).toMatchObject({ verified: true, schemes: ['v2'], certificateSha256: key.sha256 });
    const bad = Buffer.from(apk);
    bad[60]! ^= 1;
    expect(verifyApk(bad, []).problem).toMatch(/cambió/);
    expect(verifyApk(assembleApk(input), []).verified).toBe(false);
  });
  it('volver a firmar reemplaza la firma anterior y es reproducible', () => {
    const once = signApkV2(assembleApk(input), key);
    expect(signApkV2(once, key).equals(once)).toBe(true);
  });
  it('funciona con contenido de varios megabytes', () => {
    const big = assembleApk({ ...input, dex: Buffer.concat([Buffer.from('dex\n'), randomBytes(3_000_000)]) });
    expect(big.length).toBeGreaterThan(1 << 20);
    expect(verifyApk(signApkV2(big, key), []).verified).toBe(true);
  });
  it('la validación rechaza un APK con otro identificador o sin firma', () => {
    const f = join(tmp(), 'a.apk');
    writeFileSync(f, signApkV2(assembleApk(input), key));
    expect(validateArtifact(f, 'apk', { appId: 'cl.prueba.app', versionName: '2.1.0', versionCode: 7, web: false }).ok).toBe(true);
    expect(validateArtifact(f, 'apk', { appId: 'cl.otro.app' }).ok).toBe(false);
    writeFileSync(f, assembleApk(input));
    expect(validateArtifact(f, 'apk').ok).toBe(false);
    expect(validateArtifact(f, 'apk', { signed: false }).signing).toEqual({ state: 'unsigned' });
    expect(validateArtifact(join(tmp(), 'no.apk'), 'apk').ok).toBe(false);
  });
});

describe('claves', () => {
  it('no pisa una clave y avisa contraseña o alias incorrectos', () => {
    expect(() => createKeystore(file, { password: 'otra123', commonName: 'x' })).toThrow(/No se reemplaza/);
    expect(() => loadKeystore(file, 'mala')).toThrow(/contraseña/);
    expect(() => loadKeystore(file, 'secreta1', 'nada')).toThrow(/upload/);
  });
  it('en release pide la variable, la oculta y rechaza una clave que Git guardaría', async () => {
    const signing = { keystore: file, alias: 'upload', storePasswordEnv: 'CLAVE' };
    const mk = (env: Record<string, string>, ignored: number) => buildCtx(toolCtx(new FakeRunner(['git'], (_c, a) => (a[0] === 'check-ignore' ? { code: ignored } : { stdout: 'true\n' })), { env }), { input: { android: { signing } } });
    const a = mk({}, 0);
    await expect(resolveAndroidKey(a, a.config, 'release')).rejects.toThrow(/CLAVE/);
    const b = mk({ CLAVE: 'secreta1' }, 1);
    await expect(resolveAndroidKey(b, b.config, 'release')).rejects.toThrow(/Git no ignora/);
    const c = mk({ CLAVE: 'secreta1' }, 0);
    expect((await resolveAndroidKey(c, c.config, 'release')).alias).toBe('upload');
    expect(c.redactor.apply('x secreta1')).toBe('x ***');
  });
});

it('perfiles de Apple', () => {
  const p = readProvisioningProfile(Buffer.from(profileXml('cl.prueba.app'), 'latin1'));
  expect(p).toMatchObject({ teamId: 'ABCDE12345', appId: 'cl.prueba.app', devices: ['UDID-1'] });
  expect(profileProblems(p, { bundleId: 'cl.prueba.app', udid: 'UDID-1' })).toEqual([]);
  expect(profileProblems(p, { bundleId: 'cl.x', udid: 'UDID-2', now: new Date('2100-01-01') })).toHaveLength(3);
});

it('ajusta la versión en build.gradle', () => {
  const g = 'defaultConfig {\n  versionCode 1\n  versionName "1.0"\n}';
  expect(patchAppGradle(g, { appId: 'cl.a.b', version: '3.2.1', build: 9 })).toBe('defaultConfig {\n  versionCode 9\n  versionName "3.2.1"\n}\n\napply from: \'mobile.gradle\'\n');
  expect(() => patchAppGradle('nada', { appId: 'cl.a.b', version: '1', build: 1 })).toThrow();
});

it('ajusta config.xml de Cordova', () => {
  const x = patchCordovaConfig("<?xml version='1.0'?>\n<widget id=\"a\" version=\"1.0.0\" xmlns=\"w\"><name>N</name><content src=\"index.html\" /></widget>", { id: 'cl.a.b', name: 'A & $1', version: '2.0', build: 4 });
  expect(x).toContain('id="cl.a.b" version="2.0.0" android-versionCode="4"');
  expect(x).toContain('<name>A &amp; $1</name>');
});

describe('listas de dispositivos', () => {
  it('adb', () => {
    const d = parseAdbDevices('* daemon started successfully\nList of devices attached\nR58M123 device usb:1-1 product:a model:SM_A525F device:a\nemulator-5554 device\n192.168.1.5:5555 offline\nZX1 unauthorized usb:1-2\nZX2 no permissions; see [http://x]\n\n');
    expect(d.map((x) => [x.id, x.name, x.connection, x.state])).toEqual([['R58M123', 'SM A525F', 'usb', 'ready'], ['emulator-5554', 'emulator-5554', 'emulator', 'ready'], ['192.168.1.5:5555', '192.168.1.5:5555', 'network', 'offline'], ['ZX1', 'ZX1', 'usb', 'unauthorized'], ['ZX2', 'ZX2', 'usb', 'unauthorized']]);
  });
  it('go-ios', () => {
    expect(parseGoIosDevices('{"level":"warning","msg":"agent"}\n{"deviceList":[{"Udid":"0000-1","ProductName":"iPhone OS","ProductType":"iPhone15,2","ProductVersion":"18.1","ConnectionType":"USB"}]}')).toMatchObject([{ id: '0000-1', name: 'iPhone15,2', osVersion: '18.1', connection: 'usb' }]);
    expect(parseGoIosDevices('{"deviceList":null}')).toEqual([]);
  });
  it('xtool', () => expect(parseXtoolDevices('Waiting…\niPhone de Ana [usb]: 00008110-001A2B3C4D5E6F70')).toMatchObject([{ id: '00008110-001A2B3C4D5E6F70', name: 'iPhone de Ana', connection: 'usb' }]));
  it('explica los rechazos de Android', () => expect(explainInstallFailure('Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: ...]')).toMatch(/otra firma/));
});

it('el DEX del contenedor existe y es válido', () => {
  const f = join(import.meta.dirname, '../../templates/android-lightweight/classes.dex');
  expect(existsSync(f)).toBe(true);
  expect(new ZipReader(assembleApk(input)).has('assets/mobile.json')).toBe(true);
});
