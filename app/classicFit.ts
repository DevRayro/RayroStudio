import * as T from 'three'
import { bodyIndex, type Clip, type EditItem } from './film'
import { cframe, type Rig } from './skeleton'

// Some necklaces made for narrow bodies disappear inside a blocky R6 torso.
// Measure the mounted mesh in NeckAttachment space, where the chest is at
// z = -0.5. Suggest the smallest editable depth step that exposes most of
// the necklace. Keep the creator's frame, scale and vertex data unchanged.
export function necklaceDepth(item: Pick<EditItem, 'kind' | 'mount'>, model: T.Object3D) {
  if (item.kind !== 43 || item.mount?.anchor !== 'NeckAttachment' || item.mount.pieces?.length) return 0
  model.updateMatrixWorld(true)
  const point = new T.Vector3()
  const visible = [0, 0, 0, 0, 0, 0]
  let total = 0,
    loose = false
  model.traverse((node) => {
    if (!(node instanceof T.Mesh) || loose) return
    const positions = node.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const { x, y, z } = point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld)
      // Exclude scarves and large pieces that clear another side of the torso.
      if (Math.abs(x) > 0.96 || y > 0.05 || y < -1.96 || z > 0.49 || z < -0.6) {
        loose = true
        return
      }
      total++
      for (let step = 0; step < visible.length; step++) if (z - step / 20 <= -0.51) visible[step]++
    }
  })
  if (loose || !total || visible[0] >= total * 0.1) return 0
  const step = visible.findIndex((v) => v >= total * 0.6)
  return step > 0 ? step / 20 : 0
}

// In the default Studio smile the eyes are at y ≈ 0.265 stud on the
// classic head. Use the actual mounted geometry in head space. A low
// pair of glasses needs two similar lenses, a narrow bridge between them
// and two temple arms that run past the sides of the head.
export function glassesHeight(item: Pick<EditItem, 'kind' | 'mount'>, model: T.Object3D, head: Rig['head']) {
  const m = item.mount
  if (item.kind !== 42 || !m || m.pieces?.length) return 0
  if (m.anchor !== 'FaceCenterAttachment' && m.anchor !== 'FaceFrontAttachment') return 0
  const socket = head.attachments[m.anchor]
  if (!socket) return 0
  model.updateMatrixWorld(true)
  const point = new T.Vector3()
  const lenses = [new T.Box3(), new T.Box3()]
  const bridge = new T.Box3()
  const arms = [new T.Box3(), new T.Box3()]
  let outside = false
  model.traverse((node) => {
    if (!(node instanceof T.Mesh) || outside) return
    const toHead = cframe(socket).multiply(node.matrixWorld)
    const positions = node.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const { x, y, z } = point.fromBufferAttribute(positions, i).applyMatrix4(toHead)
      const width = Math.abs(x)
      const side = x < 0 ? 0 : 1
      if (width > 0.8 || Math.abs(y) > 0.45 || z < -0.9 || z > 0.5 || (z > 0 && width < 0.45)) {
        outside = true
        return
      }
      if (z > 0) arms[side].expandByPoint(point)
      if (z > -0.55) continue
      if (width <= 0.035) bridge.expandByPoint(point)
      if (width >= 0.1 && width <= 0.3) lenses[side].expandByPoint(point)
    }
  })
  if (outside || bridge.isEmpty() || lenses.some((b) => b.isEmpty()) || arms.some((b) => b.max.z < 0.1))
    return 0
  const [left, right] = lenses
  const height = (b: T.Box3) => b.max.y - b.min.y
  if (
    lenses.some(
      (b) => height(b) < 0.16 || height(b) > 0.4 || b.max.y >= 0.18 || height(bridge) > height(b) * 0.65,
    ) ||
    Math.abs(left.min.y - right.min.y) > 0.045 ||
    Math.abs(left.max.y - right.max.y) > 0.045
  )
    return 0
  // Keep the temples below the rounded top of the head. Quantize to
  // the existing Height slider and skip frames too far away to align.
  const middle = (left.min.y + left.max.y + right.min.y + right.max.y) / 4
  const rise = Math.round(Math.min(0.265 - middle, 0.46 - Math.max(arms[0].max.y, arms[1].max.y)) * 20) / 20
  return rise > 0 && rise <= 0.35 && Math.abs(0.265 - middle - rise) <= 0.055 ? rise : 0
}

// Decide once, after the whole paste has resolved. Saved shots and the
// source attachments never change when another outfit is opened.
export type InitialFit = (outfit: Clip) => void
export function initialFit(entry: EditItem, model: T.Object3D, head: Rig['head']): InitialFit | undefined {
  const depth = necklaceDepth(entry, model)
  if (depth)
    return (outfit) => {
      if (outfit.torso === 'classic' && !outfit.items.some((i) => i.mode === 'body' && i.kind === 27))
        entry.z = depth
    }
  const height = glassesHeight(entry, model, head)
  if (height)
    return (outfit) => {
      if (outfit.face || outfit.items.some((i) => i.mode === 'body' && bodyIndex(i.kind) === 0)) return
      if (outfit.items.some((i) => i !== entry && (i.mode === 'mask' || [42, 76, 77].includes(i.kind))))
        return
      entry.y = height
    }
}
