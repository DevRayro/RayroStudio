import * as T from 'three'
import { contentId, imageReference, model, type Node } from './rbxm'
import { file, profile } from './state'
import { makeTexture, loadImage, png } from './mesh'
import { cframe } from './skeleton'
import { decodeMesh } from './filemesh'
import type { Product } from '../shared/model'
import type { EditItem, Mount } from './film'

const cache = new Map<string, Promise<ArrayBuffer>>()
export async function source(id: string) {
  const key = id + '?p=' + profile.value.id
  let pending = cache.get(key)
  if (!pending) {
    pending = fetch('/api/asset?id=' + id + '&p=' + profile.value.id, { redirect: 'error' }).then(
      async (r) => {
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { error?: string }
          throw Error(body.error || 'Fichier Roblox indisponible.')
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
    if (img.width * img.height > 16000000) throw Error('Texture trop volumineuse.')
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

const identity = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
const sockets = new Set(
  [
    'FaceCenter',
    'FaceFront',
    'Hair',
    'Hat',
    'BodyBack',
    'BodyFront',
    'Neck',
    'LeftCollar',
    'RightCollar',
    'WaistBack',
    'WaistCenter',
    'WaistFront',
    'LeftShoulder',
    'RightShoulder',
    'LeftGrip',
    'RightGrip',
    'LeftFoot',
    'RightFoot',
  ].map((n) => n + 'Attachment'),
)
const vec = (v: unknown, fallback: number[]) =>
  Array.isArray(v) && v.length === fallback.length && v.every((n) => Number.isFinite(n) && Math.abs(n) < 500)
    ? (v as number[])
    : fallback
export function describe(list: Node[]): Mount {
  const owner = list.find((x) => ['Accessory', 'Hat', 'Tool'].includes(x.kind))
  const handles = list.filter((x) => ['MeshPart', 'Part'].includes(x.kind) && x.props.Name === 'Handle')
  const h = handles.find((x) => x.parent === owner?.id) || handles[0]
  if (!h) throw Error('Cet objet ne contient pas d’accessoire rigide R6.')
  const children = list.filter((x) => x.parent === h.id)
  if (children.some((x) => x.kind === 'WrapLayer'))
    throw Error('Les vêtements superposés R15 ne sont pas compatibles avec R6.')
  const special = children.find((x) => x.kind === 'SpecialMesh')
  const p = (special || h).props
  const mesh = contentId(p.MeshContent) || contentId(p.MeshId) || contentId(p.MeshID)
  if (!mesh) throw Error('Cet accessoire n’a pas de maillage exploitable.')
  const surface = children.find((x) => x.kind === 'SurfaceAppearance')?.props
  const texture =
    contentId(surface?.ColorMapContent) ||
    contentId(surface?.ColorMap) ||
    contentId(p.TextureContent) ||
    contentId(p.TextureId) ||
    contentId(p.TextureID)
  const socket = children.find((x) => x.kind === 'Attachment' && sockets.has(String(x.props.Name)))
  if (!socket && !owner?.props.AttachmentPoint && owner?.kind !== 'Tool')
    throw Error('Aucune attache R6 compatible.')
  const anchor = socket
    ? String(socket.props.Name)
    : owner?.kind === 'Tool'
      ? 'RightGripAttachment'
      : 'HatAttachment'
  const local =
    socket?.props.CFrame ||
    (socket && socket.props.Position
      ? [...vec(socket.props.Position, [0, 0, 0]), ...identity.slice(3)]
      : owner?.props.AttachmentPoint)
  const dims = h.props.Size || h.props.size
  const tint = texture ? p.VertexColor : h.props.Color || h.props.Color3uint8
  return {
    mesh,
    texture,
    anchor,
    frame: vec(local, identity),
    scale: vec(p.Scale, [1, 1, 1]),
    offset: vec(p.Offset, [0, 0, 0]),
    size: !special && Array.isArray(dims) ? vec(dims, [1, 1, 1]) : undefined,
    tint: vec(tint, [1, 1, 1]),
  }
}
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
    throw Error('Taille d’accessoire incompatible.')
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
