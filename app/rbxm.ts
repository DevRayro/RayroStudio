// Read only the appearance fields of Roblox models. Scripts and other instance data are discarded.
// Binary structure: https://dom.rojo.space/binary.html
import { decompress } from 'fzstd'
import { SaxesParser } from 'saxes'
import { isId } from '../shared/model'
type Prop = number | string | number[]
export type Node = { id: number; parent: number; kind: string; props: Record<string, Prop> }
const decoder = new TextDecoder()
const keep = new Set([
  'Name',
  'Torso',
  'ShirtTemplate',
  'PantsTemplate',
  'Graphic',
  'Texture',
  'TextureID',
  'TextureId',
  'TextureContent',
  'MeshId',
  'MeshID',
  'MeshContent',
  'GraphicContent',
  'ShirtTemplateContent',
  'PantsTemplateContent',
  'CFrame',
  'AttachmentPoint',
  'Orientation',
  'Grip',
  'InitialSize',
  'MeshSize',
  'Position',
  'Scale',
  'Offset',
  'VertexColor',
  'Size',
  'size',
  'Color',
  'Color3uint8',
  'Transparency',
  'AlphaMode',
  'BaseTextureContent',
  'OverlayTextureContent',
  'BaseTextureId',
  'OverlayTextureId',
  'ColorMapContent',
  'ColorMap',
  'NormalMapContent',
  'NormalMap',
  'RoughnessMapContent',
  'RoughnessMap',
  'MetalnessMapContent',
  'MetalnessMap',
  'EmissiveMaskContent',
  'EmissiveMask',
  'CageMeshContent',
  'CageMeshId',
  'ReferenceMeshContent',
  'ReferenceMeshId',
  'CageOrigin',
  'ReferenceOrigin',
  'BindOffset',
  'BodyPart',
])
function valid(condition: unknown): asserts condition {
  if (!condition) throw Error('Roblox model unreadable or too complex.')
}
export function contentId(raw: unknown) {
  if (typeof raw === 'number' && isId(String(raw))) return String(raw)
  if (typeof raw !== 'string') return ''
  const match = raw.trim().match(/^(?:rbxassetid:\/\/)?(\d+)$/i)
  if (match) return isId(match[1]) ? match[1] : ''
  try {
    const url = new URL(raw)
    if (!/^https?:$/.test(url.protocol) || !/(^|\.)roblox\.com$/i.test(url.hostname)) return ''
    const id = url.searchParams.get('id') || url.pathname.match(/\/(?:catalog|library|assetId)\/(\d+)/)?.[1]
    return isId(id) ? id : ''
  } catch {
    return ''
  }
}

class Reader {
  pos = 0
  view: DataView
  constructor(public bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  take(length: number) {
    const from = this.pos
    valid(Number.isSafeInteger(length) && length >= 0 && (this.pos += length) <= this.bytes.length)
    return this.bytes.subarray(from, this.pos)
  }
  byte() {
    valid(this.pos < this.bytes.length)
    return this.bytes[this.pos++]
  }
  u32() {
    const n = this.view.getUint32(this.pos, true)
    this.pos += 4
    return n
  }
  str() {
    return decoder.decode(this.take(this.u32()))
  }
  words(n: number) {
    valid(n >= 0 && n <= 2500)
    const b = this.take(4 * n)
    return Array.from(
      { length: n },
      (_, i) => (b[i] * 0x1000000 + (b[i + n] << 16) + (b[i + 2 * n] << 8) + b[i + 3 * n]) >>> 0,
    )
  }
  signed(n: number) {
    return this.words(n).map((v) => (v >>> 1) ^ -(v & 1))
  }
  refs(n: number) {
    let id = 0
    return this.signed(n).map((delta) => (id += delta))
  }
  floats(n: number) {
    const data = new DataView(new ArrayBuffer(4))
    return this.words(n).map((v) => {
      data.setUint32(0, (v >>> 1) | (v << 31))
      return data.getFloat32(0)
    })
  }
  vectors(n: number) {
    const xs = this.floats(n),
      ys = this.floats(n),
      zs = this.floats(n)
    return xs.map((x, i) => [x, ys[i], zs[i]])
  }
  rotation() {
    const id = this.byte()
    if (id === 0) {
      const offset = this.pos
      this.take(36)
      return Array.from({ length: 9 }, (_, i) => this.view.getFloat32(offset + 4 * i, true))
    }
    const axes = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [-1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ]
    const x = axes[Math.floor((id - 1) / 6)],
      y = axes[(id - 1) % 6]
    valid(x && y && x.some((v, i) => Math.abs(v) !== Math.abs(y[i])))
    // Column 3 of a rotation matrix is the right-handed cross product.
    return [0, 1, 2].flatMap((i) => [
      x[i],
      y[i],
      x[(i + 1) % 3] * y[(i + 2) % 3] - x[(i + 2) % 3] * y[(i + 1) % 3],
    ])
  }
  values(n: number, type: number): Prop[] {
    switch (type) {
      case 1:
        return Array.from({ length: n }, () => this.str())
      case 3:
        return this.signed(n)
      case 4:
        return this.floats(n)
      case 12:
      case 14:
        return this.vectors(n)
      case 16: {
        const rotations = Array.from({ length: n }, () => this.rotation())
        return this.vectors(n).map((v, i) => [...v, ...rotations[i]])
      }
      case 18:
        return this.words(n)
      case 19:
        return this.refs(n)
      case 26: {
        const b = this.take(n * 3)
        return Array.from({ length: n }, (_, i) => [b[i] / 255, b[n + i] / 255, b[n * 2 + i] / 255])
      }
      case 27: {
        const b = this.take(n * 8)
        return Array.from({ length: n }, (_, i) => {
          let value = 0n
          for (let k = 0; k < 8; k++) value = (value << 8n) + BigInt(b[k * n + i])
          return String((value >> 1n) ^ -(value & 1n))
        })
      }
      case 34: {
        // Studio uses signed interleaved integers for Content.SourceTypes.
        // Some exporters use plain enum words. A plain 1 is unambiguous.
        const words = this.words(n)
        const sources = words.includes(1) ? words : words.map((v) => (v >>> 1) ^ -(v & 1))
        const count = this.u32()
        valid(count <= n && sources.filter((type) => type === 1).length === count)
        const uris = Array.from({ length: count }, () => this.str())
        let index = 0
        return sources.map((type) => (type === 1 ? uris[index++] || '' : ''))
      }
      default:
        return []
    }
  }
}

function lz4(bytes: Uint8Array, expected: number) {
  const read = new Reader(bytes)
  const out = new Uint8Array(expected)
  let written = 0
  function length(n: number) {
    if (n === 15) {
      let extra = 0
      do {
        extra = read.byte()
        n += extra
      } while (extra === 255)
    }
    return n
  }
  while (read.pos < bytes.length) {
    const token = read.byte()
    const size = length(token >> 4)
    valid(written + size <= expected)
    out.set(read.take(size), written)
    written += size
    if (read.pos === bytes.length) break
    const distance = read.byte() + 256 * read.byte(),
      match = length(token & 15) + 4
    valid(distance > 0 && distance <= written && written + match <= expected)
    for (let i = 0; i < match; i++, written++) out[written] = out[written - distance]
  }
  valid(written === expected)
  return out
}
function binary(data: Uint8Array) {
  const stream = new Reader(data)
  stream.take(16)
  const classes = stream.u32(),
    count = stream.u32()
  valid(classes <= 350 && count <= 2500)
  stream.take(8)
  const instances = new Map<number, Node>(),
    groups = new Map<number, Node[]>()
  let budget = 24_000_000,
    chunks = 0
  while (stream.pos < data.length) {
    const type = decoder.decode(stream.take(4))
    const packed = stream.u32(),
      length = stream.u32()
    stream.take(4)
    valid(++chunks < 6000 && (budget -= length) >= 0)
    if (type === 'END\0') break
    const b = stream.take(packed || length)
    if (!['INST', 'PROP', 'PRNT'].includes(type)) continue
    const read = new Reader(
      !packed
        ? b
        : b[0] === 40 && b[1] === 181 && b[2] === 47 && b[3] === 253
          ? decompress(b, new Uint8Array(length))
          : lz4(b, length),
    )
    if (type === 'INST') {
      const id = read.u32(),
        kind = read.str()
      read.byte()
      const n = read.u32()
      valid(!groups.has(id) && n + instances.size <= count)
      groups.set(
        id,
        read.refs(n).map((index) => {
          const item: Node = { id: index, parent: -1, kind, props: Object.create(null) }
          valid(!instances.has(index))
          instances.set(index, item)
          return item
        }),
      )
    } else if (type === 'PROP') {
      const group = groups.get(read.u32()),
        name = read.str()
      if (
        !group ||
        (!keep.has(name) &&
          !(name === 'Value' && ['CFrameValue', 'ObjectValue', 'Vector3Value'].includes(group[0]?.kind)))
      )
        continue
      const values = read.values(group.length, read.byte())
      values.forEach((v, i) => (group[i].props[name] = v))
    } else {
      valid(read.byte() === 0)
      const n = read.u32()
      const children = read.refs(n),
        parents = read.refs(n)
      children.forEach((id, i) => {
        const entry = instances.get(id)
        if (entry) entry.parent = parents[i]
      })
    }
  }
  valid(instances.size === count)
  return [...instances.values()]
}

// Public and authorized items share a single parser, also in Workers
// where DOMParser is unavailable. Skip unrelated fields and scripts.
function xml(data: Uint8Array) {
  const src = decoder.decode(data)
  valid(!/<!(?:DOCTYPE|ENTITY)/i.test(src))
  const list: Node[] = []
  const stack: { tag: string; item?: Node }[] = []
  let field: { node: Node; name: string; level: number; text: string; vector?: number[] } | undefined
  const parser = new SaxesParser({ xmlns: false })
  parser.on('opentag', ({ name: tag, attributes }) => {
    const level = stack.length
    valid(level < 128 && (level || tag === 'roblox'))
    const parent = stack[level - 1]
    let item: Node | undefined
    if (tag === 'Item') {
      valid(!field && list.length < 2500 && (parent?.tag === 'roblox' || !!parent?.item))
      item = {
        id: list.length,
        parent: parent.item?.id ?? -1,
        kind: attributes.class || '',
        props: Object.create(null),
      }
      list.push(item)
    } else if (parent?.tag === 'Properties' && stack[level - 2]?.item) {
      const node = stack[level - 2].item!
      const name = attributes.name || ''
      if (keep.has(name) || (name === 'Value' && node.kind === 'Vector3Value')) {
        const vector = ['Vector3', 'CoordinateFrame', 'CFrame', 'Color3'].includes(tag) ? [] : undefined
        field = { node, name, level, text: '', vector }
      }
    } else if (field?.vector) {
      valid(level === field.level + 1 && field.vector.length < 12)
      field.text = ''
    }
    stack.push({ tag, item })
  })
  const read = (s: string) => {
    if (!field) return
    valid(field.text.length + s.length <= 8192)
    field.text += s
  }
  parser.on('text', read)
  parser.on('cdata', read)
  parser.on('closetag', () => {
    stack.pop()
    if (!field) return
    const { node, name, level, text, vector } = field
    if (level === stack.length) {
      if (vector) node.props[name] = vector
      else if (name === 'Color3uint8') {
        const packed = Number(text)
        node.props[name] = [16, 8, 0].map((shift) => ((packed >>> shift) & 255) / 255)
      } else node.props[name] = text.trim()
      field = undefined
    } else if (vector) vector.push(Number(text))
  })
  try {
    parser.write(src).close()
  } catch {
    valid(false)
  }
  valid(list.length)
  return list
}
export function model(data: ArrayBuffer) {
  valid(data.byteLength >= 16 && data.byteLength <= 12000000)
  const b = new Uint8Array(data)
  return decoder.decode(b.subarray(0, 8)) === '<roblox!' ? binary(b) : xml(b)
}
export function imageReference(nodes: Node[], kind: number) {
  const [target, ...props] =
    (
      {
        2: ['ShirtGraphic', 'GraphicContent', 'Graphic'],
        11: ['Shirt', 'ShirtTemplateContent', 'ShirtTemplate'],
        12: ['Pants', 'PantsTemplateContent', 'PantsTemplate'],
        18: ['Decal', 'ColorMapContent', 'Texture'],
      } as Record<number, string[]>
    )[kind] || []
  const item = nodes.find((n) => n.kind === target)
  const id = props.map((key) => contentId(item?.props[key])).find(Boolean)
  if (!id) throw Error('The associated texture is not found.')
  return id
}
