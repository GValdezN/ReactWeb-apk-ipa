type Plist = string | number | boolean | Date | Buffer | Plist[] | { [k: string]: Plist };

/** Lee Info.plist en XML (solo claves de primer nivel de tipo simple) o en formato binario. */
export function readPlistDict(b: Buffer): Record<string, unknown> {
  if (b.toString('latin1', 0, 8) === 'bplist00') return readBinary(b) as Record<string, unknown>;
  const xml = b.toString('utf8');
  if (!xml.includes('<plist')) throw new Error('Info.plist no se puede leer');
  const out: Record<string, unknown> = {};
  const un = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  let depth = 0;
  let key: string | null = null;
  for (const m of xml.matchAll(/<(\/?)(dict|array)\s*>|<key>([^<]*)<\/key>|<(string|integer|real|date|data)>([^<]*)<\/\4>|<(true|false)\s*\/>/g)) {
    if (m[2]) { depth += m[1] ? -1 : 1; if (depth === 1) key = null; continue; }
    if (depth !== 1) continue;
    if (m[3] !== undefined) { key = un(m[3]); continue; }
    if (key === null) continue;
    out[key] = m[6] ? m[6] === 'true' : m[4] === 'integer' || m[4] === 'real' ? Number(m[5]) : un(m[5] ?? '');
    key = null;
  }
  return out;
}

function readBinary(b: Buffer): Plist {
  const t = b.length - 32;
  const offSize = b.readUInt8(t + 6);
  const refSize = b.readUInt8(t + 7);
  const top = Number(b.readBigUInt64BE(t + 16));
  const table = Number(b.readBigUInt64BE(t + 24));
  const uint = (p: number, n: number): number => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b.readUInt8(p + i); return v; };
  const obj = (i: number, depth: number): Plist => {
    if (depth > 64) throw new Error('Info.plist dañado');
    let p = uint(table + i * offSize, offSize);
    const m = b.readUInt8(p++);
    const kind = m >> 4;
    let n = m & 15;
    if (kind === 0) return n === 9;
    if (kind === 1) { const len = 1 << n; return len === 8 ? Number(b.readBigInt64BE(p)) : uint(p, len); }
    if (kind === 2) return n === 2 ? b.readFloatBE(p) : b.readDoubleBE(p);
    if (kind === 3) return new Date(Date.UTC(2001, 0, 1) + b.readDoubleBE(p) * 1000);
    if (n === 15) { const len = 1 << (b.readUInt8(p) & 15); n = uint(p + 1, len); p += 1 + len; }
    if (kind === 4) return b.subarray(p, p + n);
    if (kind === 5) return b.toString('latin1', p, p + n);
    if (kind === 6) return Buffer.from(b.subarray(p, p + n * 2)).swap16().toString('utf16le');
    const ref = (k: number): Plist => obj(uint(p + k * refSize, refSize), depth + 1);
    if (kind === 10 || kind === 12) return Array.from({ length: n }, (_, k) => ref(k));
    if (kind === 13) return Object.fromEntries(Array.from({ length: n }, (_, k) => [String(ref(k)), ref(n + k)]));
    throw new Error('Info.plist usa un tipo desconocido');
  };
  return obj(top, 0);
}
