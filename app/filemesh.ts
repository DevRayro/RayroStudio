import * as T from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import js from 'three/examples/jsm/libs/draco/draco_wasm_wrapper.js?url'
import wasm from 'three/examples/jsm/libs/draco/draco_decoder.wasm?url'
const decode = new TextDecoder()
const maxPoints = 200000,
  maxFaces = 150000
function requireMesh(ok: unknown): asserts ok {
  if (!ok) throw Error('Maillage Roblox illisible ou trop complexe pour le montage.')
}
const draco = new DRACOLoader().setDecoderPath({ js, wasm }).setWorkerLimit(2)
type DracoAPI = { decodeGeometry: (buffer: ArrayBuffer, opts: unknown) => Promise<T.BufferGeometry> }
async function compressed(bytes: ArrayBuffer, faces: number) {
  const shape = await (draco as unknown as DracoAPI).decodeGeometry(bytes, {
    attributeIDs: { position: 0, normal: 1, uv: 2 },
    useUniqueIDs: true,
    attributeTypes: { position: 'Float32Array', normal: 'Float32Array', uv: 'Float32Array' },
    vertexColorSpace: T.LinearSRGBColorSpace,
  })
  requireMesh(
    shape.attributes.position?.count <= maxPoints &&
      shape.index &&
      shape.index.count <= maxFaces * 3 &&
      faces * 3 <= shape.index.count,
  )
  if (faces > 0) shape.setDrawRange(0, faces * 3)
  return shape
}
function raw(vertices: Float32Array, indices?: Uint32Array) {
  requireMesh(
    vertices.length > 0 &&
      vertices.length % 8 === 0 &&
      vertices.every((v) => Number.isFinite(v) && Math.abs(v) < 100000),
  )
  const shape = new T.BufferGeometry()
  const streams = new T.InterleavedBuffer(vertices, 8)
  for (const [name, n, start] of [
    ['position', 3, 0],
    ['normal', 3, 3],
    ['uv', 2, 6],
  ] as const)
    shape.setAttribute(name, new T.InterleavedBufferAttribute(streams, n, start))
  if (indices) {
    requireMesh(indices.length % 3 === 0 && indices.every((i) => i < vertices.length / 8))
    shape.setIndex(new T.BufferAttribute(indices, 1))
  }
  return shape
}
function ascii(source: string, oldScale: boolean) {
  const n = Number(source.slice(source.indexOf('\n') + 1).split('\n', 1)[0])
  requireMesh(Number.isSafeInteger(n) && n > 0 && n <= maxFaces)
  const out = new Float32Array(n * 24)
  let i = 0
  for (const row of source.matchAll(/\[([^\]]*)\]/g)) {
    const [x, y, z] = row[1].split(',').map(Number)
    const div = i % 3 === 0 && oldScale ? 2 : 1,
      at = 8 * Math.floor(i / 3) + 3 * (i % 3)
    requireMesh(i < n * 9)
    if (i % 3 === 2) {
      out[at] = x
      out[at + 1] = 1 - y
    } else {
      out[at] = x / div
      out[at + 1] = y / div
      out[at + 2] = z / div
    }
    i++
  }
  requireMesh(i === n * 9)
  return raw(out)
}
export async function decodeMesh(data: ArrayBuffer) {
  const header = decode
    .decode(new Uint8Array(data, 0, Math.min(18, data.byteLength)))
    .match(/^version ([1-7])\.(\d{2})\r?\n/)
  requireMesh(header)
  const version = +header[1],
    h = header[0].length
  if (version === 1) return ascii(decode.decode(data), header[2] === '00')
  const view = new DataView(data)
  const u16 = (p: number) => view.getUint16(p, true),
    u32 = (p: number) => view.getUint32(p, true)
  let start = 0,
    stride = 40,
    count = 0,
    faces = 0,
    at = 0,
    lod = 0
  if (version === 2 || version === 3) {
    const base = version === 2 ? 4 : 8
    stride = view.getUint8(h + 2)
    start = h + u16(h)
    count = u32(h + base)
    faces = u32(h + base + 4)
    at = start + stride * count
    if (version === 3 && u16(h + 6) > 1) lod = u32(at + faces * 12 + 4)
  } else if (version === 4 || version === 5) {
    start = h + u16(h)
    count = u32(h + 4)
    faces = u32(h + 8)
    at = start + count * (stride + (u16(h + 14) ? 8 : 0))
    if (u16(h + 12) > 1) lod = u32(at + faces * 12 + 4)
  } else {
    let core = 0,
      kind = 0,
      length = 0
    for (let i = h; i + 16 <= data.byteLength;) {
      const label = decode.decode(new Uint8Array(data, i, 8)).replaceAll('\0', '')
      const size = u32(i + 12),
        content = i + 16
      requireMesh(size + content <= data.byteLength)
      if (label === 'COREMESH') {
        core = content
        kind = u32(i + 8)
        length = size
      }
      if (label === 'LODS' && size >= 15 && u32(content + 3) > 1) lod = u32(content + 11)
      i = content + size
    }
    requireMesh(core > 0)
    if (kind === 2) {
      const n = u32(core)
      requireMesh(n > 5 && n <= length - 4 && decode.decode(new Uint8Array(data, core + 4, 5)) === 'DRACO')
      return compressed(data.slice(core + 4, core + 4 + n), lod)
    }
    count = u32(core)
    start = core + 4
    at = start + count * stride + 4
    faces = u32(at - 4)
  }
  requireMesh(
    count > 0 &&
      count <= maxPoints &&
      faces > 0 &&
      faces <= maxFaces &&
      lod <= faces &&
      stride >= 32 &&
      at + faces * 12 <= data.byteLength,
  )
  const vertices = new Float32Array(count * 8),
    indices = new Uint32Array(3 * (lod || faces))
  for (let i = 0; i < count; i++)
    for (let j = 0; j < 8; j++) vertices[i * 8 + j] = view.getFloat32(start + stride * i + 4 * j, true)
  for (let i = 0; i < indices.length; i++) indices[i] = u32(at + 4 * i)
  return raw(vertices, indices)
}
