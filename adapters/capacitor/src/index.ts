import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MobileError, readJson, runChecked, type Adapter, type Availability, type MobileConfig, type Platform, type ToolContext } from '@universal-mobile/core';

export const capacitorAdapter: Adapter = {
  info: {
    id: 'capacitor',
    name: 'Capacitor',
    upstream: { repo: 'https://github.com/ionic-team/capacitor', version: '9.2.0', commit: '4d6f62e645e1a96edc424ec3275f94f13533dddb', license: 'MIT' },
    integration: 'project-dependency',
    capabilities: ['build-apk', 'build-aab', 'build-ipa', 'native-plugins'],
    targets: ['android', 'ios'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [
      { name: '@capacitor/core, @capacitor/cli', how: 'mobile doctor --fix (pide confirmación)' },
      { name: '@capacitor/android o @capacitor/ios', how: 'mobile doctor --fix (pide confirmación)' },
      { name: 'Node.js 24 o superior', how: 'nodejs.org; lo exige Capacitor 9' },
    ],
    limitations: [
      'Capacitor 9 pide Android 8 (API 26) e iOS 16 como mínimo.',
      'Crea las carpetas android/ e ios/ en tu proyecto; son tuyas y se versionan.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const missing = missingPackages(ctx.projectDir, []);
    const problems = missing.length ? [`faltan en el proyecto: ${missing.join(', ')}`] : [];
    const version = installedVersion(ctx.projectDir, '@capacitor/cli');
    const node = nodeProblem(version, process.versions.node);
    if (node) problems.push(node);
    return { available: problems.length === 0, ...(version ? { version } : {}), problems };
  },
};

export function installedVersion(projectDir: string, name: string): string | undefined {
  return readJson<{ version?: string }>(join(projectDir, 'node_modules', name, 'package.json'))?.version;
}

export function missingPackages(projectDir: string, platforms: Platform[]): string[] {
  return ['@capacitor/core', '@capacitor/cli', ...platforms.map((p) => `@capacitor/${p}`)].filter((n) => !installedVersion(projectDir, n));
}

export function nodeProblem(capVersion: string | undefined, node: string): string | undefined {
  if (!capVersion) return undefined;
  const need = Number.parseInt(capVersion, 10) >= 9 ? 24 : 22;
  return Number.parseInt(node, 10) < need ? `Capacitor ${capVersion} necesita Node.js ${need} o superior y esta es la ${node}` : undefined;
}

const CONFIG_FILES = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json'];

/** Crea capacitor.config.json si no hay ninguna. Nunca pisa la que ya exista. */
export function ensureCapacitorConfig(ctx: ToolContext, c: MobileConfig): void {
  const found = CONFIG_FILES.find((f) => existsSync(join(ctx.projectDir, f)));
  if (!found) {
    const cfg = { appId: c.appId, appName: c.appName, webDir: c.web.framework === 'url' ? 'www' : c.web.webDir, ...(c.web.url && c.web.framework === 'url' ? { server: { url: c.web.url } } : {}) };
    writeFileSync(join(ctx.projectDir, 'capacitor.config.json'), `${JSON.stringify(cfg, null, 2)}\n`);
    ctx.logger.info('Creé capacitor.config.json a partir de mobile.config.json.');
    return;
  }
  const id = readFileSync(join(ctx.projectDir, found), 'utf8').match(/["']?appId["']?\s*:\s*["']([^"']+)["']/)?.[1];
  if (id && id !== c.appId) {
    throw new MobileError('CONFIG_MISMATCH', `${found} usa el identificador "${id}" y mobile.config.json usa "${c.appId}".`, 'Deja el mismo en ambos archivos.');
  }
}

export async function cap(ctx: ToolContext, args: string[], what: string): Promise<void> {
  const cli = join(ctx.projectDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
  await runChecked(ctx.runner, process.execPath, [cli, ...args], { cwd: ctx.projectDir, env: { CI: '1' }, what });
}

/** Deja la plataforma creada y con la web actual adentro. Devuelve true si la acaba de crear. */
export async function syncPlatform(ctx: ToolContext, c: MobileConfig, platform: Platform): Promise<boolean> {
  const missing = missingPackages(ctx.projectDir, [platform]);
  if (missing.length) throw new MobileError('CAPACITOR_MISSING', `Faltan paquetes de Capacitor: ${missing.join(', ')}.`, 'Ejecuta "mobile doctor --fix".');
  ensureCapacitorConfig(ctx, c);
  const isNew = !existsSync(join(ctx.projectDir, platform));
  ctx.logger.step(isNew ? `Creando la carpeta ${platform}/ con Capacitor` : `Sincronizando ${platform}/ con Capacitor`);
  if (isNew) await cap(ctx, ['add', platform], `"cap add ${platform}"`);
  else await cap(ctx, ['sync', platform], `"cap sync ${platform}"`);
  return isNew;
}
