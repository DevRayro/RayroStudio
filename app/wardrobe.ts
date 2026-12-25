import * as T from 'three'
import { imageReference, model } from './rbxm'
import { describe } from './fit'
import { file, profile } from './state'
import { makeTexture, loadImage, png } from './mesh'
import { cframe } from './skeleton'
import { decodeMesh } from './filemesh'
import type { Product } from '../shared/model'
import type { EditItem } from './film'

const cache = new Map<string, Promise<ArrayBuffer>>()
export async function source(id: string) {
  const key = id + '?p=' + profile.value.id
  let pending = cache.get(key)
  if (!pending) {
    pending = fetch('/api/asset?id=' + id + '&p=' + profile.value.id, { redirect: 'error' }).then(
      async (r) => {
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string }
          throw Error(body.error || 'Roblox file unavailable.')
        }
        return r.arrayBuffer()
      },
    )
    cache.set(key, pending)
    pending.catch(() => {
      if (cache.get(key) === pending) cache.delete(key)
    })
    if (cache.size > 36) cache.delete(cache.keys().next().value!)
  }
  return pending
}
async function image(id: string) {
  const data = await source(id)
  const src = URL.createObjectURL(new Blob([data]))
  try {
    const img = await loadImage(src)
    if (img.width * img.height > 16000000) throw Error('Texture too large.')
    return img
  } finally {
    URL.revokeObjectURL(src)
  }
}
export async function clothingPng(p: Product) {
  const id = imageReference(model(await source(p.id)), p.kind)
  const raw = await source(id)
  const type = new DataView(raw).getUint16(0)
  const fileType = type === 0x8950 ? 'image/png' : type === 0xffd8 ? 'image/jpeg' : 'image/webp'
  return png(new File([raw], 'Roblox', { type: fileType }))
}
export async function clothing(p: Product, pid: string) {
  const img = await clothingPng(p)
  return { file: await file(img, 'image', pid), name: p.name, id: p.id, price: p.price, thumb: p.image }
}

export { describe } from './fit'
export async function inspect(id: string) {
  return describe(model(await source(id)))
}

export async function mounted(item: EditItem) {
  const m = item.mount!
  const [geo, img] = await Promise.all([source(m.mesh).then(decodeMesh), m.texture ? image(m.texture) : null])
  const base = new T.Group()
  const rgb = new T.Color().fromArray(m.tint)
  const mat = new T.MeshStandardMaterial({
    map: img ? makeTexture(img) : null,
    color: rgb,
    roughness: 0.83,
    alphaTest: 0.16,
    side: T.DoubleSide,
  })
  const shape = new T.Mesh(geo, mat)
  const scale = new T.Vector3().fromArray(m.scale)
  if (m.size) {
    geo.computeBoundingBox()
    const dims = geo.boundingBox!.getSize(new T.Vector3())
    scale.fromArray(m.size).divide(dims)
  }
  if (!scale.toArray().every((n) => Number.isFinite(n) && n > 0 && n <= 250)) {
    geo.dispose()
    mat.map?.dispose()
    mat.dispose()
    throw Error('Incompatible accessory size.')
  }
  shape.scale.copy(scale)
  shape.position.fromArray(m.offset)
  const mount = new T.Group()
  mount.applyMatrix4(cframe(m.frame).invert())
  mount.add(shape)
  base.add(mount)
  base.position.set(0, item.y, -item.z)
  base.rotation.y = T.MathUtils.degToRad(item.angle)
  base.scale.setScalar(item.scale)
  return base
}
