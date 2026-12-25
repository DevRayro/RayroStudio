import * as T from 'three'
import { imageReference, model, type Node } from './rbxm'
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
// The server returns either a readable catalogue model, or just its validated
// fitting data from the Roblox engine. Meshes and images use normal asset reads.
const wearables = new Map<string, Promise<Node[]>>()
async function wearable(id: string) {
  const pid = profile.value.id
  const key = pid + ':' + id
  const cached = wearables.get(key)
  if (cached) return cached
  const pending = fetch('/api/wearable?p=' + pid, {
    method: 'POST',
    headers: { 'X-Rayro': 'studio', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    redirect: 'error',
  }).then(async (r) => {
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as { error?: string }
      throw Error(body.error || 'Roblox could not load this item.')
    }
    if (r.headers.get('Content-Type')?.startsWith('application/json')) return (await r.json()) as Node[]
    return model(await r.arrayBuffer())
  })
  wearables.set(key, pending)
  pending.catch(() => {
    if (wearables.get(key) === pending) wearables.delete(key)
  })
  if (wearables.size > 40) wearables.delete(wearables.keys().next().value!)
  return pending
}
export async function clothingPng(p: Product) {
  const id = imageReference(await wearable(p.id), p.kind)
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
  return describe(await wearable(id))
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
