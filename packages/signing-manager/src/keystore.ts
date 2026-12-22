import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import forge from 'node-forge';
import { MobileError, type MobileConfig, type ToolContext } from '@universal-mobile/core';

export interface SigningKey {
  alias: string;
  privateKeyPem: string;
  /** Cadena de certificados en DER; el primero es el del firmante. */
  certificates: Buffer[];
  sha256: string;
  subject: string;
  debug: boolean;
  /** Presente cuando otra herramienta (jarsigner) necesita el archivo. */
  file: string;
  storePasswordEnv?: string;
}

const DEBUG_PASSWORD = 'android'; // valor público y convencional de las claves de depuración de Android

export function createKeystore(file: string, opts: { password: string; commonName: string; alias?: string; years?: number }): void {
  if (existsSync(file)) throw new MobileError('KEYSTORE_EXISTS', `Ya existe ${file}. No se reemplaza: perder esa clave impide actualizar la app.`);
  if (opts.password.length < 6) throw new MobileError('KEYSTORE_PASSWORD', 'La contraseña del almacén debe tener al menos 6 caracteres.');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const key = forge.pki.privateKeyFromPem(privateKey.export({ type: 'pkcs1', format: 'pem' }) as string);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(publicKey.export({ type: 'spki', format: 'pem' }) as string);
  cert.serialNumber = `00${randomBytes(15).toString('hex')}`;
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + (opts.years ?? 30));
  const dn = [{ name: 'commonName', value: opts.commonName }];
  cert.setSubject(dn);
  cert.setIssuer(dn);
  cert.sign(key, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(key, [cert], opts.password, { algorithm: 'aes256', friendlyName: opts.alias ?? 'upload', generateLocalKeyId: true, count: 10_000 });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'), { mode: 0o600, flag: 'wx' });
}

export function loadKeystore(file: string, password: string, alias?: string): Omit<SigningKey, 'debug' | 'file'> {
  if (!existsSync(file)) throw new MobileError('KEYSTORE_MISSING', `No existe el almacén de claves ${file}.`);
  const data = readFileSync(file);
  if (data.length > 4 && data.readUInt32BE(0) === 0xfeedfeed) {
    throw new MobileError('KEYSTORE_JKS', 'El almacén usa el formato JKS antiguo.', `Conviértelo a PKCS#12: keytool -importkeystore -srckeystore "${file}" -destkeystore nuevo.p12 -deststoretype pkcs12`);
  }
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(data.toString('binary'))), password);
  } catch (e) {
    throw new MobileError('KEYSTORE_OPEN', `No se pudo abrir ${file}: contraseña incorrecta o archivo dañado.`, (e as Error).message);
  }
  const bagType = forge.pki.oids.pkcs8ShroudedKeyBag as string;
  const plainType = forge.pki.oids.keyBag as string;
  const certType = forge.pki.oids.certBag as string;
  const keys = [...(p12.getBags({ bagType })[bagType] ?? []), ...(p12.getBags({ bagType: plainType })[plainType] ?? [])];
  const nameOf = (b: forge.pkcs12.Bag): string => String((b.attributes as { friendlyName?: string[] }).friendlyName?.[0] ?? '');
  const bag = alias ? keys.find((k) => nameOf(k).toLowerCase() === alias.toLowerCase()) : keys[0];
  if (!bag?.key) {
    throw new MobileError('KEYSTORE_ALIAS', alias ? `El almacén no tiene la clave "${alias}". Tiene: ${keys.map(nameOf).join(', ') || 'ninguna'}.` : 'El almacén no tiene ninguna clave privada RSA.');
  }
  const privateKey = bag.key as forge.pki.rsa.PrivateKey;
  const certs = (p12.getBags({ bagType: certType })[certType] ?? []).map((b) => b.cert).filter((c): c is forge.pki.Certificate => !!c);
  const own = certs.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n.equals(privateKey.n));
  if (!own) throw new MobileError('KEYSTORE_CERT', 'El almacén no trae el certificado que corresponde a la clave.');
  const chain = [own];
  for (let c = own; !c.isIssuer(c);) {
    const next = certs.find((x) => x !== c && c.isIssuer(x));
    if (!next || chain.includes(next)) break;
    chain.push(next);
    c = next;
  }
  const ders = chain.map((c) => Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes(), 'binary'));
  return {
    alias: nameOf(bag) || alias || 'key',
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
    certificates: ders,
    sha256: createHash('sha256').update(ders[0]!).digest('hex'),
    subject: own.subject.attributes.map((a) => `${a.shortName ?? a.name}=${a.value}`).join(', '),
  };
}

export function debugKeystorePath(env: Record<string, string | undefined> = process.env): string {
  return join(env.UNIVERSAL_MOBILE_HOME ?? join(homedir(), '.universal-mobile'), 'debug.p12');
}

/** Clave de depuración propia de este equipo. Se crea una sola vez para poder actualizar la app instalada. */
export function debugKey(env?: Record<string, string | undefined>): SigningKey {
  const file = debugKeystorePath(env);
  if (!existsSync(file)) createKeystore(file, { password: DEBUG_PASSWORD, commonName: 'Android Debug', alias: 'androiddebugkey' });
  return { ...loadKeystore(file, DEBUG_PASSWORD), debug: true, file };
}

export async function resolveAndroidKey(ctx: ToolContext, config: MobileConfig, mode: 'debug' | 'release'): Promise<SigningKey> {
  if (mode === 'debug') return debugKey(ctx.env);
  const s = config.android.signing;
  if (!s) {
    throw new MobileError('SIGNING_MISSING', 'Una versión release necesita tu clave de firma y no hay android.signing en mobile.config.json.', 'Crea una con "mobile init --android-keystore ruta/fuera/del/repo/upload.p12".');
  }
  const password = ctx.env[s.storePasswordEnv];
  if (!password) throw new MobileError('SIGNING_PASSWORD', `Falta la variable de entorno ${s.storePasswordEnv} con la contraseña del almacén.`);
  ctx.redactor.add(password);
  if (s.keyPasswordEnv && ctx.env[s.keyPasswordEnv]) ctx.redactor.add(ctx.env[s.keyPasswordEnv]);
  const file = isAbsolute(s.keystore) ? s.keystore : resolve(ctx.projectDir, s.keystore);
  const tracked = await gitWouldTrack(ctx, file);
  if (tracked) throw new MobileError('KEYSTORE_IN_GIT', `Git no ignora ${s.keystore}: la clave privada podría terminar en el repositorio.`, 'Muévela fuera del proyecto o agrégala a .gitignore.');
  return { ...loadKeystore(file, password, s.alias), debug: false, file, storePasswordEnv: s.storePasswordEnv };
}

/** true si el archivo está dentro de un repositorio Git y no está ignorado. */
export async function gitWouldTrack(ctx: ToolContext, file: string): Promise<boolean> {
  if (!ctx.runner.which('git') || !existsSync(file)) return false;
  const cwd = dirname(file);
  const inside = await ctx.runner.run('git', ['rev-parse', '--is-inside-work-tree'], { cwd });
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return false;
  const ignored = await ctx.runner.run('git', ['check-ignore', '-q', '--', file], { cwd });
  return ignored.code === 1;
}
