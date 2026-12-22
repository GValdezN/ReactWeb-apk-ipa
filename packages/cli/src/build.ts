import { join } from 'node:path';
import { EngineRegistry, isMobileError, loadConfig, MobileError, type ArtifactKind, type BuildContext, type Platform } from '@universal-mobile/core';
import { androidEngines } from '@universal-mobile/android-engine';
import { DIST_DIR, publishArtifacts, type ManifestEntry } from '@universal-mobile/artifact-manager';
import { iosEngines } from '@universal-mobile/ios-engine';
import { buildWeb } from '@universal-mobile/web-builder';
import { buildContext, toolContext, workDir, type AppDeps } from './context.ts';
import { explainApi } from './prepare.ts';

export interface BuildOptions { all?: boolean; release?: boolean; aab?: boolean; engine?: string; skipWeb?: boolean }

export function registry(): EngineRegistry {
  return new EngineRegistry().register(...androidEngines, ...iosEngines);
}

export async function build(deps: AppDeps, target: Platform | undefined, o: BuildOptions): Promise<ManifestEntry[]> {
  const config = loadConfig(deps.cwd);
  const platforms: Platform[] = o.all ? ['android', 'ios'] : target ? [target] : config.platforms;
  if (o.engine && platforms.length > 1) throw new MobileError('ENGINE_AMBIGUOUS', '--engine se usa con una sola plataforma: "mobile build android --engine ..." o "mobile build ios --engine ...".');
  if (o.aab && !platforms.includes('android')) throw new MobileError('AAB_ANDROID', '--aab es solo para Android.');
  const mode = o.release || o.aab ? 'release' : 'debug';
  const log = deps.logger;
  log.setFile(join(deps.cwd, DIST_DIR, 'logs', `build-${new Date().toISOString().replace(/[:.]/g, '-')}.log`));

  // Se elige el motor antes de compilar la web: así un requisito que falta se sabe de inmediato.
  const reg = registry();
  const plans: { platform: Platform; formats: ArtifactKind[]; engine: Awaited<ReturnType<EngineRegistry['select']>> }[] = [];
  const failures: { platform: Platform; error: unknown }[] = [];
  const ctxFor = (formats: ArtifactKind[], webDir: string | null): BuildContext => buildContext(deps, config, { webDir, mode, formats });
  for (const platform of platforms) {
    const formats: ArtifactKind[] = platform === 'ios' ? ['ipa'] : o.aab ? ['aab'] : ['apk'];
    try {
      const engine = await reg.select(platform, o.engine ?? config[platform].engine, ctxFor(formats, null));
      log.info(`${platform}: ${engine.title}`);
      plans.push({ platform, formats, engine });
    } catch (error) {
      if (!isMobileError(error) || platforms.length === 1) throw error;
      failures.push({ platform, error });
    }
  }

  const published: ManifestEntry[] = [];
  if (plans.length) {
    explainApi(deps, ctxFor([], null), plans.map((p) => p.platform));
    const web = await buildWeb(toolContext(deps), config, { workDir: workDir(deps), ...(o.skipWeb ? { skipBuild: true } : {}) });
    web?.warnings.forEach((w) => log.warn(w));
    if (web) log.info(`Web lista: ${web.files} archivos, ${size(web.bytes)}`);
    for (const p of plans) {
      try {
        const built = await p.engine.build(ctxFor(p.formats, web?.dir ?? null));
        const entries = await publishArtifacts(toolContext(deps), config, built);
        for (const e of entries) report(deps, e);
        published.push(...entries);
      } catch (error) {
        if (!isMobileError(error) || platforms.length === 1) throw error;
        failures.push({ platform: p.platform, error });
      }
    }
  }
  if (failures.length) {
    const detail = failures.map((f) => `${f.platform}: ${(f.error as MobileError).message}${(f.error as MobileError).hint ? `\n  ${(f.error as MobileError).hint}` : ''}`).join('\n');
    throw new MobileError('BUILD_PARTIAL', `${published.length ? `Se generó ${published.map((e) => e.file).join(', ')}, pero falló otra plataforma.` : 'No se generó nada.'}\n${detail}`);
  }
  return published;
}

export function size(n: number): string {
  return n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function report(deps: AppDeps, e: ManifestEntry): void {
  const s = e.signing.state === 'signed' ? 'firmado' : e.signing.state === 'debug' ? 'con firma de depuración' : 'SIN FIRMAR';
  deps.logger.info(`✓ ${DIST_DIR}/${e.file}  ${size(e.size)}, ${s}, ${e.checks.length} validaciones`);
  deps.logger.info(`  sha256 ${e.sha256}`);
}
