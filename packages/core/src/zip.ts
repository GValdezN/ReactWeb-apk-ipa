import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export interface ZipInput {
  name: string;
  data: Uint8Array;
  /** Sin comprimir (obligatorio para resources.arsc desde Android 11). */
  store?: boolean;
  mode?: number;
}
export interface ZipEntry { name: string; method: number; size: number; compressedSize: number; dataOffset: number; crc: number; mode: number }

const DOS_DATE = ((1980 - 1980) << 9) | (1 << 5) | 1; // fecha fija: compilaciones reproducibles

/** Escribe un ZIP determinista; las entradas sin comprimir quedan alineadas a 4 bytes, como hace zipalign. */
export function writeZip(entries: ZipInput[], alignment = 4): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (const e of entries) {
    if (seen.has(e.name)) throw new Error(`Entrada ZIP duplicada: ${e.name}`);
    seen.add(e.name);
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.from(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    let body: Buffer = raw;
    let method = 0;
    if (!e.store && raw.length > 0) {
      const z = deflateRawSync(raw, { level: 9 });
      if (z.length < raw.length) { body = z; method = 8; }
    }
    const crc = crc32(raw) >>> 0;
    const pad = method === 0 ? (alignment - ((offset + 30 + name.length) % alignment)) % alignment : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(pad, 28);
    parts.push(local, name, Buffer.alloc(pad), body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt16LE(0, 12);
    c.writeUInt16LE(DOS_DATE, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE((((e.mode ?? 0o100644) << 16) >>> 0), 38);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + pad + body.length;
  }
  if (entries.length > 0xfffe || offset > 0xfffffffe) throw new Error('El paquete supera los límites de ZIP sin ZIP64');
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

export function findEocd(buf: Buffer): number {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) return i;
  }
  throw new Error('No es un archivo ZIP válido (falta el directorio final)');
}

export class ZipReader {
  readonly entries = new Map<string, ZipEntry>();
  readonly buffer: Buffer;
  constructor(buffer: Buffer) {
    this.buffer = buffer;
    const end = findEocd(buffer);
    const count = buffer.readUInt16LE(end + 10);
    let p = buffer.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
      if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error('Directorio central de ZIP dañado');
      const nameLen = buffer.readUInt16LE(p + 28);
      const name = buffer.toString('utf8', p + 46, p + 46 + nameLen);
      const lho = buffer.readUInt32LE(p + 42);
      const dataOffset = lho + 30 + buffer.readUInt16LE(lho + 26) + buffer.readUInt16LE(lho + 28);
      this.entries.set(name, {
        name,
        method: buffer.readUInt16LE(p + 10),
        crc: buffer.readUInt32LE(p + 16),
        compressedSize: buffer.readUInt32LE(p + 20),
        size: buffer.readUInt32LE(p + 24),
        dataOffset,
        mode: buffer.readUInt32LE(p + 38) >>> 16,
      });
      p += 46 + nameLen + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32);
    }
  }
  names(): string[] { return [...this.entries.keys()]; }
  has(name: string): boolean { return this.entries.has(name); }
  read(name: string): Buffer {
    const e = this.entries.get(name);
    if (!e) throw new Error(`No está en el paquete: ${name}`);
    const body = this.buffer.subarray(e.dataOffset, e.dataOffset + e.compressedSize);
    const data = e.method === 0 ? Buffer.from(body) : inflateRawSync(body);
    if (data.length !== e.size || (crc32(data) >>> 0) !== e.crc) throw new Error(`Entrada dañada: ${name}`);
    return data;
  }
}
