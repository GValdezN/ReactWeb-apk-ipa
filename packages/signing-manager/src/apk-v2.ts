/**
 * APK Signature Scheme v2, escrito a partir de la especificación pública de Android:
 * https://source.android.com/docs/security/features/apksigning/v2
 */
import { createHash, createPublicKey, createSign, createVerify, X509Certificate } from 'node:crypto';
import { findEocd } from '@universal-mobile/core';

const MAGIC = 'APK Sig Block 42';
const V2_ID = 0x7109871a;
const V3_ID = 0xf05368c0;
const RSA_PKCS1_SHA256 = 0x0103;
const CHUNK = 1 << 20;

const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64 = (n: number): Buffer => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const prefixed = (...parts: Buffer[]): Buffer => { const b = Buffer.concat(parts); return Buffer.concat([u32(b.length), b]); };

interface Layout { cdOffset: number; eocdOffset: number; blockStart: number }

function layout(apk: Buffer): Layout {
  const eocdOffset = findEocd(apk);
  const cdOffset = apk.readUInt32LE(eocdOffset + 16);
  let blockStart = cdOffset;
  if (cdOffset >= 32 && apk.toString('latin1', cdOffset - 16, cdOffset) === MAGIC) {
    blockStart = cdOffset - Number(apk.readBigUInt64LE(cdOffset - 24)) - 8;
  }
  return { cdOffset, eocdOffset, blockStart };
}

function contentDigest(apk: Buffer, l: Layout): Buffer {
  const eocd = Buffer.from(apk.subarray(l.eocdOffset));
  eocd.writeUInt32LE(l.blockStart, 16); // el resumen se calcula como si el directorio empezara donde va el bloque
  const chunks: Buffer[] = [];
  for (const section of [apk.subarray(0, l.blockStart), apk.subarray(l.cdOffset, l.eocdOffset), eocd]) {
    for (let p = 0; p < section.length; p += CHUNK) {
      const c = section.subarray(p, p + CHUNK);
      chunks.push(createHash('sha256').update(Buffer.from([0xa5])).update(u32(c.length)).update(c).digest());
    }
  }
  return createHash('sha256').update(Buffer.from([0x5a])).update(u32(chunks.length)).update(Buffer.concat(chunks)).digest();
}

/** Firma un APK ya alineado. Si traía un bloque de firma anterior, lo reemplaza. */
export function signApkV2(apk: Buffer, key: { privateKeyPem: string; certificates: Buffer[] }): Buffer {
  const l = layout(apk);
  const digest = contentDigest(apk, l);
  const signedData = Buffer.concat([
    prefixed(prefixed(u32(RSA_PKCS1_SHA256), prefixed(digest))),
    prefixed(...key.certificates.map((c) => prefixed(c))),
    prefixed(),
  ]);
  const signature = createSign('RSA-SHA256').update(signedData).sign(key.privateKeyPem);
  const spki = createPublicKey(key.privateKeyPem).export({ type: 'spki', format: 'der' });
  const signer = prefixed(
    prefixed(signedData),
    prefixed(prefixed(u32(RSA_PKCS1_SHA256), prefixed(signature))),
    prefixed(spki),
  );
  const value = prefixed(signer);
  const pair = Buffer.concat([u64(value.length + 4), u32(V2_ID), value]);
  const size = pair.length + 24;
  const block = Buffer.concat([u64(size), pair, u64(size), Buffer.from(MAGIC, 'latin1')]);
  const eocd = Buffer.from(apk.subarray(l.eocdOffset));
  eocd.writeUInt32LE(l.blockStart + block.length, 16);
  return Buffer.concat([apk.subarray(0, l.blockStart), block, apk.subarray(l.cdOffset, l.eocdOffset), eocd]);
}

class Cursor {
  #p = 0;
  readonly buf: Buffer;
  constructor(buf: Buffer) { this.buf = buf; }
  get done(): boolean { return this.#p >= this.buf.length; }
  int(): number { const v = this.buf.readUInt32LE(this.#p); this.#p += 4; return v; }
  chunk(): Buffer {
    const n = this.int();
    if (this.#p + n > this.buf.length) throw new Error('Bloque de firma dañado');
    const b = this.buf.subarray(this.#p, this.#p + n);
    this.#p += n;
    return b;
  }
}

export interface ApkSignature { schemes: ('v1' | 'v2' | 'v3')[]; verified: boolean; certificateSha256?: string; subject?: string; problem?: string }

/** Comprueba la firma v2: integridad del contenido, firma y que la clave corresponda al certificado. */
export function verifyApk(apk: Buffer, entryNames: string[]): ApkSignature {
  const schemes: ApkSignature['schemes'] = [];
  if (entryNames.some((n) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/.test(n))) schemes.push('v1');
  const l = layout(apk);
  if (l.blockStart === l.cdOffset) return { schemes, verified: false, problem: schemes.length ? 'solo tiene firma v1 y esta CLI no la verifica' : 'sin firma' };
  let v2: Buffer | undefined;
  for (let p = l.blockStart + 8; p < l.cdOffset - 24;) {
    const len = Number(apk.readBigUInt64LE(p));
    const id = apk.readUInt32LE(p + 8);
    if (id === V2_ID) { v2 = apk.subarray(p + 12, p + 8 + len); schemes.push('v2'); }
    if (id === V3_ID) schemes.push('v3');
    p += 8 + len;
  }
  if (!v2) return { schemes, verified: false, problem: 'no tiene bloque de firma v2' };
  try {
    const signer = new Cursor(new Cursor(new Cursor(v2).chunk()).chunk());
    const signedData = signer.chunk();
    const signatures = new Cursor(signer.chunk());
    const spki = signer.chunk();
    const sd = new Cursor(signedData);
    const digests = new Cursor(sd.chunk());
    const certDer = new Cursor(sd.chunk()).chunk();
    const cert = new X509Certificate(certDer);
    const info = { certificateSha256: createHash('sha256').update(certDer).digest('hex'), subject: cert.subject.replace(/\n/g, ', ') };
    let sig: Buffer | undefined;
    while (!signatures.done) { const c = new Cursor(signatures.chunk()); if (c.int() === RSA_PKCS1_SHA256) sig = c.chunk(); }
    let digest: Buffer | undefined;
    while (!digests.done) { const c = new Cursor(digests.chunk()); if (c.int() === RSA_PKCS1_SHA256) digest = c.chunk(); }
    if (!sig || !digest) return { schemes, verified: false, ...info, problem: 'usa un algoritmo de firma que esta CLI no verifica' };
    if (!cert.publicKey.export({ type: 'spki', format: 'der' }).equals(spki)) return { schemes, verified: false, ...info, problem: 'la clave no corresponde al certificado' };
    if (!createVerify('RSA-SHA256').update(signedData).verify(cert.publicKey, sig)) return { schemes, verified: false, ...info, problem: 'la firma no es válida' };
    if (!digest.equals(contentDigest(apk, l))) return { schemes, verified: false, ...info, problem: 'el contenido cambió después de firmar' };
    return { schemes, verified: true, ...info };
  } catch (e) {
    return { schemes, verified: false, problem: (e as Error).message };
  }
}
