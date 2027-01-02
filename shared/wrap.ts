// The six R6 body slots follow bodySlots in app/film.ts. A control on the
// classic outer cage stores UV, position relative to the torso, and body slot.
export const targetStride = 6
export const cageKey = (u: number, v: number) => Math.round(u * 100000) + ',' + Math.round(v * 100000)
export function validTarget(data: ArrayBuffer) {
  if (data.byteLength % (targetStride * 4) || data.byteLength < 1200 * 24 || data.byteLength > 2600 * 24)
    return false
  const rows = new Float32Array(data)
  const parts = new Set<number>()
  for (let i = 0; i < rows.length; i += targetStride) {
    for (let k = 0; k < 5; k++) if (!Number.isFinite(rows[i + k]) || Math.abs(rows[i + k]) > 12) return false
    const part = rows[i + 5]
    if (!Number.isInteger(part) || part < 0 || part >= 6) return false
    parts.add(part)
  }
  return parts.size === 6
}

// Each private layer keeps just matching control points, followed by four
// bone indices and four byte weights per vertex in full-detail draw order.
// Inner XYZ, outer XYZ, target XYZ, target body slot and original cage UV.
export const controlStride = 12
const magic = 0x31505257
export const maxControls = 2600
export const maxLayerVertices = 60_000
export function wrapFile(controls: number[], skin: Uint8Array) {
  const data = new ArrayBuffer(16 + 4 * controls.length + skin.length)
  new Uint32Array(data, 0, 4).set([magic, controls.length / controlStride, skin.length / 8, 0])
  new Float32Array(data, 16, controls.length).set(controls)
  new Uint8Array(data, 16 + 4 * controls.length).set(skin)
  if (!readWrap(data)) throw Error('Invalid clothing cage or joint weights.')
  return data
}
export function readWrap(data: ArrayBuffer) {
  if (data.byteLength < 16) return
  const [signature, n, vertices, reserved] = new Uint32Array(data, 0, 4)
  if (
    signature !== magic ||
    reserved !== 0 ||
    n < 3 ||
    n > maxControls ||
    vertices < 3 ||
    vertices % 3 ||
    vertices > maxLayerVertices ||
    data.byteLength !== 16 + n * controlStride * 4 + vertices * 8
  )
    return
  const controls = new Float32Array(data, 16, n * controlStride)
  const skin = new Uint8Array(data, 16 + n * controlStride * 4)
  for (let i = 0; i < controls.length; i += controlStride) {
    for (let k = 0; k < controlStride; k++)
      if (!Number.isFinite(controls[i + k]) || Math.abs(controls[i + k]) >= 500) return
    const slot = controls[i + 9]
    if (!Number.isInteger(slot) || slot < 0 || slot >= 6) return
  }
  for (let i = 0; i < skin.length; i += 8) {
    let total = 0
    for (let j = 0; j < 4; j++) {
      if (skin[i + j] >= 6) return
      total += skin[i + j + 4]
    }
    if (total !== 0 && total !== 255) return
  }
  return { controls, skin, vertices }
}
