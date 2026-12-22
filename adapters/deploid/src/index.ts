import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runChecked, type Adapter, type Availability, type BuildContext, type ToolContext } from '@universal-mobile/core';

export const deploidAdapter: Adapter = {
  info: {
    id: 'deploid',
    name: 'Deploid',
    upstream: { repo: 'https://github.com/vardirhq/deploid', version: '2.5.5', commit: '0f4d1a5e80fbb84b33c2faab7396ab3b5a31e68c', license: 'MIT (declarada en package.json, sin archivo LICENSE)' },
    integration: 'external-binary',
    capabilities: ['detect-framework', 'build-apk', 'native-plugins'],
    targets: ['android'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [
      { name: 'deploid', how: 'npm install -g @deploid/cli' },
      { name: 'deploid.config.ts', how: 'deploid init' },
      { name: 'Android SDK y Java', how: 'Los mismos del motor estándar' },
    ],
    limitations: [
      'Solo reconoce Vite, Next.js, Create React App y archivos estáticos.',
      'Trabaja sobre Capacitor: no aporta un compilador distinto. Aquí se usa para APK de depuración.',
      'No se copió su código. La detección y la búsqueda de herramientas de esta CLI están escritas aparte.',
    ],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = ctx.runner.which('deploid');
    if (!path) return { available: false, problems: ['no se encontró deploid'] };
    const r = await ctx.runner.run(path, ['--version'], { timeout: 30_000 });
    return { available: r.code === 0, path, version: r.stdout.trim(), problems: r.code === 0 ? [] : ['deploid no responde'] };
  },
};

export function hasDeploidConfig(projectDir: string): boolean {
  return ['ts', 'js', 'mjs', 'cjs'].some((e) => existsSync(join(projectDir, `deploid.config.${e}`)));
}

export async function deploidBuild(ctx: BuildContext, env: Record<string, string>): Promise<string> {
  await runChecked(ctx.runner, 'deploid', ['build'], { cwd: ctx.projectDir, env, what: 'La compilación con Deploid' });
  return join(ctx.projectDir, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
}
