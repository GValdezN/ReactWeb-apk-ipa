import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runChecked, type Adapter, type Availability, type BuildContext, type ToolContext } from '@universal-mobile/core';

export const goapkAdapter: Adapter = {
  info: {
    id: 'goapk',
    name: 'goapk',
    upstream: { repo: 'https://github.com/zapstore/goapk', version: 'sin versiones publicadas', commit: '260661035ee7fcd570758bf60081cb35644536fa', license: 'NINGUNA: el repositorio no trae licencia' },
    integration: 'external-binary',
    capabilities: ['build-apk', 'sign-android'],
    targets: ['android'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [{ name: 'goapk', how: 'go install github.com/zapstore/goapk@latest (Go 1.25 o superior)' }],
    limitations: [
      'Sin licencia no se puede copiar ni redistribuir su código. Por eso esta CLI no lo incluye y solo lo llama si tú lo instalaste.',
      'No genera AAB ni admite plugins nativos.',
      'Muestra la app a pantalla completa y permite contenido mixto http dentro de https.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = ctx.runner.which('goapk');
    if (!path) return { available: false, problems: ['no se encontró goapk'] };
    const r = await ctx.runner.run(path, ['version'], { timeout: 15_000 });
    return { available: r.code === 0, path, version: r.stdout.trim(), problems: r.code === 0 ? [] : ['goapk no responde'] };
  },
};

export async function goapkBuild(ctx: BuildContext, key: { file: string; password: string }, iconFile: string): Promise<string> {
  const { config: c } = ctx;
  const dir = join(ctx.workDir, 'goapk');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `app-${ctx.mode}.apk`);
  await runChecked(ctx.runner, 'goapk', [
    'build', '-s', ctx.webDir ?? c.web.url ?? '', '--package', c.appId, '--name', c.appName,
    '--version-code', String(c.buildNumber), '--version-name', c.version,
    '--min-sdk', String(c.android.minSdk), '--target-sdk', String(c.android.targetSdk),
    '--icon', iconFile, '--keystore', key.file, out,
  ], { env: { KEYSTORE_PASSWORD: key.password }, what: 'La compilación con goapk' });
  return out;
}
