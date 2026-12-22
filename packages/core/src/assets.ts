import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Ubica las plantillas tanto en el repositorio como en el paquete instalado. */
export function assetPath(...parts: string[]): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    for (const base of ['assets', 'templates']) {
      const p = join(dir, base, ...parts);
      if (existsSync(p)) return p;
    }
    dir = dirname(dir);
  }
  throw new Error(`Falta un recurso de la CLI: ${parts.join('/')}`);
}
