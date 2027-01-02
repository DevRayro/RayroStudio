import * as T from 'three'
import { cframe } from './skeleton'
import type { Wrap } from './film'
import { maxLayerVertices, targetStride, validTarget, wrapFile } from '../shared/wrap'

const decode = new TextDecoder()
function requireSkin(value: unknown): asserts value {
  if (!value) throw Error('Invalid Roblox clothing skeleton.')
}
function body(name: string) {
  if (name === 'Head') return 0
  if (/^Left(?:UpperArm|LowerArm|Hand)$/.test(name)) return 2
  if (/^Right(?:UpperArm|LowerArm|Hand)$/.test(name)) return 3
  if (/^Left(?:UpperLeg|LowerLeg|Foot)$/.test(name)) return 4
  if (/^Right(?:UpperLeg|LowerLeg|Foot)$/.test(name)) return 5
  if (/^(?:UpperTorso|LowerTorso|Torso|HumanoidRootPart|HumanoidRootNode|Root)$/.test(name)) return 1
  return -1
}

// Roblox stores four local bone indices per vertex. Resolve those through
// the vertex subset, then map upper/lower limbs to their shared R6 motor.
// For a model without author weights the fitting step uses its cage weights.
export function skinData(data: ArrayBuffer, geometry: T.BufferGeometry, count: number) {
  requireSkin(count > 0 && count <= maxLayerVertices && count % 3 === 0)
  const expanded = new Uint8Array(count * 8)
  const header = decode
    .decode(new Uint8Array(data, 0, Math.min(18, data.byteLength)))
    .match(/^version ([1-7])\.\d\d\r?\n/)
  requireSkin(header)
  const h = header[0].length,
    version = +header[1]
  if (version < 4) return expanded
  const view = new DataView(data)
  const u32 = (p: number) => view.getUint32(p, true),
    u16 = (p: number) => view.getUint16(p, true)
  let n = 0,
    weights = 0,
    bones = 0,
    numBones = 0,
    names = 0,
    length = 0,
    subsets = 0,
    numSubsets = 0,
    end = data.byteLength
  if (version === 4 || version === 5) {
    n = u32(h + 4)
    numBones = u16(h + 14)
    if (!numBones) return expanded
    weights = h + u16(h) + n * 40
    bones = weights + 8 * n + u32(h + 8) * 12 + u16(h + 12) * 4
    names = bones + 60 * numBones
    length = u32(h + 16)
    subsets = names + length
    numSubsets = u16(h + 20)
  } else {
    for (let i = h; i + 16 <= data.byteLength;) {
      const size = u32(i + 12),
        content = i + 16
      requireSkin(content + size <= data.byteLength)
      if (decode.decode(new Uint8Array(data, i, 8)) === 'SKINNING') {
        requireSkin(u32(i + 8) === 1)
        end = content + size
        n = u32(content)
        weights = content + 4
        numBones = u32(weights + 8 * n)
        bones = weights + 8 * n + 4
        names = bones + 60 * numBones + 4
        length = u32(names - 4)
        subsets = names + length + 4
        numSubsets = u32(subsets - 4)
        break
      }
      i = content + size
    }
    if (!numBones) return expanded
  }
  requireSkin(
    n === geometry.attributes.position.count &&
      n <= 200000 &&
      numBones <= 1024 &&
      numSubsets <= 2048 &&
      length <= 131072 &&
      subsets + 72 * numSubsets <= end,
  )
  const table = new Uint8Array(data, names, length)
  const parts = Array.from({ length: numBones }, (_, i) => {
    const start = u32(bones + i * 60)
    const finish = table.indexOf(0, start)
    requireSkin(start < length && finish >= start && finish - start <= 255)
    return body(decode.decode(table.subarray(start, finish)))
  })
  const slots = new Int16Array(n).fill(-1)
  let visited = 0
  for (let i = 0; i < numSubsets; i++) {
    const at = subsets + i * 72
    const begin = u32(at + 8),
      size = u32(at + 12)
    requireSkin(u32(at + 16) <= 26 && begin + size <= n && (visited += size) <= 2 * n)
    slots.fill(i, begin, begin + size)
  }
  for (let i = 0; i < count; i++) {
    const j = i + geometry.drawRange.start
    const id = geometry.index?.getX(j) ?? j
    requireSkin(id < n)
    if (slots[id] === -1) continue
    const sub = subsets + slots[id] * 72
    let total = 0,
      biggest = 0
    const off = i * 8
    for (let k = 0; k < 4; k++) {
      const weight = view.getUint8(weights + id * 8 + 4 + k)
      if (!weight) continue
      const index = view.getUint8(weights + id * 8 + k)
      requireSkin(index < u32(sub + 16))
      const part = parts[u16(sub + 20 + index * 2)]
      if (part === undefined || part < 0) continue
      expanded[off + k] = part
      expanded[off + k + 4] = weight
      if (weight > expanded[off + biggest + 4]) biggest = k
      total += weight
    }
    if (total && total !== 255) {
      let sum = 0
      for (let k = 0; k < 4; k++) {
        const w = Math.round((expanded[off + k + 4] * 255) / total)
        expanded[off + k + 4] = w
        sum += w
      }
      expanded[off + biggest + 4] += 255 - sum
    }
  }
  return expanded
}

const key = (u: number, v: number) => Math.round(u * 100000) + ',' + Math.round(v * 100000)
function cage(g: T.BufferGeometry, transform: T.Matrix4) {
  const { position, uv } = g.attributes
  if (!uv || !position || uv.count !== position.count || uv.count > 20000)
    throw Error('Missing clothing cage coordinates.')
  const controls = new Map<string, T.Vector3>()
  for (let i = 0; i < uv.count; i++) {
    const p = new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(transform)
    controls.set(key(uv.getX(i), uv.getY(i)), p)
  }
  return controls
}

export function prepareWrap(
  spec: Wrap,
  target: ArrayBuffer,
  innerMesh: T.BufferGeometry,
  outerMesh: T.BufferGeometry,
  weights: Uint8Array,
) {
  if (!validTarget(target)) throw Error('The classic body cage is not installed.')
  const points = new Float32Array(target)
  const inner = cage(innerMesh, cframe(spec.reference))
  const outer = cage(outerMesh, cframe(spec.cage))
  const controls: number[] = []
  for (let i = 0; i < points.length; i += targetStride) {
    const u = points[i],
      v = points[i + 1],
      id = key(u, v)
    const a = inner.get(id),
      b = outer.get(id)
    if (a && b) {
      // Studio's unification arm tapers at the top and ends at 0.97.
      // The classic arm has square corners at 1. Leave a small clearance
      // for the triangles interpolated between adjacent cage controls.
      const slot = points[i + 5]
      const y = points[i + 3]
      const shoulder = slot === 2 || slot === 3 ? T.MathUtils.smoothstep(y, 0.45, 0.97) : 0
      controls.push(
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
        points[i + 2],
        y + 0.11 * shoulder,
        points[i + 4] * (1 + 0.055 * shoulder),
        slot,
        u,
        v,
      )
    }
  }
  if (controls.length / 12 < Math.min(inner.size, outer.size, points.length / targetStride) * 0.86)
    throw Error('The original cages do not match the classic body surface.')
  return wrapFile(controls, weights)
}
