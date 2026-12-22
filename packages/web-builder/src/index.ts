import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { assertInside, MobileError, runChecked, walkFiles, type MobileConfig, type ToolContext } from '@universal-mobile/core';
import { detectFramework, detectPackageManager, hasDependenciesInstalled } from '@universal-mobile/framework-detector';

/** Carpetas y archivos que nunca deben viajar dentro de la app. */
const NEVER_SHIP = /(^|\/)(node_modules|\.git|\.env[^/]*|[^/]+\.(p12|pfx|jks|keystore|p8|mobileprovision))(\/|$)/;
/** Solo en la raíz del proyecto (HTML suelto): lo que genera esta misma CLI. */
const GENERATED_AT_ROOT = /^(\.mobile|mobile-dist|android|ios|signing|mobile\.config(\.schema)?\.json)(\/|$)/;

export interface WebBuild { dir: string; files: number; bytes: number; warnings: string[] }

export async function buildWeb(ctx: ToolContext, config: MobileConfig, opts: { skipBuild?: boolean; workDir: string }): Promise<WebBuild | null> {
  if (config.web.framework === 'url') return null;
  const det = detectFramework(ctx.projectDir);
  if (det?.framework === config.web.framework && det.blockers.length) {
    throw new MobileError('WEB_BLOCKED', det.blockers.join('\n'));
  }
  if (config.web.buildCommand && !opts.skipBuild) {
    if (!hasDependenciesInstalled(ctx.projectDir)) {
      throw new MobileError('DEPS_MISSING', 'Las dependencias del proyecto web no están instaladas.', `Ejecuta "${detectPackageManager(ctx.projectDir)} install" en esta carpeta.`);
    }
    ctx.logger.step(`Compilando la web: ${config.web.buildCommand}`);
    const [sh, args] = ctx.host === 'windows' ? ['cmd.exe', ['/d', '/s', '/c', config.web.buildCommand]] as const : ['sh', ['-c', config.web.buildCommand]] as const;
    await runChecked(ctx.runner, sh, [...args], { cwd: ctx.projectDir, env: { NODE_ENV: 'production' }, what: 'La compilación web' });
  }
  const source = isAbsolute(config.web.webDir) ? config.web.webDir : resolve(ctx.projectDir, config.web.webDir);
  if (!existsSync(join(source, 'index.html'))) {
    throw new MobileError('WEB_OUTPUT_MISSING', `No existe index.html en "${config.web.webDir}".`, 'Revisa web.webDir en mobile.config.json o la configuración de salida de tu framework.');
  }
  return stage(source, join(opts.workDir, 'www'), opts.workDir, source === resolve(ctx.projectDir));
}

/** Copia limpia de la web: es lo único que ven los motores. */
export function stage(source: string, dest: string, workDir: string, isProjectRoot = false): WebBuild {
  assertInside(dest, workDir);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  let bytes = 0;
  const files = walkFiles(source, (rel) => NEVER_SHIP.test(rel) || (isProjectRoot && GENERATED_AT_ROOT.test(rel)));
  for (const f of files) {
    const to = join(dest, f.rel);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(f.path, to);
    bytes += readFileSync(to).length;
  }
  return { dir: dest, files: files.length, bytes, warnings: checkIndex(dest) };
}

/** Busca en index.html referencias locales que no existen. */
export function checkIndex(dir: string): string[] {
  const html = readFileSync(join(dir, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const out: string[] = [];
  for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const ref = m[1]!.split(/[?#]/)[0]!;
    if (!ref || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) continue;
    const local = join(dir, decodeURIComponent(ref.replace(/^\.?\//, '')));
    if (!existsSync(local)) out.push(`index.html pide "${ref}", que no está en la carpeta compilada.`);
  }
  return out;
}
