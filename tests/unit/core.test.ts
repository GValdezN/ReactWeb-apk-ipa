import { describe, expect, it } from 'vitest';
import { assertInside, configJsonSchema, detectHost, EngineRegistry, isValidAppId, parseConfig, Redactor, writeZip, ZipReader, type Engine } from '@universal-mobile/core';
import { readPlistDict } from '@universal-mobile/artifact-manager';
import { listNativePlugins, pluginConflicts, type NativePlugin } from '@universal-mobile/plugin-manager';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseConfig, buildCtx, FakeRunner, tmp, toolCtx } from '../helpers/fake.ts';

describe('configuración', () => {
  it.each([['com.a.b', true], ['com.mi-app.x', false], ['app', false], ['com.1a.b', false], ['com.class.app', false], ['com.a.b_c', false]])('identificador %s', (id, ok) => expect(isValidAppId(id)).toBe(ok));
  it('aplica valores por defecto', () => expect(parseConfig(baseConfig)).toMatchObject({ version: '1.0.0', android: { engine: 'auto', targetSdk: 35 }, ios: { deploymentTarget: '17.0' } }));
  it('rechaza una contraseña puesta en el lugar del nombre de la variable y claves desconocidas', () => {
    expect(() => parseConfig({ ...baseConfig, android: { signing: { keystore: 'a.p12', storePasswordEnv: 'mi clave!' } } })).toThrow(/variable de entorno/);
    expect(() => parseConfig({ ...baseConfig, password: 'x' })).toThrow();
  });
  it('un sitio remoto necesita URL http', () => {
    expect(() => parseConfig({ ...baseConfig, web: { framework: 'url' } })).toThrow(/URL/);
    expect(() => parseConfig({ ...baseConfig, web: { framework: 'url', url: 'file:///etc/passwd' } })).toThrow();
  });
  it('genera un JSON Schema', () => expect(JSON.stringify(configJsonSchema())).toContain('"appId"'));
});

describe('ZIP', () => {
  const entries = [{ name: 'a.txt', data: Buffer.from('a'.repeat(500)) }, { name: 'ñandú/☃.bin', data: Buffer.from([1, 2, 3]), store: true }, { name: 'vacío', data: Buffer.alloc(0) }];
  it('ida y vuelta, alineado y reproducible', () => {
    const z = writeZip(entries);
    const r = new ZipReader(z);
    for (const e of entries) expect(r.read(e.name).equals(e.data)).toBe(true);
    for (const e of r.entries.values()) if (e.method === 0) expect(e.dataOffset % 4).toBe(0);
    expect(writeZip(entries).equals(z)).toBe(true);
  });
  it('detecta daños y duplicados', () => {
    const z = writeZip([{ name: 'x', data: Buffer.from('hola'), store: true }]);
    const r = new ZipReader(z);
    z[r.entries.get('x')!.dataOffset]! ^= 1;
    expect(() => r.read('x')).toThrow(/dañada/);
    expect(() => writeZip([entries[0]!, entries[0]!])).toThrow(/duplicada/);
  });
});

it('identifica el sistema', () => {
  expect(detectHost('win32')).toBe('windows');
  expect(detectHost('linux', 'Linux version 5.15 microsoft-standard-WSL2')).toBe('wsl');
  expect(detectHost('linux', 'Linux version 6')).toBe('linux');
});
it('oculta secretos', () => { const r = new Redactor(); r.add('clave$1'); expect(r.apply('a clave$1 b')).toBe('a *** b'); });
it('no permite borrar fuera de la carpeta de trabajo', () => {
  expect(() => assertInside('/a/b', '/a/b')).toThrow();
  expect(() => assertInside('/a/bc', '/a/b')).toThrow();
  expect(() => assertInside('/a/b/../c', '/a/b')).toThrow();
});

describe('registro de motores', () => {
  const engine = (id: string, ok: boolean, formats: Engine['formats'] = ['apk']): Engine => ({ id, platform: 'android', title: id, formats, supportsNativePlugins: false, evidence: 'simulated', suitable: async () => ({ ok, reasons: ok ? [] : ['no'] }), build: async () => [] });
  const ctx = buildCtx(toolCtx(new FakeRunner([])));
  it('auto elige el primero que sirve y explica por qué los demás no', async () => {
    const r = new EngineRegistry().register(engine('a', false), engine('b', true), engine('c', true));
    expect((await r.select('android', 'auto', ctx)).id).toBe('b');
    await expect(new EngineRegistry().register(engine('a', false)).select('android', 'auto', ctx)).rejects.toThrow(/a: no/);
  });
  it('respeta el motor pedido y el formato', async () => {
    const r = new EngineRegistry().register(engine('a', true), engine('b', true, ['aab']));
    expect((await r.select('android', 'auto', { ...ctx, formats: ['aab'] })).id).toBe('b');
    await expect(r.select('android', 'a', { ...ctx, formats: ['aab'] })).rejects.toThrow(/AAB/);
    await expect(r.select('android', 'zzz', ctx)).rejects.toThrow(/No existe/);
  });
});

it('lee plist binario', () => {
  // {"CFBundleIdentifier": "cl.a", "N": 7} armado a mano según el formato bplist00
  const objs = [Buffer.from([0xd2, 1, 2, 3, 4]), Buffer.concat([Buffer.from([0x5f, 0x10, 18]), Buffer.from('CFBundleIdentifier')]), Buffer.from('\x51N', 'latin1'), Buffer.from('\x54cl.a', 'latin1'), Buffer.from([0x10, 7])];
  let at = 8;
  const offs = objs.map((o) => { const x = at; at += o.length; return x; });
  const trailer = Buffer.alloc(32);
  trailer[6] = 1; trailer[7] = 1;
  trailer.writeBigUInt64BE(5n, 8); trailer.writeBigUInt64BE(0n, 16); trailer.writeBigUInt64BE(BigInt(at), 24);
  expect(readPlistDict(Buffer.concat([Buffer.from('bplist00'), ...objs, Buffer.from(offs), trailer]))).toEqual({ CFBundleIdentifier: 'cl.a', N: 7 });
});

describe('plugins nativos', () => {
  it('los encuentra y ve los conflictos', () => {
    const dir = tmp();
    const add = (n: string, p: object, extra: string[] = []): void => { const d = join(dir, 'node_modules', n); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'package.json'), JSON.stringify(p)); extra.forEach((e) => writeFileSync(join(d, e), '')); };
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@capacitor/camera': '1', '@capacitor/core': '1', viejo: '1', react: '1' } }));
    add('@capacitor/camera', { version: '9.0.0', capacitor: { ios: {}, android: {} } }, ['Package.swift']);
    add('@capacitor/core', { version: '9' });
    add('viejo', { version: '1.0.0', capacitor: { ios: {} } });
    add('react', { version: '19' });
    const found = listNativePlugins(dir);
    expect(found.map((p) => p.name)).toEqual(['@capacitor/camera', 'viejo']);
    const e = (id: string, platform: 'android' | 'ios', supportsNativePlugins: boolean) => ({ id, platform, supportsNativePlugins });
    expect(pluginConflicts(found, e('lightweight', 'android', false))[0]).toContain('@capacitor/camera');
    expect(pluginConflicts(found, e('standard', 'android', true))).toEqual([]);
    expect(pluginConflicts(found, e('xtool-capacitor', 'ios', true))[0]).toContain('viejo');
    expect(pluginConflicts([] as NativePlugin[], e('lightweight', 'android', false))).toEqual([]);
  });
});
