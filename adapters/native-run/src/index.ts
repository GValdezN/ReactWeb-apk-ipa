import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MobileError, type Adapter, type Availability, type Device, type DeviceProvider, type Platform, type ToolContext } from '@universal-mobile/core';

export const nativeRunAdapter: Adapter = {
  info: {
    id: 'native-run',
    name: 'native-run',
    upstream: { repo: 'https://github.com/ionic-team/native-run', version: '2.1.0', commit: 'ee9e382b4f44c1126a4462ecb65e418910a87a7a', license: 'MIT' },
    integration: 'external-binary',
    capabilities: ['list-devices', 'install', 'launch'],
    targets: ['android', 'ios'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [{ name: 'native-run', how: 'Viene con @capacitor/cli, o npm install -g native-run' }],
    limitations: [
      'Instala y abre en un solo paso: no puede instalar sin abrir.',
      'Para Android necesita el Android SDK completo, no solo adb.',
      'En iOS monta la imagen de desarrollador desde Xcode, así que abrir la app solo es realista en macOS.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = findNativeRun(ctx);
    if (!path) return { available: false, problems: ['no se encontró native-run'] };
    const r = await ctx.runner.run(path, ['--version'], { timeout: 15_000 });
    return { available: r.code === 0, path, version: r.stdout.trim(), problems: r.code === 0 ? [] : ['native-run no responde'] };
  },
};

export function findNativeRun(ctx: ToolContext): string | null {
  const local = join(ctx.projectDir, 'node_modules', '.bin', ctx.host === 'windows' ? 'native-run.cmd' : 'native-run');
  return existsSync(local) ? local : ctx.runner.which('native-run');
}

export function parseNativeRun(out: string, platform: Platform): Device[] {
  const d = JSON.parse(out) as { devices?: { id: string; model?: string; name?: string; sdkVersion?: string }[] };
  return (d.devices ?? []).map((x) => ({
    id: x.id, platform, name: x.name ?? x.model ?? x.id, ...(x.sdkVersion ? { osVersion: x.sdkVersion } : {}),
    connection: 'unknown' as const, state: 'ready' as const, provider: 'native-run',
  }));
}

export const nativeRunProvider: DeviceProvider = {
  id: 'native-run',
  platforms: ['android', 'ios'],
  isAvailable: async (ctx) => findNativeRun(ctx) !== null,
  async list(ctx) {
    const exe = findNativeRun(ctx);
    if (!exe) return [];
    const all = await Promise.all((['android', 'ios'] as const).map(async (p) => {
      const r = await ctx.runner.run(exe, [p, '--list', '--json', '--device'], { timeout: 30_000 });
      try { return r.code === 0 ? parseNativeRun(r.stdout, p) : []; } catch { return []; }
    }));
    return all.flat();
  },
  async install(ctx, { device, file }) {
    const exe = findNativeRun(ctx);
    if (!exe) throw new MobileError('NATIVE_RUN_MISSING', 'No se encontró native-run.');
    const r = await ctx.runner.run(exe, [device.platform, '--app', file, '--target', device.id]);
    if (r.code !== 0) throw new MobileError('INSTALL_FAILED', `native-run falló: ${(r.stderr || r.stdout).trim().split('\n').at(-1)}`);
  },
};
