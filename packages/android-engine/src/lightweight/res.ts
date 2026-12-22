/**
 * Codificadores de AndroidManifest.xml binario y resources.arsc.
 * Escritos a partir de las estructuras públicas de AOSP (ResourceTypes.h, Apache-2.0).
 */
const u16 = (n: number): Buffer => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

function chunk(type: number, header: Buffer, body: Buffer): Buffer {
  return Buffer.concat([u16(type), u16(8 + header.length), u32(8 + header.length + body.length), header, body]);
}

class StringPool {
  readonly #index = new Map<string, number>();
  add(s: string): number {
    const i = this.#index.get(s);
    if (i !== undefined) return i;
    this.#index.set(s, this.#index.size);
    return this.#index.size - 1;
  }
  encode(): Buffer {
    const data: Buffer[] = [];
    const offsets: Buffer[] = [];
    let at = 0;
    for (const s of this.#index.keys()) {
      // Longitud en unidades UTF-16: así los emojis (pares sustitutos) quedan bien.
      if (s.length > 0x7fff) throw new Error('Texto demasiado largo para un recurso de Android');
      const b = Buffer.concat([u16(s.length), Buffer.from(s, 'utf16le'), u16(0)]);
      offsets.push(u32(at));
      data.push(b);
      at += b.length;
    }
    if (at % 4) data.push(Buffer.alloc(4 - (at % 4)));
    const n = offsets.length;
    return chunk(0x0001, Buffer.concat([u32(n), u32(0), u32(0), u32(28 + n * 4), u32(0)]), Buffer.concat([...offsets, ...data]));
  }
}

/** Identificadores públicos de android.R.attr usados aquí. */
const ATTR = {
  theme: 0x01010000, label: 0x01010001, icon: 0x01010002, name: 0x01010003, debuggable: 0x0101000f, exported: 0x01010010,
  launchMode: 0x0101001d, configChanges: 0x0101001f, minSdkVersion: 0x0101020c, versionCode: 0x0101021b, versionName: 0x0101021c,
  windowSoftInputMode: 0x0101022b, targetSdkVersion: 0x01010270, allowBackup: 0x01010280, required: 0x0101028e, hardwareAccelerated: 0x010102d3,
  supportsRtl: 0x010103af, usesCleartextTraffic: 0x010104ec,
} as const;
type AttrName = keyof typeof ATTR;

export type AttrValue = string | number | boolean | { ref: number } | { flags: number };
export interface Element { tag: string; attrs?: Partial<Record<AttrName, AttrValue>>; plain?: Record<string, string>; children?: Element[] }

const NS = 'http://schemas.android.com/apk/res/android';

export function encodeXml(root: Element): Buffer {
  const pool = new StringPool();
  // Android exige que los nombres con identificador ocupen el inicio de la tabla, y los atributos vayan en orden ascendente.
  const used = new Set<AttrName>();
  const scan = (e: Element): void => { for (const k of Object.keys(e.attrs ?? {})) used.add(k as AttrName); e.children?.forEach(scan); };
  scan(root);
  const names = [...used].sort((a, b) => ATTR[a] - ATTR[b]);
  names.forEach((n) => pool.add(n));
  const resourceMap = chunk(0x0180, Buffer.alloc(0), Buffer.concat(names.map((n) => u32(ATTR[n]))));
  const none = 0xffffffff;
  const node = (type: number, body: Buffer): Buffer => chunk(type, Buffer.concat([u32(1), u32(none)]), body);
  const out: Buffer[] = [];
  const nsBody = Buffer.concat([u32(pool.add('android')), u32(pool.add(NS))]);
  out.push(node(0x0100, nsBody));
  const typed = (v: AttrValue): { raw: number; type: number; data: number } => {
    if (typeof v === 'string') { const i = pool.add(v); return { raw: i, type: 0x03, data: i }; }
    if (typeof v === 'number') return { raw: none, type: 0x10, data: v };
    if (typeof v === 'boolean') return { raw: none, type: 0x12, data: v ? none : 0 };
    return 'ref' in v ? { raw: none, type: 0x01, data: v.ref } : { raw: none, type: 0x11, data: v.flags };
  };
  const visit = (e: Element): void => {
    const list: Buffer[] = [];
    const push = (ns: number, name: string, v: AttrValue): void => {
      const t = typed(v);
      list.push(Buffer.concat([u32(ns), u32(pool.add(name)), u32(t.raw), u16(8), Buffer.from([0, t.type]), u32(t.data)]));
    };
    for (const k of (Object.keys(e.attrs ?? {}) as AttrName[]).sort((a, b) => ATTR[a] - ATTR[b])) push(pool.add(NS), k, e.attrs![k]!);
    for (const [k, v] of Object.entries(e.plain ?? {})) push(none, k, v);
    const tag = u32(pool.add(e.tag));
    out.push(node(0x0102, Buffer.concat([u32(none), tag, u16(20), u16(20), u16(list.length), u16(0), u16(0), u16(0), ...list])));
    e.children?.forEach(visit);
    out.push(node(0x0103, Buffer.concat([u32(none), tag])));
  };
  visit(root);
  out.push(node(0x0101, nsBody));
  return chunk(0x0003, Buffer.alloc(0), Buffer.concat([pool.encode(), resourceMap, ...out]));
}

export const ICON_PATH = 'res/mipmap-xxxhdpi-v4/ic_launcher.png';
export const ICON_ID = 0x7f010000;

/** Tabla con un único recurso: @mipmap/ic_launcher en densidad xxxhdpi (Android lo escala al resto). */
export function encodeResources(packageName: string): Buffer {
  if (packageName.length > 127) throw new Error('El identificador de la app es demasiado largo');
  const values = new StringPool();
  const types = new StringPool();
  const keys = new StringPool();
  const file = values.add(ICON_PATH);
  types.add('mipmap');
  const key = keys.add('ic_launcher');
  const typePool = types.encode();
  const keyPool = keys.encode();
  const DENSITY = 0x0100;
  const spec = chunk(0x0202, Buffer.concat([Buffer.from([1, 0]), u16(0), u32(1)]), u32(DENSITY));
  const config = Buffer.alloc(64);
  config.writeUInt32LE(64, 0);
  config.writeUInt16LE(640, 14);
  config.writeUInt16LE(4, 24);
  const entry = Buffer.concat([u16(8), u16(0), u32(key), u16(8), Buffer.from([0, 0x03]), u32(file)]);
  const type = chunk(0x0201, Buffer.concat([Buffer.from([1, 0]), u16(0), u32(1), u32(84 + 4), config]), Buffer.concat([u32(0), entry]));
  const name = Buffer.alloc(256);
  name.write(packageName, 'utf16le');
  const header = 288;
  const pkg = chunk(0x0200, Buffer.concat([u32(0x7f), name, u32(header), u32(1), u32(header + typePool.length), u32(1), u32(0)]), Buffer.concat([typePool, keyPool, spec, type]));
  return chunk(0x0002, u32(1), Buffer.concat([values.encode(), pkg]));
}
