import { adbProvider } from '@universal-mobile/adapter-adb';
import { goIosProvider } from '@universal-mobile/adapter-go-ios';
import { nativeRunProvider } from '@universal-mobile/adapter-native-run';
import { xtoolProvider } from '@universal-mobile/adapter-xtool';
import { MobileError, type Device, type DeviceProvider, type Platform, type ToolContext } from '@universal-mobile/core';

/** Orden de preferencia: la herramienta específica primero, native-run al final. */
export const defaultProviders: DeviceProvider[] = [adbProvider, goIosProvider, xtoolProvider, nativeRunProvider];

export interface Listing { devices: Device[]; problems: string[] }

export class DeviceManager {
  readonly #ctx: ToolContext;
  readonly #providers: DeviceProvider[];
  constructor(ctx: ToolContext, providers: DeviceProvider[] = defaultProviders) {
    this.#ctx = ctx;
    this.#providers = providers;
  }

  async #available(platform?: Platform): Promise<DeviceProvider[]> {
    const out: DeviceProvider[] = [];
    for (const p of this.#providers) {
      if ((!platform || p.platforms.includes(platform)) && await p.isAvailable(this.#ctx)) out.push(p);
    }
    return out;
  }

  async list(platform?: Platform): Promise<Listing> {
    const providers = await this.#available(platform);
    const problems: string[] = [];
    const seen = new Map<string, Device>();
    for (const p of providers) {
      try {
        for (const d of await p.list(this.#ctx)) {
          if (platform && d.platform !== platform) continue;
          const key = d.id.toLowerCase();
          const known = seen.get(key);
          if (!known) seen.set(key, d);
          else if (!known.osVersion && d.osVersion) seen.set(key, { ...known, osVersion: d.osVersion });
        }
      } catch (e) { problems.push(`${p.id}: ${(e as Error).message}`); }
    }
    for (const plat of platform ? [platform] : (['android', 'ios'] as const)) {
      if (!providers.some((p) => p.platforms.includes(plat))) problems.push(plat === 'android' ? 'No hay ninguna herramienta para Android (instala adb).' : 'No hay ninguna herramienta para iPhone (instala go-ios).');
    }
    return { devices: [...seen.values()], problems };
  }

  /** Elige un dispositivo listo. Con varios conectados exige --device: nunca adivina. */
  async select(opts: { id?: string; platform?: Platform; usbOnly?: boolean } = {}): Promise<Device> {
    const { devices, problems } = await this.list(opts.platform);
    const show = (l: Device[]): string => l.map((d) => `  - ${d.id}  ${d.name} (${d.platform})`).join('\n');
    if (opts.id) {
      const d = devices.find((x) => x.id.toLowerCase() === opts.id!.toLowerCase());
      if (!d) throw new MobileError('DEVICE_NOT_FOUND', `No está conectado el dispositivo "${opts.id}".`, devices.length ? `Conectados:\n${show(devices)}` : problems.join('\n') || undefined);
      return this.#ready(d);
    }
    const pool = opts.usbOnly ? devices.filter((d) => d.connection === 'usb' || d.connection === 'unknown') : devices;
    if (pool.length === 0) throw new MobileError('NO_DEVICE', opts.usbOnly ? 'No hay ningún teléfono conectado por USB.' : 'No hay ningún dispositivo conectado.', problems.join('\n') || 'Conéctalo, desbloquéalo y acepta el aviso de confianza o de depuración USB.');
    if (pool.length > 1) throw new MobileError('MANY_DEVICES', `Hay ${pool.length} dispositivos conectados. Elige uno con --device <id>:\n${show(pool)}`);
    return this.#ready(pool[0]!);
  }

  async #ready(d: Device): Promise<Device> {
    if (d.state === 'ready') return d;
    if (d.state === 'unauthorized') await this.pair(d);
    throw new MobileError('DEVICE_NOT_READY', `${d.name} no está listo (${d.state}).`, 'Desconéctalo y vuelve a conectarlo.');
  }

  async #first(d: Device, op: 'install' | 'launch' | 'logs' | 'pair', filter: (p: DeviceProvider) => boolean = () => true): Promise<DeviceProvider> {
    const list = (await this.#available(d.platform)).filter((p) => p[op] && filter(p));
    const chosen = list.find((p) => p.id === d.provider) ?? list[0];
    if (!chosen) throw new MobileError('NO_PROVIDER', `Ninguna herramienta instalada puede hacer esto en ${d.name}.`, 'Revisa "mobile doctor".');
    return chosen;
  }

  /** Devuelve qué herramienta instaló y si además dejó la app abierta. */
  async install(d: Device, file: string, opts: { signed: boolean }): Promise<{ provider: string; launched: boolean }> {
    // Un IPA sin firma solo lo puede instalar xtool, que lo firma con la cuenta del usuario.
    const p = await this.#first(d, 'install', (x) => d.platform !== 'ios' || opts.signed || x.id === 'xtool');
    await p.install!(this.#ctx, { device: d, file });
    return { provider: p.id, launched: p.id === 'native-run' };
  }
  async launch(d: Device, appId: string): Promise<void> { await (await this.#first(d, 'launch')).launch!(this.#ctx, { device: d, appId }); }
  async pair(d: Device): Promise<void> { await (await this.#first(d, 'pair')).pair!(this.#ctx, d); }
  async logs(d: Device, opts: { appId?: string; signal?: AbortSignal; onLine: (l: string) => void }): Promise<void> {
    await (await this.#first(d, 'logs')).logs!(this.#ctx, { device: d, ...opts });
  }
}
