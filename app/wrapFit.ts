import * as T from 'three'
import { cageKey, controlStride, readWrap } from '../shared/wrap'
import { cframe } from './skeleton'
import type { Wrap } from './film'

export type Surface = Map<string, T.Vector3>

// Fit a smooth local affine transform to the original garment's inner cage
// and the corresponding UV points on the character. The regularizer makes
// flat regions well-defined and preserves depth just off the cage surface.
function fittingField(controls: Float32Array, previous: Surface) {
  const data = controls.slice()
  const key = (i: number) => cageKey(data[i + 10], data[i + 11])
  if (previous.size) {
    let matches = true,
      slots = 0
    let delta: T.Vector3 | undefined
    const change = new T.Vector3()
    for (let i = 0; i < data.length; i += controlStride) {
      const p = previous.get(key(i))
      const slot = data[i + 9]
      if (p) {
        p.toArray(data, i + 6)
        change.fromArray(data, i).sub(p)
        if (!delta) delta = change.clone()
        if (delta.distanceToSquared(change) > 1e-8) matches = false
        slots |= 1 << slot
      } else if (slot !== 0) matches = false
    }
    // A fitted set can share one exact authored cage across the whole
    // torso, arms and legs, while its head is supplied as a SpecialMesh.
    // The classic head must not pull the matching neckline out of shape.
    if (matches && slots === 0b111110 && delta) {
      for (let i = 0; i < data.length; i += controlStride)
        if (data[i + 9] === 0)
          change
            .fromArray(data, i)
            .sub(delta)
            .toArray(data, i + 6)
    }
  }
  const weights = new Float64Array(6)
  function sample(point: T.Vector3) {
    const { x, y, z } = point
    let min = Infinity
    for (let i = 0; i < data.length; i += controlStride) {
      const a = data[i] - x,
        b = data[i + 1] - y,
        c = data[i + 2] - z
      min = Math.min(min, a * a + b * b + c * c)
    }
    const width = 0.018 + 0.28 * min
    const radius = width * 30 + min
    weights.fill(0)
    let mass = 0,
      sx = 0,
      sy = 0,
      sz = 0,
      tx = 0,
      ty = 0,
      tz = 0
    let xx = 0,
      xy = 0,
      xz = 0,
      yy = 0,
      yz = 0,
      zz = 0
    let ax = 0,
      ay = 0,
      az = 0,
      bx = 0,
      by = 0,
      bz = 0,
      cx = 0,
      cy = 0,
      cz = 0
    for (let i = 0; i < data.length; i += controlStride) {
      const a = data[i] - x,
        b = data[i + 1] - y,
        c = data[i + 2] - z
      const d = a * a + b * b + c * c
      if (d > radius) continue
      const t = 1 / (d + width)
      const w = t * t * t
      const u = data[i + 6],
        v = data[i + 7],
        q = data[i + 8]
      const wa = w * a,
        wb = w * b,
        wc = w * c
      mass += w
      weights[data[i + 9]] += w
      sx += wa
      sy += wb
      sz += wc
      tx += w * u
      ty += w * v
      tz += w * q
      xx += a * wa
      xy += a * wb
      xz += a * wc
      yy += b * wb
      yz += b * wc
      zz += c * wc
      ax += u * wa
      ay += u * wb
      az += u * wc
      bx += v * wa
      by += v * wb
      bz += v * wc
      cx += q * wa
      cy += q * wb
      cz += q * wc
    }
    if (!mass) throw Error('The original mesh cannot be fitted to its clothing cage.')
    const reg = 0.0025 * mass
    const p = sx / mass,
      q = sy / mass,
      r = sz / mass
    const inverse = new T.Matrix3()
      .set(
        xx - sx * p + reg,
        xy - sx * q,
        xz - sx * r,
        xy - sy * p,
        yy - sy * q + reg,
        yz - sy * r,
        xz - sz * p,
        yz - sz * q,
        zz - sz * r + reg,
      )
      .invert()
    const linear = new T.Matrix3()
      .set(
        ax - tx * p + reg,
        ay - tx * q,
        az - tx * r,
        bx - ty * p,
        by - ty * q + reg,
        bz - ty * r,
        cx - tz * p,
        cy - tz * q,
        cz - tz * r + reg,
      )
      .multiply(inverse)
    const result = new T.Vector3(-p, -q, -r)
      .applyMatrix3(linear)
      .add(new T.Vector3(tx / mass, ty / mass, tz / mass))
    return { result, linear }
  }
  function advance() {
    const a = new T.Vector3(),
      b = new T.Vector3()
    for (let i = 0; i < data.length; i += controlStride) {
      a.fromArray(data, i)
      b.fromArray(data, i + 3).sub(a)
      if (b.lengthSq() < 1e-5) continue
      const { linear } = sample(a)
      // The scratch displacement is reused on the next iteration. Each UV
      // must retain an independent point for the next garment.
      const next = new T.Vector3().fromArray(data, i + 6).add(b.applyMatrix3(linear))
      previous.set(key(i), next)
    }
  }
  return { sample, weights, advance }
}

// The unification cage follows the rounded ankle and shoulder of an R15.
// Where a fitted garment would intersect a square R6 limb, ease its surface
// outwards in torso space. Preserve open cuffs and already loose surfaces.
export function clearClassic(p: T.Vector3, kind: number) {
  const { smoothstep } = T.MathUtils
  const x = Math.abs(p.x),
    z = Math.abs(p.z)
  if (kind === 70 || kind === 71) {
    if (p.y > -0.95 || p.y < -3.08) return
    const center = kind === 70 ? -0.5 : 0.5
    const dx = p.x - center
    const r = Math.max(Math.abs(dx), z)
    // At full stride the underside of the flat R6 foot is visible. Give
    // thin soles a little clearance, tapering back out for thick platforms.
    const down = -p.y
    p.y -= 0.024 * smoothstep(down, 2.86, 2.98) * (1 - smoothstep(down, 2.99, 3.04))
    if (r < 0.16 || r > 0.71) return
    const corner = smoothstep(Math.min(Math.abs(dx), z) / r, 0.42, 1)
    const needed = 0.522 + 0.22 * (r - 0.35) + 0.03 * corner
    const scale = 1 + (Math.max(0, needed - r) * smoothstep(r, 0.16, 0.32)) / r
    p.x = center + dx * scale
    p.z *= scale
    // Prevent long triangles from cutting across the inner ankle corner.
    const depth = Math.abs(p.z)
    const inward = smoothstep(-2 * dx * center, 0.05, 0.25)
    p.z +=
      Math.sign(p.z) *
      inward *
      smoothstep(depth, 0.1, 0.26) *
      Math.max(0, 0.534 + 0.12 * (depth - 0.37) - depth)
    const side = Math.abs(p.x - center)
    p.x -=
      Math.sign(center) *
      inward *
      smoothstep(side, 0.13, 0.26) *
      Math.max(0, 0.522 + 0.22 * (side - 0.39) - side)
    return
  }
  if (kind === 66 || kind === 69 || kind === 72) {
    if (p.y > -0.44 || p.y < -3.04 || x > 1.17) return
    const front = smoothstep(z, 0.19, 0.39) * (1 - smoothstep(x, 1, 1.17))
    p.z += Math.sign(p.z) * front * Math.max(0, 0.54 + 0.16 * (z - 0.45) - z)
  }
  if (kind === 64 || kind === 65 || kind === 67 || kind === 68) {
    if (x > 2.16 || p.y > 1.2 || p.y < -1.02) return
    const cap = smoothstep(p.y, 0.76, 0.91) * smoothstep(x, 0.38, 0.62)
    p.y += cap * Math.max(0, 1.036 + 0.25 * (p.y - 0.98) - p.y)
    const flat = smoothstep(z, 0.27, 0.44) * (1 - smoothstep(x, 1.98, 2.16))
    p.z += Math.sign(p.z) * flat * Math.max(0, 0.54 + 0.16 * (z - 0.45) - z)
  }
}

export function fitGeometry(
  raw: Float32Array,
  wrap: ArrayBuffer,
  spec: Wrap,
  surface: Surface,
  more = false,
  classicKind = 0,
) {
  const packet = readWrap(wrap)
  if (!packet || raw.length !== packet.vertices * 8)
    throw Error('The saved clothing mesh and its cage do not match.')
  const { controls, vertices } = packet
  const skin = packet.skin.slice()
  const bind = cframe(spec.bind)
  const field = fittingField(controls, surface)
  const points = new Float32Array(vertices * 3),
    normals = new Float32Array(vertices * 3),
    uvs = new Float32Array(vertices * 2)
  const memo = new Map<
    string,
    { pos: T.Vector3; normal: T.Matrix3; indices?: number[]; amounts?: number[] }
  >()
  const p = new T.Vector3(),
    normal = new T.Vector3()
  for (let i = 0; i < vertices; i++) {
    const offset = i * 8
    p.fromArray(raw, offset).applyMatrix4(bind)
    const key = p.x + ',' + p.y + ',' + p.z
    let fit = memo.get(key)
    const authored = skin[offset + 4] + skin[offset + 5] + skin[offset + 6] + skin[offset + 7] > 0
    if (!fit || (!authored && !fit.indices)) {
      const { result, linear } = field.sample(p)
      if (classicKind) clearClassic(result, classicKind)
      if (!Number.isFinite(result.lengthSq()) || result.lengthSq() > 250000)
        throw Error('Invalid fitted positions.')
      fit = { pos: result, normal: linear.invert().transpose() }
      if (!authored) {
        const top = [0, 1, 2, 3, 4, 5].sort((a, b) => field.weights[b] - field.weights[a]).slice(0, 4)
        const sum = top.reduce((s, j) => s + field.weights[j], 0)
        const amounts = top.map((j) => Math.round((field.weights[j] * 255) / sum))
        amounts[0] += 255 - amounts.reduce((s, v) => s + v, 0)
        fit.indices = top
        fit.amounts = amounts
      }
      memo.set(key, fit)
    }
    fit.pos.toArray(points, i * 3)
    normal
      .fromArray(raw, offset + 5)
      .transformDirection(bind)
      .applyMatrix3(fit.normal)
      .normalize()
      .toArray(normals, i * 3)
    uvs[2 * i] = raw[offset + 3]
    uvs[2 * i + 1] = raw[offset + 4]
    if (!authored) {
      skin.set(fit.indices!, offset)
      skin.set(fit.amounts!, offset + 4)
    }
  }
  if (more) field.advance()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(points, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new T.BufferAttribute(uvs, 2))
  const stream = new T.InterleavedBuffer(skin, 8)
  geometry.setAttribute('skinIndex', new T.InterleavedBufferAttribute(stream, 4, 0))
  geometry.setAttribute('skinWeight', new T.InterleavedBufferAttribute(stream, 4, 4, true))
  return geometry
}
