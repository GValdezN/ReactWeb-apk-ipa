import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import type { ZipReader } from '@universal-mobile/core';

/** Saca la web de un APK ya compilado. */
export function extractWeb(apk: ZipReader): string {
  const dir = mkdtempSync(join(tmpdir(), 'um-web-'));
  for (const n of apk.names()) {
    const rel = n.match(/^assets\/www\/(.+)$/)?.[1];
    if (!rel) continue;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), apk.read(n));
  }
  return dir;
}

export interface PageOptions { path?: string; storage?: Record<string, string>; fetch?: (url: string) => Promise<{ json(): Promise<unknown> }>; before?: (w: JSDOM['window']) => void }

/**
 * Abre la web en jsdom con el mismo origen que usa la app (https://localhost). jsdom no ejecuta módulos ES, así que
 * cada módulo se junta en un solo script. Es una prueba SIMULADA: no es el WebView de Android.
 */
export async function openPage(dir: string, html: string, o: PageOptions = {}): Promise<JSDOM> {
  const { readFileSync } = await import('node:fs');
  const dom = new JSDOM(html, { url: `https://localhost${o.path ?? '/'}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(o.storage ?? {})) w.localStorage.setItem(k, v);
  Object.assign(w, { fetch: o.fetch ?? (async (u: string) => ({ json: async () => JSON.parse(readFileSync(join(dir, new URL(u, w.location.href).pathname), 'utf8')) })), matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }) });
  o.before?.(w);
  for (const s of [...w.document.querySelectorAll('script[src]')]) {
    const file = join(dir, new URL(s.getAttribute('src')!, w.location.href).pathname);
    const code = s.getAttribute('type') === 'module'
      ? (await build({ entryPoints: [file], bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent', define: { 'import.meta.url': '"https://localhost/"' } })).outputFiles[0]!.text
      : readFileSync(file, 'utf8');
    w.eval(code);
  }
  return dom;
}

export async function until<T>(fn: () => T | null | undefined | false, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('No ocurrió a tiempo');
    await new Promise((r) => setTimeout(r, 10));
  }
}
