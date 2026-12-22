import { existsSync, readFileSync, statSync } from 'node:fs';
import { ZipReader, type ArtifactKind, type SigningState } from '@universal-mobile/core';
import { readProvisioningProfile, verifyApk } from '@universal-mobile/signing-manager';
import { findNodes, readAxml } from './axml.ts';
import { readPlistDict } from './plist.ts';

export interface Check { name: string; ok: boolean; detail?: string }
export interface Validation {
  ok: boolean;
  checks: Check[];
  appId?: string;
  versionName?: string;
  versionCode?: number;
  architectures?: string[];
  signing?: SigningState;
}

export interface Expected { appId?: string; versionName?: string; versionCode?: number; signed?: boolean; web?: boolean }

export function validateArtifact(file: string, kind: ArtifactKind, expected: Expected = {}): Validation {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail?: string): boolean => { checks.push({ name, ok, ...(detail ? { detail } : {}) }); return ok; };
  const done = (extra: Partial<Validation> = {}): Validation => ({ ok: checks.every((c) => c.ok), checks, ...extra });
  if (!add('el archivo existe y no está vacío', existsSync(file) && statSync(file).size > 0)) return done();
  let zip: ZipReader;
  try {
    zip = new ZipReader(readFileSync(file));
    add('el paquete se abre', true, `${zip.entries.size} entradas`);
  } catch (e) {
    add('el paquete se abre', false, (e as Error).message);
    return done();
  }
  const corrupt = zip.names().filter((n) => { try { zip.read(n); return false; } catch { return true; } });
  add('todas las entradas se leen y su CRC coincide', corrupt.length === 0, corrupt.slice(0, 3).join(', '));
  try {
    if (kind === 'apk') return done(checkApk(zip, expected, add));
    if (kind === 'aab') return done(checkAab(zip, expected, add));
    return done(checkIpa(zip, expected, add));
  } catch (e) {
    add('la estructura es la esperada', false, (e as Error).message);
    return done();
  }
}

type Add = (name: string, ok: boolean, detail?: string) => boolean;

function nativeAbis(names: string[], prefix: string): string[] {
  const abis = new Set(names.flatMap((n) => n.match(new RegExp(`^${prefix}lib/([^/]+)/.+\\.so$`))?.[1] ?? []));
  return abis.size ? [...abis].sort() : ['universal'];
}

function checkApk(zip: ZipReader, exp: Expected, add: Add): Partial<Validation> {
  const m = readAxml(zip.read('AndroidManifest.xml'));
  const appId = String(m.attrs.package ?? '');
  const versionName = String(m.attrs.versionName ?? '');
  const versionCode = Number(m.attrs.versionCode ?? 0);
  add('el identificador es el esperado', !!appId && (!exp.appId || exp.appId === appId), appId);
  if (exp.versionName) add('la versión es la esperada', versionName === exp.versionName, versionName);
  if (exp.versionCode) add('el número de compilación es el esperado', versionCode === exp.versionCode, String(versionCode));
  const launcher = findNodes(m, 'activity').some((a) => findNodes(a, 'category').some((c) => c.attrs.name === 'android.intent.category.LAUNCHER'));
  add('tiene una pantalla que se puede abrir desde el menú', launcher);
  add('trae código ejecutable (classes.dex)', zip.has('classes.dex') && zip.read('classes.dex').toString('latin1', 0, 4) === 'dex\n');
  const target = Number(findNodes(m, 'uses-sdk')[0]?.attrs.targetSdkVersion ?? 0);
  const arsc = zip.entries.get('resources.arsc');
  if (arsc && target >= 30) add('resources.arsc va sin comprimir y alineado', arsc.method === 0 && arsc.dataOffset % 4 === 0);
  if (exp.web !== false && exp.web !== undefined) add('incluye la web (index.html)', zip.names().some((n) => /^assets\/(www|public)\/index\.html$/.test(n)));
  const s = verifyApk(zip.buffer, zip.names());
  const signed = s.schemes.length > 0;
  if (exp.signed !== false) add('la firma es válida', s.verified, s.problem ?? `esquemas ${s.schemes.join('+')}, ${s.subject}`);
  const debug = /Android Debug/.test(s.subject ?? '');
  return {
    appId, versionName, versionCode, architectures: nativeAbis(zip.names(), ''),
    signing: signed ? { state: debug ? 'debug' : 'signed', identity: s.certificateSha256 ?? 'desconocida', scheme: s.schemes.join('+') } : { state: 'unsigned' },
  };
}

function checkAab(zip: ZipReader, exp: Expected, add: Add): Partial<Validation> {
  add('tiene BundleConfig.pb', zip.has('BundleConfig.pb'));
  // El manifiesto de un AAB es protobuf: el identificador aparece como texto UTF-8 dentro del mensaje.
  const man = zip.read('base/manifest/AndroidManifest.xml');
  if (exp.appId) add('el identificador es el esperado', man.includes(Buffer.from(exp.appId, 'utf8')), exp.appId);
  add('trae código ejecutable', zip.names().some((n) => /^base\/dex\/classes\d*\.dex$/.test(n)));
  if (exp.web) add('incluye la web (index.html)', zip.names().some((n) => /^base\/assets\/(www|public)\/index\.html$/.test(n)));
  const sig = zip.names().find((n) => /^META-INF\/[^/]+\.(RSA|EC|DSA)$/.test(n));
  if (exp.signed !== false) add('trae una firma JAR', !!sig, sig ?? 'sin firma');
  return { ...(exp.appId ? { appId: exp.appId } : {}), architectures: nativeAbis(zip.names(), 'base/'), signing: sig ? { state: 'signed', identity: sig, scheme: 'jar' } : { state: 'unsigned' } };
}

function checkIpa(zip: ZipReader, exp: Expected, add: Add): Partial<Validation> {
  const info = zip.names().find((n) => /^Payload\/[^/]+\.app\/Info\.plist$/.test(n));
  if (!add('tiene Payload/<App>.app con Info.plist', !!info)) return {};
  const app = info!.slice(0, -'Info.plist'.length);
  const p = readPlistDict(zip.read(info!));
  const appId = String(p.CFBundleIdentifier ?? '');
  add('el identificador es el esperado', !!appId && (!exp.appId || exp.appId === appId), appId);
  const versionName = String(p.CFBundleShortVersionString ?? '');
  if (exp.versionName) add('la versión es la esperada', versionName === exp.versionName, versionName);
  const exe = app + String(p.CFBundleExecutable ?? '');
  const bin = zip.has(exe) ? zip.read(exe) : Buffer.alloc(0);
  const arm64 = isArm64MachO(bin);
  add('trae un ejecutable arm64 de iOS', arm64, zip.has(exe) ? undefined : 'no está el ejecutable');
  if (exp.web) add('incluye la web (index.html)', zip.names().some((n) => n.startsWith(app) && /(^|\/)(www|public)\/index\.html$/.test(n)));
  const signed = zip.has(`${app}_CodeSignature/CodeResources`);
  const prof = zip.has(`${app}embedded.mobileprovision`) ? readProvisioningProfile(zip.read(`${app}embedded.mobileprovision`)) : undefined;
  if (exp.signed) add('trae firma y perfil de aprovisionamiento', signed && !!prof);
  return {
    appId, versionName, versionCode: Number(p.CFBundleVersion ?? 0), architectures: arm64 ? ['arm64'] : [],
    signing: signed && prof ? { state: 'signed', identity: prof.teamId ?? prof.name, scheme: 'apple' } : { state: 'unsigned' },
  };
}

function isArm64MachO(b: Buffer): boolean {
  if (b.length < 32) return false;
  if (b.readUInt32LE(0) === 0xfeedfacf) return b.readUInt32LE(4) === 0x0100000c;
  if (b.readUInt32BE(0) === 0xcafebabe) {
    for (let i = 0; i < Math.min(b.readUInt32BE(4), 8); i++) if (b.readUInt32BE(8 + i * 20) === 0x0100000c) return true;
  }
  return false;
}
