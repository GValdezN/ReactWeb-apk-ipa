import { MobileError, runChecked, type Adapter, type Availability, type Device, type DeviceProvider, type ToolContext } from '@universal-mobile/core';
import { isAbsolute, resolve } from 'node:path';

export const xtoolAdapter: Adapter = {
  info: {
    id: 'xtool',
    name: 'xtool',
    upstream: { repo: 'https://github.com/xtool-org/xtool', version: '2.0.0-beta.5 (también 1.26.0)', commit: 'aa90c0bcd73e240b09cf7312c6acec33cd522ff5', license: 'MIT' },
    integration: 'external-binary',
    capabilities: ['build-ipa', 'sign-ios', 'list-devices', 'install', 'launch'],
    targets: ['ios'],
    hosts: ['wsl', 'linux', 'macos'],
    requirements: [
      { name: 'xtool', how: 'AppImage de las versiones publicadas en GitHub' },
      { name: 'Swift', how: 'Swift 6.4 desde swift.org' },
      { name: 'Xcode.xip', how: 'Descarga tuya desde developer.apple.com con tu Apple ID; aceptar su licencia te corresponde a ti' },
      { name: 'usbmuxd', how: 'Paquete usbmuxd de tu distribución' },
    ],
    limitations: [
      'No funciona en Windows directo: hay que usar WSL2 y pasarle el USB con usbipd-win.',
      'La versión 1.x compila paquetes SwiftPM; los proyectos .xcodeproj necesitan la 2.0, que sigue en beta.',
      'En Linux no compila storyboards ni xib, y omite los metadatos de App Intents. Los catálogos de imágenes funcionan desde la 2.0.0-beta.5.',
      'No usa CocoaPods.',
      'Con un Apple ID gratuito la firma vence a los 7 días y usa API privadas de Apple; el propio proyecto sugiere una cuenta aparte.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    if (ctx.host === 'windows') return { available: false, problems: ['xtool no funciona en Windows directo: usa WSL2'] };
    const path = ctx.runner.which('xtool');
    if (!path) return { available: false, problems: ['no se encontró xtool'] };
    const v = await ctx.runner.run(path, ['--version'], { timeout: 20_000 });
    const version = v.stdout.match(/\d+\.\d+\.\d+(?:-[\w.]+)?/)?.[0];
    const problems: string[] = [];
    if (ctx.host !== 'macos') {
      const two = version ? Number.parseInt(version, 10) >= 2 : false;
      const s = await ctx.runner.run(path, two ? ['xcode', 'status'] : ['sdk', 'status'], { timeout: 20_000 });
      if (s.code !== 0 || /not installed/i.test(s.stdout)) problems.push('xtool no tiene el SDK de iOS: ejecuta "xtool setup" con tu Xcode.xip');
      if (!ctx.runner.which('swift')) problems.push('falta Swift');
    }
    return { available: problems.length === 0, path, ...(version ? { version } : {}), problems };
  },
};

/** Compila en la carpeta dada y devuelve la ruta del IPA que xtool dice haber escrito. */
export async function xtoolBuild(ctx: ToolContext, dir: string, opts: { release: boolean; sign: boolean }): Promise<string> {
  const args = ['dev', 'build', '--ipa', '--configuration', opts.release ? 'release' : 'debug', ...(opts.sign ? ['--sign'] : [])];
  const r = await runChecked(ctx.runner, 'xtool', args, { cwd: dir, what: 'La compilación con xtool', hint: 'Prueba "xtool dev build" en la carpeta indicada para ver el detalle, o usa el motor "xcode" en macOS.' });
  const out = [...r.stdout.matchAll(/^Wrote to (.+\.ipa)\s*$/gm)].at(-1)?.[1];
  if (!out) throw new MobileError('XTOOL_OUTPUT', 'xtool terminó sin decir dónde dejó el IPA.');
  return isAbsolute(out) ? out : resolve(dir, out);
}

export async function xtoolLoggedIn(ctx: ToolContext): Promise<boolean> {
  const r = await ctx.runner.run('xtool', ['auth', 'status'], { timeout: 20_000 });
  return r.code === 0 && !/logged out|not logged in/i.test(r.stdout + r.stderr);
}

export function parseXtoolDevices(out: string): Device[] {
  return out.split(/\r?\n/).flatMap((l) => {
    const m = l.match(/^(.*) \[([^\]]+)\]: ([0-9A-Fa-f][0-9A-Fa-f-]{20,})$/);
    if (!m) return [];
    return [{
      id: m[3]!, platform: 'ios' as const, name: m[1]!,
      connection: /usb/i.test(m[2]!) ? 'usb' as const : 'network' as const, state: 'ready' as const, provider: 'xtool',
    }];
  });
}

async function xtool(ctx: ToolContext, args: string[], what: string): Promise<string> {
  return (await runChecked(ctx.runner, 'xtool', args, { what, timeout: 600_000 })).stdout;
}

/** xtool firma con la cuenta que el usuario ya conectó: sirve para IPA sin firmar. */
export const xtoolProvider: DeviceProvider = {
  id: 'xtool',
  platforms: ['ios'],
  isAvailable: async (ctx) => ctx.host !== 'windows' && ctx.runner.which('xtool') !== null,
  list: async (ctx) => parseXtoolDevices(await xtool(ctx, ['devices', '--no-wait'], 'Listar dispositivos')),
  async install(ctx, { device, file }) { await xtool(ctx, ['install', '--udid', device.id, file], 'La instalación con xtool'); },
  async launch(ctx, { device, appId }) { await xtool(ctx, ['launch', '--udid', device.id, appId], 'Abrir la app con xtool'); },
};
