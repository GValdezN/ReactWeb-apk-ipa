import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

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

/** Lee texto con saltos de línea LF. En Windows, Git puede dejar los archivos del proyecto con CRLF. */
export function readText(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

/** Escribe solo si cambia el contenido, y conserva CRLF si el archivo ya lo usaba. Devuelve si escribió. */
export function writeText(file: string, text: string): boolean {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const after = before?.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
  if (before === after) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, after);
  return true;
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
