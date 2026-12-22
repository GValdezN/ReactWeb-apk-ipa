import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MobileConfig } from './config.ts';

/** Dirección de la API que la web lee de su .env. De aquí sale si la app acepta HTTP, y solo hacia ese servidor. */
export interface ApiEndpoint {
  variable: string;
  /** Archivo .env de donde salió, o null si venía del entorno. */
  file: string | null;
  url: string;
  host: string;
  port: number;
  http: boolean;
  /** loopback: el propio aparato. lan: tu red local. public: internet. */
  scope: 'loopback' | 'lan' | 'public';
}

export const DEFAULT_API_URL = 'http://localhost:3000';

/** Cada framework solo entrega a la web las variables con su prefijo. */
export function apiVariable(web: { framework: MobileConfig['web']['framework']; apiEnv?: string | undefined }): string {
  if (web.apiEnv) return web.apiEnv;
  if (web.framework.startsWith('vite')) return 'VITE_API_URL';
  return web.framework === 'next' ? 'NEXT_PUBLIC_API_URL' : 'API_URL';
}

/** De menor a mayor prioridad, igual que lo hace cada framework al compilar para producción. */
export function envFiles(framework: string): string[] {
  return framework === 'next'
    ? ['.env', '.env.production', '.env.local', '.env.production.local']
    : ['.env', '.env.local', '.env.production', '.env.production.local'];
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const quoted = m[2]!.match(/^(["'`])(.*?)\1/);
    out[m[1]!] = quoted ? quoted[2]! : m[2]!.replace(/(^|\s)#.*$/, '').trim();
  }
  return out;
}

export function scopeOf(host: string): ApiEndpoint['scope'] {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h)) return 'loopback';
  if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/.test(h) || h.endsWith('.local') || /^(fe80|f[cd])[0-9a-f]*:/.test(h) || !/[.:]/.test(h)) return 'lan';
  return 'public';
}

/** null si la variable no está. `problem` explica un valor que no sirve. */
export function readApi(projectDir: string, config: MobileConfig, env: Record<string, string | undefined>): { api: ApiEndpoint | null; problem?: string } {
  const variable = apiVariable(config.web);
  let value: string | undefined = env[variable];
  let file: string | null = null;
  if (!value) {
    for (const f of envFiles(config.web.framework)) {
      const p = join(projectDir, f);
      const v = existsSync(p) ? parseEnv(readFileSync(p, 'utf8'))[variable] : undefined;
      if (v !== undefined) { value = v; file = f; }
    }
  }
  if (!value) return { api: null };
  const u = URL.canParse(value) ? new URL(value) : null;
  if (!u || !/^https?:$/.test(u.protocol)) {
    return { api: null, problem: `${variable} vale "${value}"${file ? ` en ${file}` : ''}. En la app tiene que ser una dirección completa, como ${DEFAULT_API_URL}.` };
  }
  const http = u.protocol === 'http:';
  return { api: { variable, file, url: value, host: u.hostname, port: Number(u.port || (http ? 80 : 443)), http, scope: scopeOf(u.hostname) } };
}

/** Servidores a los que la app puede hablar por HTTP: la API del .env y el sitio remoto, si lo hay. Con https queda vacío. */
export function httpHosts(config: MobileConfig, api: ApiEndpoint | null): string[] {
  const remote = config.web.framework === 'url' && config.web.url ? new URL(config.web.url) : null;
  return [...new Set([...(api?.http ? [api.host] : []), ...(remote?.protocol === 'http:' ? [remote.hostname] : [])])];
}
