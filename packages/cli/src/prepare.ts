import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { loadConfig, MobileError, type ApiEndpoint, type BuildContext, type Platform } from '@universal-mobile/core';
import { missingPackages } from '@universal-mobile/adapter-capacitor';
import { androidAccess, prepareAndroid } from '@universal-mobile/android-engine';
import { iosSigning, prepareIos, renderWebviewPackage } from '@universal-mobile/ios-engine';
import { buildWeb } from '@universal-mobile/web-builder';
import { buildContext, toolContext, workDir, type AppDeps } from './context.ts';

/** Deja android/ e ios/ creadas, configuradas y listas para compilar o abrir en Android Studio o Xcode. No compila la app. */
export async function prepare(deps: AppDeps, target: Platform | undefined, o: { skipWeb?: boolean }): Promise<number> {
  const config = loadConfig(deps.cwd);
  const log = deps.logger;
  const platforms = target ? [target] : config.platforms;
  if (platforms.includes('android')) {
    const missing = missingPackages(deps.cwd, ['android']);
    if (missing.length) throw new MobileError('CAPACITOR_MISSING', `Para crear android/ faltan paquetes: ${missing.join(', ')}.`, 'Ejecuta "mobile doctor --fix".');
  }
  const web = await buildWeb(toolContext(deps), config, { workDir: workDir(deps), ...(o.skipWeb ? { skipBuild: true } : {}) });
  let ok = true;
  for (const platform of platforms) {
    const ctx = buildContext(deps, config, { webDir: web?.dir ?? null, mode: 'release', formats: platform === 'ios' ? ['ipa'] : ['apk'] });
    if (platform === 'android') {
      const r = await prepareAndroid(ctx);
      log.info(`✓ android/ ${r.created ? 'creada' : 'al día'}${r.touched.length ? `: ${r.touched.join(', ')}` : ''}`);
      log.info(`  Permisos: ${androidAccess(config).permissions.map((p) => p.replace('android.permission.', '')).join(', ')}`);
      if (r.problems.length) { ok = false; r.problems.forEach((p) => log.error(p)); } else log.info('  El Gradle raíz y el de app/ calzan');
      const s = config.android.signing;
      if (!s) log.warn('Falta tu clave de producción: "mobile init --android-keystore <ruta>" la crea.');
      else if (!existsSync(isAbsolute(s.keystore) ? s.keystore : resolve(deps.cwd, s.keystore))) { ok = false; log.error(`No existe la clave de firma ${s.keystore}.`); } else log.info(`  Firma de producción: ${s.keystore}`);
    } else {
      const capacitor = !missingPackages(deps.cwd, ['ios']).length;
      if (capacitor) {
        const r = await prepareIos(ctx);
        log.info(`✓ ios/ ${r.created ? 'creada' : 'al día'}${r.touched.length ? `: ${r.touched.join(', ')}` : ''}`);
      } else {
        renderWebviewPackage(ctx);
        log.info('✓ Proyecto Swift generado en .mobile/ios-webview');
      }
      const s = iosSigning(deps.cwd, config);
      log.info(s.teamId ? `  Firma: equipo ${s.teamId}${s.profile ? `, perfil "${s.profile}"` : ', automática'}` : '  Firma: con la cuenta de xtool, o pon tu perfil .mobileprovision en signing/ios/');
    }
  }
  explainApi(deps, buildContext(deps, config, { webDir: null, mode: 'release', formats: [] }), platforms);
  return ok ? 0 : 1;
}

/** Dice a qué servidor hablará la app y qué falta para que el teléfono llegue a él. */
export function explainApi(deps: AppDeps, ctx: BuildContext, platforms: Platform[]): void {
  const { api, mode } = ctx;
  const log = deps.logger;
  if (!api) return;
  log.info(`API: ${api.url} (${api.variable}${api.file ? ` en ${api.file}` : ', del entorno'})`);
  if (platforms.includes('ios') && api.scope === 'loopback') {
    log.warn(`En un iPhone, ${api.host} es el propio iPhone, no tu computador. Pon en el .env la dirección de tu computador en el WiFi${suggestion(deps, api)}.`);
  }
  if (platforms.includes('android') && api.scope === 'loopback') log.info(`  En Android llega a tu computador por el cable USB: "mobile run --usb" conecta el puerto ${api.port}.`);
  const origins = [...(platforms.includes('android') ? ['https://localhost'] : []), ...(platforms.includes('ios') ? ['app://localhost', 'capacitor://localhost'] : [])];
  if (api.http) log.info(`  Tu servidor debe aceptar por CORS: ${origins.join(', ')}.`);
  if (mode === 'release' && api.scope !== 'public') log.warn(`Esta es una versión de producción y ${api.variable} apunta a tu computador. Antes de publicar pon la dirección https real.`);
  else if (mode === 'release' && api.http) log.warn(`Esta es una versión de producción y ${api.variable} usa http, sin cifrar. Antes de publicar usa https.`);
}

function suggestion(deps: AppDeps, api: ApiEndpoint): string {
  if (deps.host === 'wsl') return `, la que muestra ipconfig en Windows, por ejemplo http://192.168.1.20:${api.port}`;
  const ips = Object.values(networkInterfaces()).flatMap((x) => x ?? []).filter((x) => x.family === 'IPv4' && !x.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(x.address)).map((x) => `http://${x.address}:${api.port}`);
  return ips.length ? `: ${ips.slice(0, 3).join(' o ')}` : `, por ejemplo http://192.168.1.20:${api.port}`;
}
