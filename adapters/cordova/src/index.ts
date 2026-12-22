import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { replaceDir, runChecked, xmlEscape, type Adapter, type Availability, type BuildContext, type ToolContext } from '@universal-mobile/core';

export const cordovaAdapter: Adapter = {
  info: {
    id: 'cordova',
    name: 'Apache Cordova CLI',
    upstream: { repo: 'https://github.com/apache/cordova-cli', version: '13.0.0 (main: 13.0.1-dev.0)', commit: '981ddba7febff9a14a013668171159b49619e997', license: 'Apache-2.0' },
    integration: 'external-binary',
    capabilities: ['build-apk', 'build-aab'],
    targets: ['android'],
    hosts: ['windows', 'wsl', 'linux', 'macos'],
    requirements: [
      { name: 'cordova', how: 'npm install -g cordova' },
      { name: 'Android SDK, Java y Gradle', how: 'Los mismos del motor estándar, más Gradle instalado en el sistema' },
    ],
    limitations: ['Alternativa de respaldo: usa un proyecto generado en .mobile/cordova y no incluye los plugins de tu proyecto.'],
    evidence: 'simulated',
  },
  async check(ctx: ToolContext): Promise<Availability> {
    const path = ctx.runner.which('cordova');
    if (!path) return { available: false, problems: ['no se encontró cordova'] };
    const r = await ctx.runner.run(path, ['--version'], { timeout: 30_000 });
    return { available: r.code === 0, path, version: r.stdout.trim().split(/\s/)[0] ?? '', problems: r.code === 0 ? [] : ['cordova no responde'] };
  },
};

export async function cordovaBuildAndroid(ctx: BuildContext, kind: 'apk' | 'aab', env: Record<string, string>): Promise<string> {
  const { config: c } = ctx;
  const dir = join(ctx.workDir, 'cordova');
  const cordova = (args: string[], what: string, cwd = dir) => runChecked(ctx.runner, 'cordova', args, { cwd, env: { ...env, CI: '1' }, what });
  if (!existsSync(join(dir, 'config.xml'))) await cordova(['create', dir, c.appId, 'MobileApp', '--no-telemetry'], '"cordova create"', ctx.projectDir);
  const cfg = join(dir, 'config.xml');
  writeFileSync(cfg, patchCordovaConfig(readFileSync(cfg, 'utf8'), { id: c.appId, name: c.appName, version: c.version, build: c.buildNumber, ...(c.web.url && c.web.framework === 'url' ? { url: c.web.url } : {}) }));
  if (ctx.webDir) replaceDir(ctx.webDir, join(dir, 'www'), dir);
  if (!existsSync(join(dir, 'platforms', 'android'))) await cordova(['platform', 'add', 'android'], '"cordova platform add android"');
  await cordova(['build', 'android', ctx.mode === 'release' ? '--release' : '--debug', '--', `--packageType=${kind === 'aab' ? 'bundle' : 'apk'}`], 'La compilación con Cordova');
  const out = join(dir, 'platforms', 'android', 'app', 'build', 'outputs');
  if (kind === 'aab') return join(out, 'bundle', ctx.mode, `app-${ctx.mode}.aab`);
  return join(out, 'apk', ctx.mode, ctx.mode === 'release' ? 'app-release-unsigned.apk' : 'app-debug.apk');
}

export function patchCordovaConfig(xml: string, v: { id: string; name: string; version: string; build: number; url?: string }): string {
  const version = [...v.version.split('.'), '0', '0'].slice(0, 3).join('.');
  let out = xml.replace(/<widget\b[^>]*>/, (tag) => {
    const clean = tag.replace(/\s(id|version|android-versionCode)="[^"]*"/g, '');
    return clean.replace(/>$/, ` id="${xmlEscape(v.id)}" version="${version}" android-versionCode="${v.build}">`);
  });
  out = out.replace(/<name>[^<]*<\/name>/, () => `<name>${xmlEscape(v.name)}</name>`);
  if (v.url) out = out.replace(/<content src="[^"]*"\s*\/>/, () => `<content src="${xmlEscape(v.url!)}" />\n    <allow-navigation href="${xmlEscape(new URL(v.url!).origin)}/*" />`);
  return out;
}
