import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadConfig, MobileError, readApi, type Device, type Platform } from '@universal-mobile/core';
import { adbReverse, findAdb } from '@universal-mobile/adapter-adb';
import { DIST_DIR, kindOf, validateArtifact, type ManifestEntry } from '@universal-mobile/artifact-manager';
import { DeviceManager } from '@universal-mobile/device-manager';
import { build, type BuildOptions } from './build.ts';
import { confirm, toolContext, type AppDeps } from './context.ts';

export interface RunOptions extends BuildOptions { device?: string; usb?: boolean; yes?: boolean }

export async function devices(deps: AppDeps, o: { json?: boolean }): Promise<number> {
  const { devices: list, problems } = await new DeviceManager(toolContext(deps)).list();
  if (o.json) { deps.logger.info(JSON.stringify({ devices: list, problems }, null, 2)); return 0; }
  const states = { ready: 'listo', unauthorized: 'falta autorizar', offline: 'sin conexión', unknown: '?' };
  const via = { usb: 'USB', network: 'red', emulator: 'emulador', unknown: '' };
  if (!list.length) deps.logger.info('No hay dispositivos conectados.');
  for (const d of list) deps.logger.info(`${d.platform.padEnd(8)} ${d.id}  ${d.name}${d.osVersion ? ` (${d.osVersion})` : ''}  ${[via[d.connection], states[d.state]].filter(Boolean).join(', ')}`);
  problems.forEach((p) => deps.logger.warn(p));
  return 0;
}

/** Instala un archivo ya validado, solo con permiso explícito. Devuelve si la app quedó abierta. */
async function installOn(deps: AppDeps, m: DeviceManager, d: Device, file: string, yes: boolean | undefined): Promise<{ appId: string; launched: boolean } | null> {
  const kind = kindOf(file);
  if (kind === 'aab') throw new MobileError('AAB_INSTALL', 'Un AAB no se instala en un teléfono: es para Google Play. Usa un APK.');
  const platform: Platform = kind === 'apk' ? 'android' : 'ios';
  if (d.platform !== platform) throw new MobileError('WRONG_PLATFORM', `${d.name} es ${d.platform} y el archivo es .${kind}.`);
  const v = validateArtifact(file, kind, { signed: kind === 'apk' });
  if (!v.ok) throw new MobileError('ARTIFACT_INVALID', `El archivo no pasa las validaciones:\n${v.checks.filter((c) => !c.ok).map((c) => `  - ${c.name}${c.detail ? `: ${c.detail}` : ''}`).join('\n')}`);
  if (!(await confirm(deps, `¿Instalar ${v.appId} ${v.versionName ?? ''} en ${d.name} (${d.id})?`, yes))) {
    deps.logger.info('No instalé nada.');
    return null;
  }
  const r = await m.install(d, file, { signed: v.signing?.state !== 'unsigned' });
  deps.logger.info(`✓ Instalada en ${d.name} con ${r.provider}`);
  return { appId: v.appId!, launched: r.launched };
}

export async function install(deps: AppDeps, file: string, o: { device?: string; yes?: boolean }): Promise<number> {
  const path = resolve(deps.cwd, file);
  const kind = kindOf(path);
  if (!existsSync(path)) throw new MobileError('FILE_MISSING', `No existe ${file}.`);
  const m = new DeviceManager(toolContext(deps));
  const d = await m.select({ platform: kind === 'ipa' ? 'ios' : 'android', ...(o.device ? { id: o.device } : {}) });
  return (await installOn(deps, m, d, path, o.yes)) ? 0 : 1;
}

export async function run(deps: AppDeps, target: Platform | undefined, o: RunOptions): Promise<number> {
  if (o.aab) throw new MobileError('AAB_INSTALL', 'Un AAB no se instala en un teléfono. Usa "mobile run" sin --aab.');
  const m = new DeviceManager(toolContext(deps));
  // Primero el teléfono: no tiene sentido compilar para algo que no está conectado.
  const d = await m.select({ ...(o.device ? { id: o.device } : {}), ...(target ? { platform: target } : {}), ...(o.usb ? { usbOnly: true } : {}) });
  deps.logger.info(`Dispositivo: ${d.name} (${d.id})`);
  const entries = await build(deps, d.platform, { ...o, all: false });
  return (await deploy(deps, m, d, entries, o.yes)) ? 0 : 1;
}

export async function deploy(deps: AppDeps, m: DeviceManager, d: Device, entries: ManifestEntry[], yes: boolean | undefined): Promise<boolean> {
  const e = entries.find((x) => x.platform === d.platform && x.kind !== 'aab');
  if (!e) throw new MobileError('NOTHING_TO_INSTALL', 'La compilación no dejó un archivo instalable.');
  const r = await installOn(deps, m, d, join(deps.cwd, DIST_DIR, e.file), yes);
  if (!r) return false;
  const { api } = readApi(deps.cwd, loadConfig(deps.cwd), deps.env);
  if (d.platform === 'android' && api?.scope === 'loopback' && findAdb(toolContext(deps))) {
    if (await adbReverse(toolContext(deps), d.id, api.port)) deps.logger.info(`✓ ${api.host}:${api.port} en el teléfono llega a tu computador mientras siga conectado`);
    else deps.logger.warn(`No pude conectar el puerto ${api.port} del teléfono con tu computador. Prueba a mano: adb reverse tcp:${api.port} tcp:${api.port}`);
  }
  if (!r.launched) await m.launch(d, r.appId);
  deps.logger.info(`✓ ${r.appId} abierta en ${d.name}`);
  return true;
}

export async function logs(deps: AppDeps, o: { device?: string; all?: boolean }): Promise<number> {
  const m = new DeviceManager(toolContext(deps));
  const d = await m.select(o.device ? { id: o.device } : {});
  const abort = new AbortController();
  const stop = (): void => abort.abort();
  process.once('SIGINT', stop);
  try {
    await m.logs(d, { ...(o.all ? {} : { appId: loadConfig(deps.cwd).appId }), signal: abort.signal, onLine: (l) => deps.logger.info(l) });
  } finally { process.off('SIGINT', stop); }
  return 0;
}
