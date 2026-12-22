import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MobileError, type Adapter, type Availability, type Device, type DeviceProvider, type ToolContext } from '@universal-mobile/core';

export const adbAdapter: Adapter = {
  info: {
    id: 'adb',
    name: 'Android Debug Bridge',
    upstream: { repo: 'https://android.googlesource.com/platform/packages/modules/adb', version: '34.0.4', commit: 'paquete de Ubuntu 1:34.0.4-1build3', license: 'Apache-2.0' },
    integration: 'external-binary',
    capabilities: ['list-devices', 'pair', 'install', 'launch', 'logs'],
    targets: ['android'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [{ name: 'adb', how: 'Android SDK Platform-Tools, o el paquete "adb" de tu distribución' }],
    limitations: [
      'El teléfono debe tener activada la depuración USB y aceptar la huella de este computador.',
      'En WSL se usa adb.exe de Windows si existe, porque WSL no ve los puertos USB por sí solo.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = findAdb(ctx);
    if (!path) return { available: false, problems: ['no se encontró adb'] };
    const r = await ctx.runner.run(path, ['version'], { timeout: 15_000 });
    const version = r.stdout.match(/^Version (\S+)/m)?.[1];
    return { available: r.code === 0, path, ...(version ? { version } : {}), problems: r.code === 0 ? [] : ['adb no responde'] };
  },
};

export function findAdb(ctx: ToolContext): string | null {
  const exe = ctx.host === 'windows' ? 'adb.exe' : 'adb';
  if (ctx.host === 'wsl') {
    const w = ctx.runner.which('adb.exe');
    if (w) return w;
  }
  const onPath = ctx.runner.which('adb');
  if (onPath) return onPath;
  for (const sdk of [ctx.env.ANDROID_HOME, ctx.env.ANDROID_SDK_ROOT]) {
    if (sdk && existsSync(join(sdk, 'platform-tools', exe))) return join(sdk, 'platform-tools', exe);
  }
  return null;
}

function adb(ctx: ToolContext): string {
  const p = findAdb(ctx);
  if (!p) throw new MobileError('ADB_MISSING', 'No se encontró adb.', 'Instala Android SDK Platform-Tools y revisa "mobile doctor".');
  return p;
}

export function parseAdbDevices(out: string): Device[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const m = line.match(/^(\S+)\s+(device|unauthorized|offline|no permissions|recovery|sideload|authorizing)\b(.*)$/);
    if (!m) return [];
    const id = m[1]!;
    const model = m[3]!.match(/\bmodel:(\S+)/)?.[1]?.replace(/_/g, ' ');
    return [{
      id, platform: 'android' as const, name: model ?? id,
      connection: id.startsWith('emulator-') ? 'emulator' as const : /:\d+$|\._adb-tls/.test(id) ? 'network' as const : 'usb' as const,
      state: m[2] === 'device' ? 'ready' as const : m[2] === 'offline' ? 'offline' as const : 'unauthorized' as const,
      provider: 'adb',
    }];
  });
}

/** Traduce los fallos frecuentes de adb a algo accionable. */
export function explainInstallFailure(output: string): string | undefined {
  const table: [RegExp, string][] = [
    [/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/, 'Ya hay una versión instalada con otra firma. Desinstálala tú desde el teléfono (se borran sus datos) y vuelve a instalar.'],
    [/INSTALL_FAILED_VERSION_DOWNGRADE/, 'El teléfono tiene una versión más nueva. Sube buildNumber en mobile.config.json.'],
    [/INSTALL_FAILED_OLDER_SDK/, 'El Android del teléfono es más antiguo que android.minSdk.'],
    [/INSTALL_FAILED_INSUFFICIENT_STORAGE/, 'El teléfono no tiene espacio suficiente.'],
    [/INSTALL_FAILED_USER_RESTRICTED|INSTALL_CANCELED_BY_USER/, 'El teléfono rechazó la instalación. Acepta el aviso en pantalla o activa "Instalar vía USB" en las opciones de desarrollador.'],
    [/INSTALL_PARSE_FAILED_NO_CERTIFICATES/, 'El APK no está firmado.'],
    [/unauthorized/, 'Acepta en el teléfono el aviso "¿Permitir depuración por USB?".'],
  ];
  return table.find(([re]) => re.test(output))?.[1];
}

async function hostPath(ctx: ToolContext, exe: string, file: string): Promise<string> {
  if (ctx.host !== 'wsl' || !exe.endsWith('.exe')) return file;
  const r = await ctx.runner.run('wslpath', ['-w', file]);
  return r.code === 0 ? r.stdout.trim() : file;
}

export const adbProvider: DeviceProvider = {
  id: 'adb',
  platforms: ['android'],
  isAvailable: async (ctx) => findAdb(ctx) !== null,
  async list(ctx) {
    const r = await ctx.runner.run(adb(ctx), ['devices', '-l'], { timeout: 30_000 });
    if (r.code !== 0) throw new MobileError('ADB_FAILED', `adb no pudo listar dispositivos: ${r.stderr.trim()}`);
    return parseAdbDevices(r.stdout);
  },
  async install(ctx, { device, file }) {
    const exe = adb(ctx);
    // -r actualiza y conserva los datos. Nunca se desinstala nada por cuenta propia.
    const r = await ctx.runner.run(exe, ['-s', device.id, 'install', '-r', await hostPath(ctx, exe, file)]);
    const text = `${r.stdout}\n${r.stderr}`;
    if (r.code !== 0 || !/^Success/m.test(text)) {
      throw new MobileError('INSTALL_FAILED', `Android rechazó la instalación: ${text.match(/INSTALL_\w+/)?.[0] ?? text.trim().split('\n').at(-1)}`, explainInstallFailure(text));
    }
  },
  async launch(ctx, { device, appId }) {
    const r = await ctx.runner.run(adb(ctx), ['-s', device.id, 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']);
    if (r.code !== 0 || /No activities found|Error/.test(r.stdout + r.stderr)) throw new MobileError('LAUNCH_FAILED', `No se pudo abrir ${appId}. ¿Está instalada?`);
  },
  async logs(ctx, { device, appId, signal, onLine }) {
    const exe = adb(ctx);
    const args = ['-s', device.id, 'logcat', '-v', 'time'];
    if (appId) {
      const pid = (await ctx.runner.run(exe, ['-s', device.id, 'shell', 'pidof', '-s', appId])).stdout.trim();
      if (!/^\d+$/.test(pid)) throw new MobileError('APP_NOT_RUNNING', `${appId} no está abierta en ${device.name}.`, 'Ábrela o usa "mobile logs --all".');
      args.push(`--pid=${pid}`);
    }
    await stream(ctx, exe, args, signal, onLine);
  },
  async pair(_ctx, device) {
    throw new MobileError('PAIR_ON_DEVICE', `${device.name} espera autorización.`, 'Desbloquea el teléfono y acepta "¿Permitir depuración por USB?".');
  },
};

/** Hace que localhost:puerto en el teléfono llegue al mismo puerto del computador, por el cable. Dura mientras siga conectado. */
export async function adbReverse(ctx: ToolContext, deviceId: string, port: number): Promise<boolean> {
  const r = await ctx.runner.run(adb(ctx), ['-s', deviceId, 'reverse', `tcp:${port}`, `tcp:${port}`], { timeout: 15_000 });
  return r.code === 0;
}

async function stream(ctx: ToolContext, exe: string, args: string[], signal: AbortSignal | undefined, onLine: (l: string) => void): Promise<void> {
  let rest = '';
  const r = await ctx.runner.run(exe, args, {
    ...(signal ? { signal } : {}),
    onStdout: (c) => { const l = (rest + c).split(/\r?\n/); rest = l.pop() ?? ''; l.forEach(onLine); },
  });
  if (rest) onLine(rest);
  if (r.code !== 0 && r.code !== 130) throw new MobileError('LOGS_FAILED', `Se cortaron los logs: ${r.stderr.trim()}`);
}
