import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { httpHosts, MobileError, xmlEscape, type ApiEndpoint, type BuildContext, type MobileConfig } from '@universal-mobile/core';
import { profileProblems, readProvisioningProfile, resolveEntitlements, type ProvisioningProfile } from '@universal-mobile/signing-manager';

const MARK = '<!-- mobile: generado -->';

interface Entry { key: string; start: number; end: number }

/** Claves de primer nivel del plist y dónde empieza y termina cada una. */
function entries(xml: string): { list: Entry[]; close: number } {
  const list: Entry[] = [];
  let depth = 0;
  let open: { key: string; start: number } | null = null;
  let close = -1;
  const token = /<!--[\s\S]*?-->|<key>([^<]*)<\/key>|<(dict|array)\s*>|<\/(dict|array)\s*>|<(?:dict|array|true|false|string)\s*\/>|<(string|integer|real|date|data)>[^<]*<\/\4>/g;
  for (const m of xml.matchAll(token)) {
    const end = m.index + m[0].length;
    if (m[0].startsWith('<!--')) continue;
    if (m[2]) { depth++; continue; }
    if (m[3]) { depth--; if (depth === 0) close = m.index; if (depth !== 1) continue; } else if (depth !== 1) continue;
    if (m[1] !== undefined) { open = { key: m[1], start: m.index }; continue; }
    if (open) { list.push({ ...open, end }); open = null; }
  }
  if (close < 0) throw new MobileError('IOS_PLIST', 'Info.plist no tiene la forma esperada.');
  return { list, close };
}

/**
 * Pone o quita una clave propia. Si el usuario ya definió la suya se respeta y devuelve owned: false.
 * Las claves propias llevan un comentario delante para reconocerlas la próxima vez.
 */
export function setPlistKey(xml: string, key: string, value: string | null): { xml: string; owned: boolean } {
  const { list, close } = entries(xml);
  const found = list.find((e) => e.key === key);
  if (found) {
    const before = xml.slice(0, found.start);
    const mark = before.trimEnd();
    if (!mark.endsWith(MARK)) return { xml, owned: false };
    const from = mark.slice(0, -MARK.length).trimEnd().length;
    const rest = xml.slice(found.end);
    if (value === null) return { xml: xml.slice(0, from) + rest, owned: true };
    return { xml: `${xml.slice(0, from)}\n\t${MARK}\n\t<key>${key}</key>\n\t${value}${rest}`, owned: true };
  }
  if (value === null) return { xml, owned: true };
  return { xml: `${xml.slice(0, close).trimEnd()}\n\t${MARK}\n\t<key>${key}</key>\n\t${value}\n${xml.slice(close)}`, owned: true };
}

const USAGE = { camera: 'NSCameraUsageDescription', microphone: 'NSMicrophoneUsageDescription', location: 'NSLocationWhenInUseUsageDescription' } as const;

/** Excepción de ATS: HTTP solo hacia los servidores del .env. */
export function atsValue(hosts: string[]): string {
  const domains = hosts.map((h) => h.replace(/^\[|\]$/g, '').toLowerCase());
  return `<dict>
		<key>NSAllowsLocalNetworking</key>
		<true/>
		<key>NSExceptionDomains</key>
		<dict>
${domains.map((d) => `			<key>${xmlEscape(d)}</key>
			<dict>
				<key>NSExceptionAllowsInsecureHTTPLoads</key>
				<true/>
			</dict>`).join('\n')}
		</dict>
	</dict>`;
}

/** Motivos de uso, HTTP de desarrollo y red local. */
export function patchInfoPlist(xml: string, c: MobileConfig, api: ApiEndpoint | null, warn: (m: string) => void = () => {}): string {
  let out = xml;
  const set = (key: string, value: string | null, onOwn?: string): void => {
    const r = setPlistKey(out, key, value);
    out = r.xml;
    if (!r.owned && value !== null && onOwn) warn(onOwn);
  };
  for (const [name, key] of Object.entries(USAGE) as [keyof typeof USAGE, string][]) {
    const why = c.permissions[name];
    set(key, why ? `<string>${xmlEscape(why)}</string>` : null);
  }
  const hosts = httpHosts(c, api);
  set('NSAppTransportSecurity', hosts.length ? atsValue(hosts) : null, `Tu Info.plist ya trae NSAppTransportSecurity. Permite ahí HTTP hacia ${hosts.join(', ')}.`);
  set('NSLocalNetworkUsageDescription', api?.scope === 'lan' ? `<string>${xmlEscape(`${c.appName} se conecta a su servidor en tu red local.`)}</string>` : null);
  return out;
}

/** Cambia ajustes solo en las configuraciones del objetivo de la app, las que tienen INFOPLIST_FILE. */
export function setTargetSettings(pbxproj: string, settings: Record<string, string>): string {
  let hits = 0;
  const out = pbxproj.replace(/(buildSettings = \{\n)([\s\S]*?)(\n\t\t\t\};)/g, (all, a: string, body: string, z: string) => {
    if (!/\bINFOPLIST_FILE = /.test(body)) return all;
    hits++;
    let b = body;
    for (const [k, v] of Object.entries(settings)) {
      const line = `\t\t\t\t${k} = ${/^[A-Za-z0-9._/]+$/.test(v) ? v : JSON.stringify(v)};`;
      const re = new RegExp(`^\\t+${k} = [^;]*;$`, 'm');
      b = re.test(b) ? b.replace(re, () => line) : `${line}\n${b}`;
    }
    return a + b + z;
  });
  if (!hits) throw new MobileError('IOS_PROJECT', 'No encontré el objetivo de la app en ios/App/App.xcodeproj.');
  return out;
}

export interface IosSigning { teamId?: string; profile?: string; profileFile?: string; uuid?: string; certificate?: string; exportMethod: 'debugging' | 'release-testing' | 'enterprise' | 'app-store-connect' }

/** Junta mobile.config.json con el perfil que haya en signing/ios/. */
export function iosSigning(projectDir: string, c: MobileConfig): IosSigning {
  const dir = join(projectDir, 'signing', 'ios');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mobileprovision')).sort() : [];
  const read = files.map((f) => ({ file: join(dir, f), p: readProvisioningProfile(readFileSync(join(dir, f))) }));
  const wanted = c.ios.provisioningProfile;
  const usable = read.filter((x) => (wanted ? x.p.name === wanted : true));
  const good = usable.filter((x) => !profileProblems(x.p, { bundleId: c.appId }).length);
  if (files.length && !good.length) {
    const why = usable.map((x) => `  - ${relative(projectDir, x.file)}: ${profileProblems(x.p, { bundleId: c.appId }).join('; ')}`);
    throw new MobileError('IOS_PROFILE', `Ningún perfil de signing/ios sirve para ${c.appId}:\n${why.join('\n') || `  - ninguno se llama "${wanted}"`}`);
  }
  if (good.length > 1) throw new MobileError('IOS_PROFILE', `Hay varios perfiles que sirven: ${good.map((x) => x.p.name).join(', ')}.`, 'Elige uno en ios.provisioningProfile, con su nombre exacto.');
  const one: { file: string; p: ProvisioningProfile } | undefined = good[0];
  if (one?.p.teamId && c.ios.teamId && one.p.teamId !== c.ios.teamId) throw new MobileError('IOS_PROFILE', `El perfil "${one.p.name}" es del equipo ${one.p.teamId} y ios.teamId dice ${c.ios.teamId}.`);
  const teamId = c.ios.teamId ?? one?.p.teamId;
  const profile = wanted ?? one?.p.name;
  // Con firma manual el certificado tiene que ser del mismo tipo que el perfil.
  const certificate = c.ios.signingCertificate ?? (one ? (one.p.development ? 'Apple Development' : 'Apple Distribution') : undefined);
  return {
    ...(teamId ? { teamId } : {}), ...(profile ? { profile } : {}), ...(one ? { profileFile: one.file } : {}), ...(one?.p.uuid ? { uuid: one.p.uuid } : {}),
    ...(certificate ? { certificate } : {}),
    exportMethod: c.ios.exportMethod ?? (!one || one.p.development ? 'debugging' : one.p.allDevices ? 'enterprise' : one.p.devices.length ? 'release-testing' : 'app-store-connect'),
  };
}

/** Xcode busca los perfiles en una carpeta propia. Solo tiene sentido en macOS. */
export function installProfile(ctx: BuildContext, s: IosSigning, home = homedir()): void {
  if (ctx.host !== 'macos' || !s.profileFile || !s.uuid) return;
  const dir = join(home, 'Library', 'Developer', 'Xcode', 'UserData', 'Provisioning Profiles');
  const to = join(dir, `${s.uuid}.mobileprovision`);
  if (existsSync(to)) return;
  mkdirSync(dir, { recursive: true });
  copyFileSync(s.profileFile, to);
  ctx.logger.info(`Perfil "${s.profile}" copiado a la carpeta de Xcode.`);
}

/** Deja ios/App de Capacitor listo para compilar y firmar. Repetirlo no cambia nada. Devuelve los archivos tocados. */
export function configureIos(ctx: BuildContext): string[] {
  const { config: c } = ctx;
  const app = join(ctx.projectDir, 'ios', 'App');
  const plist = join(app, 'App', 'Info.plist');
  const project = join(app, 'App.xcodeproj', 'project.pbxproj');
  for (const f of [plist, project]) if (!existsSync(f)) throw new MobileError('IOS_PROJECT', `Falta ${relative(ctx.projectDir, f)}.`, 'Si borraste algo de ios/, borra la carpeta completa y repite el comando para crearla de nuevo.');
  const touched: string[] = [];
  const write = (file: string, text: string): void => {
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
    writeFileSync(file, text);
    touched.push(relative(ctx.projectDir, file).replace(/\\/g, '/'));
  };
  write(plist, patchInfoPlist(readFileSync(plist, 'utf8'), c, ctx.api, (m) => ctx.logger.warn(m)));
  const s = iosSigning(ctx.projectDir, c);
  const ent = resolveEntitlements(ctx.projectDir, c);
  if (ent) write(join(app, 'App', 'App.entitlements'), readFileSync(ent, 'utf8'));
  write(project, setTargetSettings(readFileSync(project, 'utf8'), {
    PRODUCT_BUNDLE_IDENTIFIER: c.appId, MARKETING_VERSION: c.version, CURRENT_PROJECT_VERSION: String(c.buildNumber),
    ...(ent ? { CODE_SIGN_ENTITLEMENTS: 'App/App.entitlements' } : {}),
    ...(s.teamId ? { DEVELOPMENT_TEAM: s.teamId, CODE_SIGN_STYLE: s.profile ? 'Manual' : 'Automatic' } : {}),
    ...(s.teamId && s.profile ? { PROVISIONING_PROFILE_SPECIFIER: s.profile } : {}),
    ...(s.teamId && s.certificate ? { CODE_SIGN_IDENTITY: s.certificate } : {}),
  }));
  installProfile(ctx, s);
  return touched;
}
