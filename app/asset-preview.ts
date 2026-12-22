import * as T from 'three'
import { source } from './wardrobe'
import { decodeMesh } from './filemesh'
import { imageReference, model } from './rbxm'
import { loadImage } from './mesh'

// Private or deleted files must never be shown as if they were the template.
export async function resolveTexture(id: string) {
  let bytes = await source(id)
  if (new TextDecoder().decode(bytes.slice(0, 7)) === '<roblox') {
    const next = imageReference(model(bytes), 18)
    if (next === id) throw Error('Ce Decal ne pointe pas vers une image.')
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
  if (!mime) throw Error('Choisis un ID d’image ou de Decal Roblox.')
  const src = URL.createObjectURL(new Blob([bytes], { type: mime }))
  try {
    const img = await loadImage(src)
    if (img.width * img.height > 16_777_216) throw Error('Texture trop volumineuse.')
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
    const { position, uv } = geo.attributes
    if (!uv || !position || uv.count !== position.count)
      throw Error('Les coordonnées UV de ce maillage sont absentes.')
    const first = geo.drawRange.start
    const count = Math.min(geo.drawRange.count, (geo.index?.count || position.count) - first)
    if (count <= 0 || count % 3 !== 0 || count > 12000)
      throw Error('Un masque doit contenir 1 à 4 000 triangles.')
    if (!geo.attributes.normal) geo.computeVertexNormals()
    const { normal } = geo.attributes
    const out = new Float32Array(count * 8)
    const bounds = new T.Box3()
    const point = new T.Vector3()
    for (let i = 0; i < count; i++) {
      const v = geo.index?.getX(i + first) ?? i + first
      point.fromBufferAttribute(position, v)
      bounds.expandByPoint(point)
      out.set(
        [point.x, point.y, point.z, uv.getX(v), uv.getY(v), normal.getX(v), normal.getY(v), normal.getZ(v)],
        i * 8,
      )
    }
    const size = bounds.getSize(new T.Vector3()),
      center = bounds.getCenter(new T.Vector3())
    const zoom = 1.21037 / Math.max(size.x, size.y, size.z)
    if (!out.every(Number.isFinite) || !Number.isFinite(zoom)) throw Error('Maillage vide ou endommagé.')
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
