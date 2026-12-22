/** Lector mínimo del XML binario de Android (AndroidManifest.xml dentro de un APK). */
export interface XmlNode { name: string; attrs: Record<string, string | number | boolean>; children: XmlNode[] }

export function readAxml(b: Buffer): XmlNode {
  if (b.readUInt16LE(0) !== 0x0003) throw new Error('AndroidManifest.xml no es XML binario');
  let strings: string[] = [];
  const root: XmlNode = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (let p = b.readUInt16LE(2); p + 8 <= b.length;) {
    const type = b.readUInt16LE(p);
    const header = b.readUInt16LE(p + 2);
    const size = b.readUInt32LE(p + 4);
    if (size < 8) throw new Error('Bloque de XML binario dañado');
    if (type === 0x0001) strings = readPool(b.subarray(p, p + size));
    if (type === 0x0102) {
      const e = p + header;
      const node: XmlNode = { name: strings[b.readUInt32LE(e + 4)] ?? '', attrs: {}, children: [] };
      const start = e + b.readUInt16LE(e + 8);
      const step = b.readUInt16LE(e + 10);
      for (let i = 0; i < b.readUInt16LE(e + 12); i++) {
        const a = start + i * step;
        const t = b.readUInt8(a + 15);
        const d = b.readUInt32LE(a + 16);
        node.attrs[strings[b.readUInt32LE(a + 4)] ?? '?'] = t === 0x03 ? strings[d] ?? '' : t === 0x12 ? d !== 0 : t === 0x01 ? `@0x${d.toString(16)}` : d;
      }
      stack.at(-1)!.children.push(node);
      stack.push(node);
    }
    if (type === 0x0103) stack.pop();
    p += size;
  }
  const first = root.children[0];
  if (!first) throw new Error('AndroidManifest.xml está vacío');
  return first;
}

function readPool(b: Buffer): string[] {
  const count = b.readUInt32LE(8);
  const utf8 = (b.readUInt32LE(16) & 0x100) !== 0;
  const base = b.readUInt32LE(20);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let p = base + b.readUInt32LE(28 + i * 4);
    if (utf8) {
      if (b.readUInt8(p++) & 0x80) p++;
      let n = b.readUInt8(p++);
      if (n & 0x80) n = ((n & 0x7f) << 8) | b.readUInt8(p++);
      out.push(b.toString('utf8', p, p + n));
    } else {
      let n = b.readUInt16LE(p); p += 2;
      if (n & 0x8000) { n = ((n & 0x7fff) << 16) | b.readUInt16LE(p); p += 2; }
      out.push(b.toString('utf16le', p, p + n * 2));
    }
  }
  return out;
}

export function findNodes(n: XmlNode, name: string): XmlNode[] {
  return [...(n.name === name ? [n] : []), ...n.children.flatMap((c) => findNodes(c, name))];
}
