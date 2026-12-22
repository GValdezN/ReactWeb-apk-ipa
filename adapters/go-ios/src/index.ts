import { MobileError, type Adapter, type Availability, type Device, type DeviceProvider, type ToolContext } from '@universal-mobile/core';

export const goIosAdapter: Adapter = {
  info: {
    id: 'go-ios',
    name: 'go-ios',
    upstream: { repo: 'https://github.com/danielpaulus/go-ios', version: '1.3.2', commit: 'abba4dfcc5a0d8235ada81a720b586ede981cc70', license: 'MIT' },
    integration: 'external-binary',
    capabilities: ['list-devices', 'pair', 'install', 'launch', 'logs'],
    targets: ['ios'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [
      { name: 'ios', how: 'npm install -g go-ios' },
      { name: 'usbmuxd', how: 'Linux: paquete usbmuxd. Windows: la app Dispositivos Apple o iTunes' },
    ],
    limitations: [
      'Solo instala IPA ya firmados con un perfil que incluya el dispositivo.',
      'Para abrir la app en iOS 17 o superior hace falta tener corriendo "ios tunnel start" (con administrador, o con --userspace) y el modo desarrollador activado.',
      'En Windows el túnel de red necesita wintun.dll; con --userspace no hace falta.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = ctx.runner.which('ios');
    if (!path) return { available: false, problems: ['no se encontró el comando "ios" de go-ios'] };
    const r = await ctx.runner.run(path, ['version'], { timeout: 15_000 });
    const version = r.stdout.match(/"version"\s*:\s*"([^"]+)"/)?.[1];
    return { available: r.code === 0, path, ...(version ? { version } : {}), problems: r.code === 0 ? [] : ['el comando "ios" no parece ser go-ios'] };
  },
};

interface GoIosDevice { Udid?: string; ProductName?: string; ProductType?: string; ProductVersion?: string; ConnectionType?: string }

export function parseGoIosDevices(out: string): Device[] {
  // go-ios escribe JSON por línea; los avisos también son JSON.
  for (const line of out.split(/\r?\n/)) {
    if (!line.includes('"deviceList"')) continue;
    const list = (JSON.parse(line) as { deviceList?: GoIosDevice[] | null }).deviceList ?? [];
    return list.filter((d) => d.Udid).map((d) => ({
      id: d.Udid!, platform: 'ios' as const, name: d.ProductType ?? d.ProductName ?? 'iPhone',
      ...(d.ProductVersion ? { osVersion: d.ProductVersion } : {}),
      connection: /usb/i.test(d.ConnectionType ?? '') ? 'usb' as const : /network|wifi/i.test(d.ConnectionType ?? '') ? 'network' as const : 'unknown' as const,
      state: 'ready' as const, provider: 'go-ios',
    }));
  }
  return [];
}

export function explainGoIos(text: string): string | undefined {
  if (/tunnel/i.test(text)) return 'En iOS 17 o superior abre otra terminal y deja corriendo "ios tunnel start --userspace".';
  if (/ApplicationVerificationFailed|0xe8008015|provision/i.test(text)) return 'La firma no sirve para este iPhone: el perfil debe incluir su UDID y el identificador de la app.';
  if (/pair|PairingDialogResponsePending|locked/i.test(text)) return 'Desbloquea el iPhone y acepta "Confiar en este computador".';
  if (/developer mode|devmode/i.test(text)) return 'Activa Ajustes > Privacidad y seguridad > Modo de desarrollador en el iPhone.';
  return undefined;
}

async function ios(ctx: ToolContext, args: string[], what: string): Promise<string> {
  const exe = ctx.runner.which('ios');
  if (!exe) throw new MobileError('GO_IOS_MISSING', 'No se encontró go-ios.', 'Instálalo con "npm install -g go-ios".');
  const r = await ctx.runner.run(exe, args);
  const text = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0) throw new MobileError('GO_IOS_FAILED', `${what} falló: ${text.trim().split('\n').at(-1)}`, explainGoIos(text));
  return r.stdout;
}

export const goIosProvider: DeviceProvider = {
  id: 'go-ios',
  platforms: ['ios'],
  isAvailable: async (ctx) => (await goIosAdapter.check(ctx)).available,
  list: async (ctx) => parseGoIosDevices(await ios(ctx, ['list', '--details'], 'Listar dispositivos')),
  async install(ctx, { device, file }) { await ios(ctx, ['install', `--path=${file}`, `--udid=${device.id}`], 'La instalación'); },
  async launch(ctx, { device, appId }) { await ios(ctx, ['launch', appId, `--udid=${device.id}`], 'Abrir la app'); },
  async pair(ctx, device) { await ios(ctx, ['pair', `--udid=${device.id}`], 'El emparejamiento'); },
  async logs(ctx, { device, signal, onLine }) {
    const exe = ctx.runner.which('ios');
    if (!exe) throw new MobileError('GO_IOS_MISSING', 'No se encontró go-ios.');
    let rest = '';
    const r = await ctx.runner.run(exe, ['syslog', `--udid=${device.id}`], {
      ...(signal ? { signal } : {}),
      onStdout: (c) => {
        const l = (rest + c).split(/\r?\n/);
        rest = l.pop() ?? '';
        for (const s of l) {
          try { onLine(String((JSON.parse(s) as { msg?: string }).msg ?? s).trimEnd()); } catch { onLine(s); }
        }
      },
    });
    if (r.code !== 0 && r.code !== 130) throw new MobileError('LOGS_FAILED', 'Se cortaron los logs del iPhone.', explainGoIos(r.stderr));
  },
};
