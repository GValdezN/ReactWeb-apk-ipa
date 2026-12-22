import { watch as fsWatch } from 'node:fs';
import { normalize, sep } from 'node:path';
import { isMobileError, loadConfig, type Platform } from '@universal-mobile/core';
import { DeviceManager } from '@universal-mobile/device-manager';
import { build, type BuildOptions } from './build.ts';
import { confirm, toolContext, type AppDeps } from './context.ts';
import { deploy } from './device.ts';

export function shouldIgnore(rel: string, webDir: string): boolean {
  const p = normalize(rel).split(sep);
  if (p.some((x) => ['node_modules', '.git', '.mobile', 'mobile-dist', '.next', '.angular', '.svelte-kit', '.vite'].includes(x))) return true;
  if (p[0] === 'android' || p[0] === 'ios') return true;
  const out = normalize(webDir);
  return out !== '.' && (normalize(rel) === out || normalize(rel).startsWith(out + sep));
}

/** Recompila al guardar. Con --device o --usb también reinstala, con un único permiso al comenzar. */
export async function watch(deps: AppDeps, target: Platform | undefined, o: BuildOptions & { device?: string; usb?: boolean; yes?: boolean; signal?: AbortSignal; debounceMs?: number }): Promise<number> {
  const config = loadConfig(deps.cwd);
  const m = new DeviceManager(toolContext(deps));
  const d = o.device || o.usb ? await m.select({ ...(o.device ? { id: o.device } : {}), ...(target ? { platform: target } : {}), ...(o.usb ? { usbOnly: true } : {}) }) : null;
  if (d && !(await confirm(deps, `¿Reinstalar ${config.appId} en ${d.name} cada vez que cambie el código?`, o.yes))) return 1;
  // Si el framework no compila nada (HTML suelto), la carpeta web es el código fuente y hay que vigilarla.
  const output = config.web.buildCommand ? config.web.webDir : '.';
  let running = false;
  let pending = false;
  const cycle = async (): Promise<void> => {
    if (running) { pending = true; return; }
    running = true;
    do {
      pending = false;
      try {
        const entries = await build(deps, d?.platform ?? target, o);
        if (d) await deploy(deps, m, d, entries, true);
      } catch (e) {
        if (!isMobileError(e)) throw e;
        deps.logger.error(e.message);
        if (e.hint) deps.logger.info(e.hint);
      }
    } while (pending);
    running = false;
    deps.logger.info('Esperando cambios. Ctrl+C para salir.');
  };
  await cycle();
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined;
    const w = fsWatch(deps.cwd, { recursive: true }, (_e, file) => {
      if (!file || shouldIgnore(file, output)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { deps.logger.step(`Cambió ${file}`); cycle().catch(fail); }, o.debounceMs ?? 300);
    });
    const end = (): void => { clearTimeout(timer); w.close(); process.off('SIGINT', end); resolve(0); };
    const fail = (e: unknown): void => { clearTimeout(timer); w.close(); process.off('SIGINT', end); reject(e); };
    w.on('error', fail);
    process.once('SIGINT', end);
    o.signal?.addEventListener('abort', end, { once: true });
  });
}
