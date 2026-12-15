// Accessory subset of Roblox's XML v4 / binary v0 data model.
// Layout references: https://dom.rojo.space/binary.html and https://dom.rojo.space/xml.html
// Only the properties below are interpreted. No code, external entities or URLs are loaded.
const fields = new Set(`
  Name AccessoryType AttachmentPoint CFrame Position Rotation Axis SecondaryAxis
  MeshId MeshID MeshContent MeshType MeshSize InitialSize Scale size Size Offset
  TextureId TextureID Texture TextureContent TextureIdContent ColorMap ColorMapContent
  ShirtTemplate ShirtTemplateContent PantsTemplate PantsTemplateContent Graphic GraphicContent
  BodyPart BaseTextureId BaseTextureContent OverlayTextureId OverlayTextureContent
  VertexColor Color Color3 Color3uint8 BrickColor Transparency Face Value
`.trim().split(/\s+/));
const aliases = [
  ['MeshId', 'MeshID', 'MeshContent'], ['TextureId', 'TextureID', 'TextureIdContent'],
  ['Color', 'Color3uint8'], ['Size', 'size'], ['ShirtTemplate', 'ShirtTemplateContent'],
  ['PantsTemplate', 'PantsTemplateContent'], ['Graphic', 'GraphicContent'],
  ['OverlayTextureId', 'OverlayTextureContent'], ['BaseTextureId', 'BaseTextureContent'],
  ['ColorMap', 'ColorMapContent']
];
const decoder = new TextDecoder();
const MAX_INPUT = 16 * 1024 * 1024, MAX_DECODED = 32 * 1024 * 1024, MAX_ITEMS = 8192;
const check = ok => { if (!ok) throw new Error('Modèle Roblox invalide, incomplet ou trop volumineux.'); };
function finite(n) { check(Number.isFinite(n)); return n; }
function makeItem(className, parent = -1) {
  check(className && className.length < 256);
  return { className, parent, props: {} };
}
function normalize({props: p, className}) {
  for (const names of aliases) {
    const empty = k => p[k] == null || p[k] === '' || p[k] === 0 || p[k] === '0';
    const key = names.find(k => !empty(k));
    if (key) for (const k of names) if (empty(k)) p[k] = p[key];
  }
  if (p.TextureContent) {
    if (className === 'Decal' || className === 'Texture') p.Texture ||= p.TextureContent;
    else { p.TextureId ||= p.TextureContent; p.TextureID ||= p.TextureContent; }
  }
}

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    this.offset = 0;
  }
  take(n) {
    const start = this.offset;
    this.offset += n;
    check(this.offset <= this.bytes.length);
    return this.bytes.subarray(start, this.offset);
  }
  byte() { check(this.offset < this.bytes.length); return this.bytes[this.offset++]; }
  word() { this.take(4); return this.view.getUint32(this.offset - 4, true); }
  real() { this.take(4); return finite(this.view.getFloat32(this.offset - 4, true)); }
  text() { const n = this.word(); check(n <= 65536); return decoder.decode(this.take(n)); }

  // The most significant byte of every value appears first, then all next bytes, etc.
  numbers(count, mode = 'uint') {
    const width = mode === 'long' ? 8 : 4;
    const data = this.take(count * width);
    const scratch = new DataView(new ArrayBuffer(width));
    return Array.from({length: count}, (_, i) => {
      for (let b = 0; b < width; b++) scratch.setUint8(b, data[i + b * count]);
      if (mode === 'long') {
        const word = scratch.getBigUint64(0);
        const value = (word >> 1n) ^ -(word & 1n);
        return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
      }
      const n = scratch.getUint32(0);
      if (mode === 'int') return (n >>> 1) ^ -(n & 1);
      if (mode === 'float') {
        scratch.setUint32(0, (n >>> 1) | (n << 31));
        return finite(scratch.getFloat32(0));
      }
      return n;
    });
  }
  refs(n) {
    let last = 0;
    return this.numbers(n, 'int').map(delta => last += delta);
  }
  vectors(n) {
    const x = this.numbers(n, 'float'), y = this.numbers(n, 'float'), z = this.numbers(n, 'float');
    return x.map((v, i) => [v, y[i], z[i]]);
  }
  rotation() {
    const code = this.byte();
    if (!code) return Array.from({length: 9}, () => this.real());
    // Each special CFrame indexes two perpendicular axis directions.
    const axes = [[1,0,0],[0,1,0],[0,0,1],[-1,0,0],[0,-1,0],[0,0,-1]];
    const a = axes[Math.floor((code - 1) / 6)], b = axes[(code - 1) % 6];
    check(a && a.findIndex(Boolean) !== b.findIndex(Boolean));
    return a.flatMap((v, i) => {
      const j = (i + 1) % 3, k = (i + 2) % 3;
      return [v, b[i], a[j] * b[k] - a[k] * b[j] || 0];
    });
  }
  values(n) {
    switch (this.byte()) {
      case 0x01: return Array.from({length:n}, () => this.text());
      case 0x02: return Array.from(this.take(n), Boolean);
      case 0x03: return this.numbers(n, 'int');
      case 0x04: return this.numbers(n, 'float');
      case 0x05: return Array.from({length:n}, () => {
        this.take(8); return finite(this.view.getFloat64(this.offset - 8, true));
      });
      case 0x0b:
      case 0x12: return this.numbers(n);
      case 0x0c:
      case 0x0e: return this.vectors(n);
      case 0x10: {
        const rotations = Array.from({length:n}, () => this.rotation());
        return this.vectors(n).map((xyz,i) => xyz.concat(rotations[i]));
      }
      case 0x1a: {
        const bytes = this.take(3*n);
        return Array.from({length:n}, (_,i) => [bytes[i]/255, bytes[i+n]/255, bytes[i+2*n]/255]);
      }
      case 0x1b: return this.numbers(n, 'long');
      case 0x22: {
        const types = this.numbers(n);
        const uriCount = this.word();
        check(uriCount <= n);
        // Some exporters use a zigzag i32 for the SourceType enum.
        const uriTag = types.includes(1) ? 1 : uriCount ? 2 : 1;
        check(types.filter(t => t === uriTag).length === uriCount);
        return types.map(t => t === uriTag ? this.text() : '');
      }
    }
  }
}

function lz4(bytes, length) {
  const block = new Reader(bytes), out = new Uint8Array(length);
  let at = 0;
  function size(start) {
    if (start !== 15) return start;
    let more;
    do { more = block.byte(); start += more; } while (more === 255);
    return start;
  }
  while (block.offset < bytes.length) {
    const token = block.byte(), literals = size(token >>> 4);
    check(at + literals <= length);
    out.set(block.take(literals), at);
    at += literals;
    if (block.offset === bytes.length) break;
    const distance = block.byte() + block.byte() * 256, count = 4 + size(token & 15);
    check(distance > 0 && distance <= at && at + count <= length);
    for (let end = at + count; at < end; at++) out[at] = out[at - distance];
  }
  check(at === length);
  return out;
}

let zstdReady;
async function decompress(bytes, length) {
  if (bytes[0] !== 0x28 || bytes[1] !== 0xb5 || bytes[2] !== 0x2f || bytes[3] !== 0xfd)
    return lz4(bytes, length);
  zstdReady ??= import('./vendor/zstddec.module.mjs').then(async ({ZSTDDecoder}) => {
    const decoder = new ZSTDDecoder();
    await decoder.init();
    return decoder;
  });
  const result = (await zstdReady).decode(bytes, length);
  check(result.length === length);
  return result;
}

async function binary(bytes) {
  const stream = new Reader(bytes);
  stream.take(8);
  check([137,255,13,10,26,10,0,0].every(b => b === stream.byte()));
  const classCount = stream.word(), total = stream.word();
  check(total <= MAX_ITEMS && classCount <= MAX_ITEMS);
  stream.take(8);
  const items = [], classes = new Map(), index = new Map();
  let decoded = 0, parented = false;
  for (let chunks = 0; chunks < 16384; chunks++) {
    const tag = decoder.decode(stream.take(4)), compressed = stream.word(), size = stream.word();
    stream.take(4);
    check((decoded += size) <= MAX_DECODED);
    const body = stream.take(compressed || size);
    if (!['INST','PROP','PRNT','END\0'].includes(tag)) continue;
    const r = new Reader(compressed ? await decompress(body, size) : body);
    if (tag === 'INST') {
      const id = r.word(), name = r.text();
      r.byte();
      const count = r.word();
      check(!classes.has(id) && items.length + count <= total);
      const group = r.refs(count).map(ref => {
        check(ref >= 0 && !index.has(ref));
        index.set(ref, items.length);
        const item = makeItem(name);
        items.push(item);
        return item;
      });
      classes.set(id, group);
    } else if (tag === 'PROP') {
      const group = classes.get(r.word()), name = r.text();
      if (!fields.has(name) || !group?.length) continue;
      const values = r.values(group.length);
      if (values) group.forEach((item,i) => { item.props[name] = values[i]; });
    } else if (tag === 'PRNT') {
      check(!parented && r.byte() === 0 && r.word() === total);
      const children = r.refs(total), parents = r.refs(total), seen = new Set();
      children.forEach((child,i) => {
        const parent = parents[i];
        check(index.has(child) && !seen.has(child) &&
              (parent === -1 || (parent !== child && index.has(parent))));
        seen.add(child);
        items[index.get(child)].parent = index.get(parent) ?? -1;
      });
      parented = true;
    } else {
      check(items.length === total && classes.size === classCount && parented);
      return items;
    }
  }
  check(false);
}

// Read a limited XML vocabulary with a streaming stack so imports also work in Node.
// CDATA and comments are opaque; DTDs, custom entity definitions and HTML are rejected.
const tags = /<!--[\s\S]*?-->|<\?[^?]*\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[\w:.-]+(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/gy;
const xmlChars = {lt:'<',gt:'>',quot:'"',amp:'&',apos:"'"};
function unescapeXml(text) {
  return text.replace(/&(lt|gt|quot|amp|apos|#\d+|#x[\da-f]+);/gi, (_,name) => {
    if (name[0] !== '#') return xmlChars[name.toLowerCase()];
    const n = name[1] === 'x' ? parseInt(name.slice(2),16) : Number(name.slice(1));
    check(n >= 0 && n <= 0x10ffff);
    return String.fromCodePoint(n);
  });
}
function attribute(tag, name) {
  const m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\'])(.*?)\\1'));
  return m ? unescapeXml(m[2]) : '';
}
function xmlValue({type,text,children}) {
  const parts = keys => keys.map(k => finite(Number(children[k])));
  switch (type) {
    case 'CoordinateFrame':
    case 'CFrame': return parts(['X','Y','Z','R00','R01','R02','R10','R11','R12','R20','R21','R22']);
    case 'Vector3': return parts(['X','Y','Z']);
    case 'Color3':
    case 'Color3uint8': {
      // Older Studio XML stored Color3 as a packed ARGB decimal.
      if ('R' in children) return parts(['R','G','B']);
      const rgb = finite(Number(text)); return [16,8,0].map(shift => ((rgb >>> shift) & 255) / 255);
    }
    case 'Content':
    case 'ContentId': return children.uri ?? children.url ?? text.trim();
    case 'string': return text;
    case 'bool': return text.trim() === 'true';
    case 'int64': return Number.isSafeInteger(Number(text)) ? Number(text) : text.trim();
    case 'float': case 'double': case 'int': case 'token': case 'BrickColor': return finite(Number(text));
  }
}
function xml(text) {
  const items = [], stack = [];
  let started = false, offset = 0;
  function close(type) {
    const el = stack.pop(), parent = stack.at(-1);
    check(el && el.type === type);
    if (el.name) {
      const value = xmlValue(el);
      if (value !== undefined) items[el.item].props[el.name] = value;
    } else if (parent?.name) parent.children[type] = el.text.trim();
  }
  while (offset < text.length) {
    tags.lastIndex = offset;
    const tag = tags.exec(text)?.[0];
    check(tag);
    offset += tag.length;
    const parent = stack.at(-1);
    if (tag.startsWith('<!--') || tag.startsWith('<?')) continue;
    if (tag[0] !== '<' || tag.startsWith('<![CDATA[')) {
      if (!parent) check(!tag.trim());
      else if (parent.capture) {
        parent.text += tag[0] === '<' ? tag.slice(9,-3) : unescapeXml(tag);
        check(parent.text.length <= 65536);
      }
      continue;
    }
    const type = tag.match(/^<\/?([\w:.-]+)/)[1];
    if (tag[1] === '/') { close(type); continue; }
    check(stack.length < 128);
    if (!parent) { check(type === 'roblox' && !started); started = true; }
    const el = {type, item: parent?.item ?? -1, text:'', capture: !!parent?.name};
    if (type === 'Item') {
      check(items.length < MAX_ITEMS && (parent?.type === 'roblox' || parent?.type === 'Item'));
      el.item = items.push(makeItem(attribute(tag,'class'), el.item)) - 1;
    } else if (parent?.type === 'Properties' && el.item >= 0) {
      const name = attribute(tag, 'name');
      if (fields.has(name)) Object.assign(el, {name, capture:true, children:Object.create(null)});
    }
    stack.push(el);
    if (tag.endsWith('/>')) close(type);
  }
  check(started && !stack.length);
  return items;
}

/** Parent is an index in the returned array, or -1. CFrame is XYZ followed by a row-major 3×3. */
export async function readModel(buffer) {
  const bytes = typeof buffer === 'string' ? new TextEncoder().encode(buffer)
    : ArrayBuffer.isView(buffer) ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
  check(bytes.length && bytes.length <= MAX_INPUT);
  const items = decoder.decode(bytes.subarray(0,8)) === '<roblox!' ? await binary(bytes) : xml(decoder.decode(bytes));
  for (const item of items) {
    let p = item.parent, depth = 0;
    while (p !== -1) { check(depth++ < 128); p = items[p].parent; }
    normalize(item);
  }
  return items;
}
