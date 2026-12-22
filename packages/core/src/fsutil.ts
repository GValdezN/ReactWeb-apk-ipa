import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

export interface WalkedFile { path: string; rel: string }

/** Lista de archivos en orden estable y con separadores "/". */
export function walkFiles(root: string, ignore: (rel: string) => boolean = () => false): WalkedFile[] {
  const out: WalkedFile[] = [];
  const visit = (dir: string): void => {
    for (const d of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(dir, d.name);
      const rel = relative(root, p).split(sep).join('/');
      if (ignore(rel)) continue;
      if (d.isDirectory()) visit(p);
      else if (d.isFile()) out.push({ path: p, rel });
    }
  };
  visit(root);
  return out;
}

export function readJson<T = Record<string, unknown>>(file: string): T | null {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T; } catch { return null; }
}

/** Reemplaza una carpeta generada. Solo acepta rutas dentro de la carpeta de trabajo dada. */
export function replaceDir(src: string, dest: string, insideOf: string): void {
  assertInside(dest, insideOf);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true });
}

export function assertInside(target: string, parent: string): void {
  const t = resolve(target);
  const p = resolve(parent);
  if (t === p || !t.startsWith(p + sep)) throw new Error(`Ruta fuera de la carpeta permitida: ${t}`);
}
