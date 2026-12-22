import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, type FRAMEWORKS } from '@universal-mobile/core';

export type Framework = (typeof FRAMEWORKS)[number];
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface PwaInfo { manifestPath: string; name?: string; iconPath?: string }

export interface Detection {
  framework: Framework;
  buildCommand: string | null;
  webDir: string;
  packageManager: PackageManager;
  appName?: string;
  version?: string;
  pwa?: PwaInfo;
  /** Impiden empaquetar hasta que se corrijan. */
  blockers: string[];
  warnings: string[];
}

interface Pkg {
  name?: string;
  version?: string;
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const STATIC_DIRS = ['.', 'www', 'public', 'dist', 'build', 'out'];

export function detectPackageManager(dir: string, pkg: Pkg | null = readJson<Pkg>(join(dir, 'package.json'))): PackageManager {
  const declared = pkg?.packageManager?.split('@')[0];
  if (declared === 'npm' || declared === 'pnpm' || declared === 'yarn' || declared === 'bun') return declared;
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(dir, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(dir, 'bun.lock')) || existsSync(join(dir, 'bun.lockb'))) return 'bun';
  return 'npm';
}

function readConfigFile(dir: string, base: string): string | null {
  for (const ext of ['ts', 'mts', 'js', 'mjs', 'cjs', 'cts']) {
    const f = join(dir, `${base}.${ext}`);
    if (existsSync(f)) return stripComments(readFileSync(f, 'utf8'));
  }
  return null;
}

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function literal(source: string | null, key: string): string | undefined {
  return source?.match(new RegExp(`\\b${key}\\s*:\\s*(['"\`])([^'"\`$]+)\\1`))?.[2];
}

/** Devuelve null si no reconoce el proyecto: nunca supone un framework. */
export function detectFramework(dir: string): Detection | null {
  const pkg = readJson<Pkg>(join(dir, 'package.json'));
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const has = (n: string): boolean => n in deps;
  const pm = detectPackageManager(dir, pkg);
  const script = pkg?.scripts?.build ? `${pm} run build` : null;
  const warnings: string[] = [];
  const blockers: string[] = [];
  const base = {
    packageManager: pm,
    warnings,
    blockers,
    ...(pkg?.name ? { appName: pkg.name } : {}),
    ...(pkg?.version ? { version: pkg.version } : {}),
  };
  const finish = (d: { framework: Framework; buildCommand: string | null; webDir: string }): Detection => {
    const pwa = findPwa(dir, d.webDir);
    return { ...base, ...d, ...(pwa ? { pwa } : {}) };
  };

  if (has('next')) {
    const cfg = readConfigFile(dir, 'next.config');
    if (literal(cfg, 'output') !== 'export') {
      blockers.push('Next.js debe exportar archivos estáticos: agrega output: "export" en next.config. Las rutas API, el middleware y el render en servidor no funcionan dentro de la app.');
    }
    return finish({ framework: 'next', buildCommand: script ?? 'npx next build', webDir: literal(cfg, 'distDir') ?? 'out' });
  }

  if (has('@angular/core') || existsSync(join(dir, 'angular.json'))) {
    return finish({ framework: 'angular', buildCommand: script ?? 'npx ng build', webDir: angularWebDir(dir, warnings) });
  }

  if (has('@sveltejs/kit')) {
    if (!has('@sveltejs/adapter-static')) blockers.push('SvelteKit necesita @sveltejs/adapter-static para generar archivos estáticos.');
    return finish({ framework: 'vite-svelte', buildCommand: script ?? 'npx vite build', webDir: literal(readConfigFile(dir, 'svelte.config'), 'pages') ?? 'build' });
  }

  const viteCfg = readConfigFile(dir, 'vite.config');
  if (has('vite') || viteCfg !== null) {
    const framework: Framework = has('react') ? 'vite-react' : has('vue') ? 'vite-vue' : has('svelte') ? 'vite-svelte' : 'vite';
    const b = literal(viteCfg, 'base');
    if (b && b !== '/' && b !== './' && b !== '') {
      warnings.push(`vite.config usa base "${b}". Dentro de la app los archivos se sirven desde "/": usa base "/" o "./" en la compilación móvil.`);
    }
    return finish({ framework, buildCommand: script ?? 'npx vite build', webDir: literal(viteCfg, 'outDir') ?? 'dist' });
  }

  for (const d of STATIC_DIRS) {
    if (existsSync(join(dir, d, 'index.html'))) {
      if (script) warnings.push('Hay un script "build" que no reconozco. Si genera la web, ponlo en web.buildCommand y ajusta web.webDir.');
      return finish({ framework: 'static', buildCommand: null, webDir: d });
    }
  }
  return null;
}

function angularWebDir(dir: string, warnings: string[]): string {
  interface Ng { defaultProject?: string; projects?: Record<string, { projectType?: string; architect?: Record<string, NgT>; targets?: Record<string, NgT> }> }
  interface NgT { builder?: string; options?: { outputPath?: string | { base?: string; browser?: string }; ssr?: unknown } }
  const ng = readJson<Ng>(join(dir, 'angular.json'));
  const projects = Object.entries(ng?.projects ?? {}).filter(([, p]) => p.projectType !== 'library');
  const entry = projects.find(([n]) => n === ng?.defaultProject) ?? projects[0];
  if (!entry) return 'dist';
  if (projects.length > 1) warnings.push(`angular.json tiene varias aplicaciones; se usará "${entry[0]}".`);
  const t = (entry[1].architect ?? entry[1].targets)?.build;
  const out = t?.options?.outputPath;
  const modern = /:(application|browser-esbuild)$/.test(t?.builder ?? '') && !/browser-esbuild$/.test(t?.builder ?? '');
  if (out && typeof out === 'object') {
    const sub = out.browser ?? 'browser';
    return [out.base ?? `dist/${entry[0]}`, sub].filter(Boolean).join('/');
  }
  const baseDir = out ?? `dist/${entry[0]}`;
  return modern ? `${baseDir}/browser` : baseDir;
}

export function findPwa(dir: string, webDir: string): PwaInfo | undefined {
  for (const d of ['public', webDir, 'static', 'src', '.']) {
    for (const f of ['manifest.webmanifest', 'manifest.json', 'site.webmanifest']) {
      const p = join(dir, d, f);
      const m = readJson<{ name?: string; short_name?: string; start_url?: string; display?: string; icons?: { src?: string; sizes?: string; type?: string; purpose?: string }[] }>(p);
      if (!m || !(m.icons || m.start_url || m.display)) continue;
      const icons = (m.icons ?? [])
        .filter((i) => i.src && !/^https?:/.test(i.src) && /\.png($|\?)/i.test(i.src) && !(i.purpose ?? 'any').includes('monochrome'))
        .map((i) => ({ file: join(dir, d, i.src!.replace(/^\.?\//, '').split('?')[0]!), size: Number.parseInt(i.sizes ?? '0', 10) || 0 }))
        .filter((i) => existsSync(i.file))
        .sort((a, b) => b.size - a.size);
      const name = m.short_name ?? m.name;
      return { manifestPath: p, ...(name ? { name } : {}), ...(icons[0] ? { iconPath: icons[0].file } : {}) };
    }
  }
  return undefined;
}

export function hasDependenciesInstalled(dir: string): boolean {
  const pkg = readJson<Pkg>(join(dir, 'package.json'));
  if (!pkg || !(Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length)) return true;
  let d = dir;
  for (;;) {
    if (existsSync(join(d, 'node_modules')) && readdirSync(join(d, 'node_modules')).length > 0) return true;
    if (existsSync(join(d, '.pnp.cjs'))) return true;
    const up = join(d, '..');
    if (up === d) return false;
    d = up;
  }
}
