import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { apiVariable, CONFIG_FILE, configJsonSchema, DEFAULT_API_URL, envFiles, isValidAppId, MobileError, parseEnv, saveConfig, SCHEMA_FILE, type MobileConfigInput, type Platform } from '@universal-mobile/core';
import { detectFramework } from '@universal-mobile/framework-detector';
import { createKeystore } from '@universal-mobile/signing-manager';
import type { AppDeps } from './context.ts';

export interface InitOptions { name?: string; id?: string; url?: string; ios?: boolean; yes?: boolean; force?: boolean; androidKeystore?: string }

export function suggestAppId(name: string): string {
  const slug = name.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase().replace(/^\d+/, '') || 'app';
  const id = `com.example.${slug}`;
  return isValidAppId(id) ? id : 'com.example.miapp';
}

export function titleFrom(pkgName: string): string {
  const s = pkgName.replace(/^@[^/]+\//, '').replace(/[-_.]+/g, ' ').trim();
  return (s ? s[0]!.toUpperCase() + s.slice(1) : 'Mi app').slice(0, 50);
}

export async function init(deps: AppDeps, o: InitOptions): Promise<number> {
  const file = join(deps.cwd, CONFIG_FILE);
  const log = deps.logger;
  if (existsSync(file) && !o.force) {
    if (o.androidKeystore) return addKeystore(deps, o.androidKeystore);
    throw new MobileError('CONFIG_EXISTS', `Ya existe ${CONFIG_FILE}.`, 'Edítalo a mano o usa --force para rehacerlo.');
  }
  const det = o.url ? null : detectFramework(deps.cwd);
  if (!o.url && !det) throw new MobileError('FRAMEWORK_UNKNOWN', 'No reconozco un proyecto web en esta carpeta.', 'Ejecuta el comando en la raíz de tu proyecto, o usa --url https://tu-sitio.com para un sitio remoto.');
  if (det) {
    log.info(`Detecté ${det.framework}${det.pwa ? ' (PWA)' : ''}, con ${det.packageManager}.`);
    det.warnings.forEach((w) => log.warn(w));
    det.blockers.forEach((w) => log.warn(w));
  }
  const ask = async (q: string, def: string): Promise<string> => (o.yes || !deps.ask ? def : (await deps.ask(`${q} (${def}): `)) || def);
  const defName = det?.pwa?.name ?? (det?.appName ? titleFrom(det.appName) : o.url ? new URL(o.url).hostname : titleFrom(basename(deps.cwd)));
  const appName = o.name ?? await ask('Nombre de la app', defName);
  const appId = o.id ?? await ask('Identificador único', suggestAppId(appName));
  if (!isValidAppId(appId)) throw new MobileError('APP_ID', `"${appId}" no es un identificador válido.`, 'Usa algo como com.miempresa.miapp, solo con letras y números.');
  if (appId.startsWith('com.example.')) log.warn(`"${appId}" es provisional: cámbialo antes de publicar, porque después no se puede.`);
  const platforms: Platform[] = o.ios ? ['android', 'ios'] : ['android'];
  const version = det?.version?.match(/^\d+\.\d+\.\d+/)?.[0];
  const icon = det?.pwa?.iconPath ? relative(deps.cwd, det.pwa.iconPath).split(sep).join('/') : undefined;
  const config: MobileConfigInput = {
    $schema: `./${SCHEMA_FILE}`, appName, appId, version: version && version !== '0.0.0' ? version : '1.0.0', buildNumber: 1, platforms,
    ...(icon && isSquarePng(join(deps.cwd, icon)) ? { icon } : {}),
    permissions: {
      camera: `${appName} usa la cámara para tomar fotos o videos.`,
      microphone: `${appName} usa el micrófono para grabar audio.`,
      location: `${appName} usa tu ubicación mientras la app está abierta.`,
    },
    web: o.url ? { framework: 'url', url: o.url } : { framework: det!.framework, buildCommand: det!.buildCommand, webDir: det!.webDir },
    android: { engine: 'auto' }, ios: { engine: 'auto' },
  };
  saveConfig(deps.cwd, config);
  writeFileSync(join(deps.cwd, SCHEMA_FILE), `${JSON.stringify(configJsonSchema(), null, 2)}\n`);
  updateGitignore(deps.cwd);
  log.info(`✓ ${CONFIG_FILE} creado para ${appId}`);
  if (det) {
    const variable = ensureApiEnv(deps.cwd, det.framework);
    if (variable) log.info(`✓ Agregué ${variable}=${DEFAULT_API_URL} a .env: cámbiala ahí cuando quieras`);
  }
  if (o.androidKeystore) addKeystore(deps, o.androidKeystore);
  log.info('Siguiente paso: mobile build');
  return 0;
}

function isSquarePng(f: string): boolean {
  const b = readFileSync(f);
  return b.length > 24 && b.toString('latin1', 1, 4) === 'PNG' && b.readUInt32BE(16) === b.readUInt32BE(20);
}

/** Agrega la dirección de la API al .env si el proyecto todavía no la define. Devuelve la variable agregada. */
export function ensureApiEnv(dir: string, framework: Parameters<typeof apiVariable>[0]['framework']): string | null {
  const variable = apiVariable({ framework });
  const read = (f: string): string => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  if (envFiles(framework).some((f) => variable in parseEnv(read(f)))) return null;
  const cur = read('.env');
  writeFileSync(join(dir, '.env'), `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}# Dirección de tu API. Con http:// la app acepta HTTP solo hacia ese servidor; con https:// no acepta HTTP.\n${variable}=${DEFAULT_API_URL}\n`);
  return variable;
}

const IGNORED = ['.mobile/', 'mobile-dist/', 'keystore.properties', '*.p12', '*.jks', '*.keystore', '*.p8', '*.mobileprovision'];

/** Agrega lo que falte a .gitignore, sin tocar lo que ya hay. */
export function updateGitignore(dir: string): string[] {
  const f = join(dir, '.gitignore');
  const cur = existsSync(f) ? readFileSync(f, 'utf8') : '';
  const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()));
  const add = IGNORED.filter((l) => !have.has(l) && !have.has(l.replace(/\/$/, '')) && !have.has(`/${l}`));
  if (add.length) writeFileSync(f, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${cur ? '\n' : ''}# Universal Mobile CLI\n${add.join('\n')}\n`);
  return add;
}

function addKeystore(deps: AppDeps, path: string): number {
  const envName = 'MOBILE_ANDROID_STORE_PASSWORD';
  const password = deps.env[envName];
  if (!password) throw new MobileError('SIGNING_PASSWORD', `Define primero la variable de entorno ${envName} con la contraseña que tendrá la clave.`, 'No la escribas en mobile.config.json ni en Git.');
  deps.logger.redactor.add(password);
  const abs = resolve(deps.cwd, path);
  const file = join(deps.cwd, CONFIG_FILE);
  const raw = JSON.parse(readFileSync(file, 'utf8')) as MobileConfigInput;
  if (raw.android?.signing) throw new MobileError('SIGNING_EXISTS', 'mobile.config.json ya tiene android.signing.', 'Quítalo primero si de verdad quieres otra clave.');
  updateGitignore(deps.cwd);
  createKeystore(abs, { password, commonName: raw.appName, alias: 'upload' });
  const rel = relative(deps.cwd, abs);
  saveConfig(deps.cwd, { ...raw, android: { ...raw.android, signing: { keystore: rel.startsWith('..') || isAbsolute(rel) ? abs : rel.split(sep).join('/'), alias: 'upload', storePasswordEnv: envName } } });
  deps.logger.info(`✓ Clave de firma creada en ${path}`);
  deps.logger.warn('Guarda una copia de ese archivo y de su contraseña en un lugar seguro: sin ellos no podrás actualizar la app.');
  return 0;
}
