import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { MobileError, readJson, type BuiltArtifact, type MobileConfig, type Platform, type ArtifactKind, type SigningState, type ToolContext } from '@universal-mobile/core';
import { validateArtifact, type Check } from './validate.ts';

export * from './axml.ts';
export * from './plist.ts';
export * from './validate.ts';

export const DIST_DIR = 'mobile-dist';

export interface ManifestEntry {
  file: string;
  platform: Platform;
  kind: ArtifactKind;
  architectures: string[];
  engine: string;
  mode: 'debug' | 'release';
  signing: SigningState;
  version: string;
  buildNumber: number;
  date: string;
  commit: string | null;
  dirty: boolean | null;
  /** Dónde se compiló. remote es true en un servicio de CI: nunca se presenta como local. */
  builtOn: { host: string; remote: boolean; service?: string };
  sha256: string;
  size: number;
  checks: Check[];
}
export interface Manifest { schemaVersion: 1; app: { name: string; id: string }; artifacts: ManifestEntry[] }

export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function artifactName(a: Pick<BuiltArtifact, 'kind' | 'mode'>): string {
  if (a.kind === 'ipa') return 'app.ipa';
  return `app-${a.mode}.${a.kind}`;
}

async function gitState(ctx: ToolContext): Promise<{ commit: string | null; dirty: boolean | null }> {
  if (!ctx.runner.which('git')) return { commit: null, dirty: null };
  const c = await ctx.runner.run('git', ['rev-parse', 'HEAD'], { cwd: ctx.projectDir });
  if (c.code !== 0) return { commit: null, dirty: null };
  const s = await ctx.runner.run('git', ['status', '--porcelain'], { cwd: ctx.projectDir });
  return { commit: c.stdout.trim(), dirty: s.code === 0 ? s.stdout.trim().length > 0 : null };
}

function builder(ctx: ToolContext): ManifestEntry['builtOn'] {
  const remote = !!ctx.env.GITHUB_ACTIONS || !!ctx.env.CI;
  return { host: ctx.host, remote, ...(ctx.env.GITHUB_ACTIONS ? { service: 'GitHub Actions' } : {}) };
}

export function readManifest(projectDir: string): Manifest | null {
  return readJson<Manifest>(join(projectDir, DIST_DIR, 'manifest.json'));
}

/** Valida, y solo si pasa, publica el archivo en mobile-dist con su suma y su entrada en el manifiesto. */
export async function publishArtifacts(ctx: ToolContext, config: MobileConfig, built: BuiltArtifact[]): Promise<ManifestEntry[]> {
  const root = join(ctx.projectDir, DIST_DIR);
  const git = await gitState(ctx);
  const out: ManifestEntry[] = [];
  for (const a of built) {
    const v = validateArtifact(a.path, a.kind, {
      appId: config.appId,
      ...(a.kind !== 'aab' ? { versionName: config.version } : {}),
      ...(a.kind === 'apk' ? { versionCode: config.buildNumber } : {}),
      signed: a.signing.state !== 'unsigned',
      web: config.web.framework !== 'url',
    });
    if (!v.ok) {
      const bad = v.checks.filter((c) => !c.ok).map((c) => `  - ${c.name}${c.detail ? `: ${c.detail}` : ''}`).join('\n');
      throw new MobileError('ARTIFACT_INVALID', `El motor "${a.engine}" dejó un ${a.kind.toUpperCase()} que no pasa las validaciones, así que no se publica:\n${bad}`);
    }
    const rel = `${a.platform}/${artifactName(a)}`;
    const dest = join(root, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(a.path, dest);
    out.push({
      file: rel, platform: a.platform, kind: a.kind,
      architectures: v.architectures?.length ? v.architectures : a.architectures,
      engine: a.engine, mode: a.mode, signing: v.signing ?? a.signing,
      version: config.version, buildNumber: config.buildNumber, date: new Date().toISOString(),
      ...git, builtOn: builder(ctx), sha256: sha256File(dest), size: statSync(dest).size, checks: v.checks,
    });
  }
  writeIndex(root, config, out);
  return out;
}

function writeIndex(root: string, config: MobileConfig, fresh: ManifestEntry[]): void {
  const prev = readJson<Manifest>(join(root, 'manifest.json'))?.artifacts ?? [];
  const keep = prev.filter((e) => !fresh.some((f) => f.file === e.file) && existsSync(join(root, e.file)) && sha256File(join(root, e.file)) === e.sha256);
  const artifacts = [...keep, ...fresh].sort((a, b) => (a.file < b.file ? -1 : 1));
  const manifest: Manifest = { schemaVersion: 1, app: { name: config.appName, id: config.appId }, artifacts };
  writeFileSync(join(root, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(root, 'checksums.sha256'), artifacts.map((a) => `${a.sha256}  ${a.file}\n`).join(''));
}

export function kindOf(file: string): ArtifactKind {
  const m = basename(file).toLowerCase().match(/\.(apk|aab|ipa)$/);
  if (!m) throw new MobileError('ARTIFACT_KIND', `"${basename(file)}" no es un .apk ni un .ipa.`);
  return m[1] as ArtifactKind;
}

/** Borra solo lo que genera esta CLI. */
export function cleanGenerated(projectDir: string): string[] {
  const removed: string[] = [];
  for (const d of [DIST_DIR, '.mobile']) {
    const p = join(projectDir, d);
    if (existsSync(p)) { rmSync(p, { recursive: true, force: true }); removed.push(d); }
  }
  return removed;
}
