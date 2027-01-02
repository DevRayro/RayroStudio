import * as T from 'three'
import { source } from './wardrobe'
import { geometryData } from './geometryData'
import { decodeMesh } from './filemesh'
import { imageReference, model } from './rbxm'
import { loadImage } from './mesh'

// Private or deleted files must never be shown as if they were the template.
export async function resolveTexture(id: string) {
  let bytes = await source(id)
  if (new TextDecoder().decode(bytes.slice(0, 7)) === '<roblox') {
    const next = imageReference(model(bytes), 18)
    if (next === id) throw Error('This Decal doesn’t point to an image.')
    id = next
    bytes = await source(id)
  }
  const header = new DataView(bytes)
  const type = header.getUint16(0)
  const mime =
    type === 0x8950
      ? 'image/png'
      : type === 0xffd8
        ? 'image/jpeg'
        : header.getUint32(0) === 0x52494646
          ? 'image/webp'
          : ''
  if (!mime) throw Error('Choose an image ID or Decal Roblox.')
  const src = URL.createObjectURL(new Blob([bytes], { type: mime }))
  try {
    const img = await loadImage(src)
    if (img.width * img.height > 16_777_216) throw Error('Texture too large.')
    return { src, id }
  } catch (e) {
    URL.revokeObjectURL(src)
    throw e
  }
}

// The film can use a normalized copy. The fitting room keeps native units,
// just like Studio when it inserts this mesh ID into the template.
export async function resolveGeometry(id: string, originalSize = false) {
  const geo = await decodeMesh(await source(id))
  try {
    const out = geometryData(geo, 4000)
    const count = out.length / 8
    const bounds = new T.Box3()
    const point = new T.Vector3()
    for (let i = 0; i < count; i++) bounds.expandByPoint(point.fromArray(out, i * 8))
    const size = bounds.getSize(new T.Vector3()),
      center = bounds.getCenter(new T.Vector3())
    const zoom = 1.21037 / Math.max(size.x, size.y, size.z)
    if (!out.every(Number.isFinite) || !Number.isFinite(zoom)) throw Error('Empty or damaged mesh.')
    if (originalSize) return out.buffer
    for (let i = 0; i < count; i++) {
      point
        .fromArray(out, i * 8)
        .sub(center)
        .multiplyScalar(zoom)
        .toArray(out, i * 8)
    }
    return out.buffer
  } finally {
    geo.dispose()
  }
}
