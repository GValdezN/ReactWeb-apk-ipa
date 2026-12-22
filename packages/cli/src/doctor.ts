import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, loadConfig, runChecked, type Adapter, type BuildContext, type MobileConfig, type Platform } from '@universal-mobile/core';
import { adbAdapter } from '@universal-mobile/adapter-adb';
import { capacitorAdapter, missingPackages } from '@universal-mobile/adapter-capacitor';
import { cordovaAdapter } from '@universal-mobile/adapter-cordova';
import { deploidAdapter } from '@universal-mobile/adapter-deploid';
import { goIosAdapter } from '@universal-mobile/adapter-go-ios';
import { goapkAdapter } from '@universal-mobile/adapter-goapk';
import { nativeRunAdapter } from '@universal-mobile/adapter-native-run';
import { xtoolAdapter } from '@universal-mobile/adapter-xtool';
import { androidToolchain } from '@universal-mobile/android-engine';
import { detectFramework, hasDependenciesInstalled } from '@universal-mobile/framework-detector';
import { listNativePlugins } from '@universal-mobile/plugin-manager';
import { registry } from './build.ts';
import { buildContext, confirm, toolContext, type AppDeps } from './context.ts';
import { updateGitignore } from './init.ts';

export const adapters: Adapter[] = [capacitorAdapter, cordovaAdapter, deploidAdapter, goapkAdapter, xtoolAdapter, goIosAdapter, nativeRunAdapter, adbAdapter];

export async function doctor(deps: AppDeps, o: { fix?: boolean; yes?: boolean }): Promise<number> {
  const log = deps.logger;
  const ctx = toolContext(deps);
  if (o.fix) await fix(deps, o.yes);
  log.info(`Sistema: ${deps.host}, Node.js ${process.versions.node}`);
  let config: MobileConfig | null = null;
  if (existsSync(join(deps.cwd, CONFIG_FILE))) {
    config = loadConfig(deps.cwd);
    log.info(`Proyecto: ${config.appName} (${config.appId}), ${config.web.framework}`);
  } else log.info(`Proyecto: sin ${CONFIG_FILE}. Ejecuta "mobile init".`);
  detectFramework(deps.cwd)?.blockers.forEach((b) => log.warn(b));
  if (config?.web.buildCommand && !hasDependenciesInstalled(deps.cwd)) log.warn('Faltan las dependencias del proyecto web.');
  const plugins = listNativePlugins(deps.cwd);
  if (plugins.length) log.info(`Plugins nativos: ${plugins.map((p) => `${p.name} ${p.version}`).join(', ')}`);

  log.info('\nHerramientas');
  for (const a of adapters) {
    const r = await a.check(ctx).catch((e: Error) => ({ available: false, problems: [e.message], version: undefined }));
    log.info(`  ${r.available ? '✓' : '·'} ${a.info.name}${r.version ? ` ${r.version}` : ''}${r.problems.length ? `: ${r.problems.join('; ')}` : ''}`);
  }
  const t = await androidToolchain(ctx);
  log.info(`  ${t.problems.length ? '·' : '✓'} Android SDK y Java${t.problems.length ? `: ${t.problems.join('; ')}` : ''}`);

  if (!config) return 0;
  log.info('\nQué puedes compilar aquí');
  let ok = true;
  for (const platform of ['android', 'ios'] as Platform[]) {
    let any = false;
    for (const e of registry().list(platform)) {
      const bctx: BuildContext = buildContext(deps, config, { webDir: null, mode: 'debug', formats: platform === 'ios' ? ['ipa'] : ['apk'] });
      const s = await e.suitable(bctx);
      any ||= s.ok;
      log.info(`  ${s.ok ? '✓' : '·'} ${platform}/${e.id}: ${s.ok ? 'listo' : s.reasons.join('; ')}`);
    }
    if (!any && config.platforms.includes(platform)) ok = false;
  }
  return ok ? 0 : 1;
}

/** Solo arreglos locales al proyecto. Instalar programas o aceptar licencias queda en manos del usuario. */
async function fix(deps: AppDeps, yes: boolean | undefined): Promise<void> {
  const added = updateGitignore(deps.cwd);
  if (added.length) deps.logger.info(`✓ Agregué a .gitignore: ${added.join(', ')}`);
  if (!existsSync(join(deps.cwd, CONFIG_FILE)) || !existsSync(join(deps.cwd, 'package.json'))) return;
  const config = loadConfig(deps.cwd);
  const missing = missingPackages(deps.cwd, config.platforms);
  if (!missing.length) return;
  const pm = detectFramework(deps.cwd)?.packageManager ?? 'npm';
  if (!(await confirm(deps, `¿Agregar ${missing.join(', ')} a tu proyecto con ${pm}?`, yes))) return;
  await runChecked(deps.runner, pm, [pm === 'npm' ? 'install' : 'add', ...missing], { cwd: deps.cwd, what: `Instalar paquetes con ${pm}` });
  deps.logger.info('✓ Paquetes de Capacitor agregados');
}
