import * as T from 'three'
import { watch } from 'vue'
import { api, auth, file, fileUrl, profile } from './state'
import { fromBinary, makeTexture, loadImage, png, surfacePng, disposeTree } from './mesh'
import { cframe, skeleton } from './skeleton'
import { decodeMesh } from './filemesh'
import { maxRigidTriangles } from '../shared/space'
import { geometryData } from './geometryData'
import { ready } from './r6'
import { originalItem, type Original } from './originals'
import {
  bodyMatches,
  bodySlots,
  surfaceMaps,
  type Assembly,
  type BodyMesh,
  type Segment,
  type EditItem,
  type MeshSpec,
  type Maps,
  type Wrap,
} from './film'
import type { Body } from './skeleton'
import type { Surface } from './wrapFit'
import { VideoMemory, videoSource } from './videoSource'

let memory = new VideoMemory()
const pending = new Map<string, Promise<ArrayBuffer>>()
watch([auth, () => profile.value?.id], () => {
  memory = new VideoMemory()
  pending.clear()
})

export async function source(id: string) {
  return bytes('/api/asset?id=' + id + '&p=' + profile.value.id)
}

async function bytes(url: string, init?: RequestInit) {
  const key = init ? url + ':' + init.body : url
  const previous = memory.get(key)
  if (previous instanceof ArrayBuffer) return previous
  const running = pending.get(key)
  if (running) return running
  const saved = memory
  const request = fetch(url, { ...init, redirect: 'error' }).then(async (r) => {
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as { error?: string }
      throw Object.assign(Error(body.error || 'Roblox file unavailable.'), { status: r.status })
    }
    const data = await r.arrayBuffer()
    // Never replay a protected download from before a group disconnect.
    if (!init) saved.keep(key, data)
    return data
  })
  pending.set(key, request)
  try {
    return await request
  } finally {
    if (pending.get(key) === request) pending.delete(key)
  }
}

async function blobImage(data: Blob) {
  const src = URL.createObjectURL(data)
  try {
    const img = await loadImage(src)
    if (img.width * img.height > 16000000) throw Error('Texture too large.')
    return img
  } finally {
    URL.revokeObjectURL(src)
  }
}

async function image(id: string) {
  return blobImage(new Blob([await source(id)]))
}

async function savedImage(id: string) {
  const key = fileUrl(id)
  const saved = memory.get(key)
  if (saved instanceof Blob) return blobImage(saved)
  return blobImage(new Blob([await bytes(key)], { type: 'image/png' }))
}

function linked(pid: string) {
  return profile.value?.id === pid && !!profile.value.videoConnected
}
async function dependency(item: string, id: string, pid: string, type: 'png' | 'mesh') {
  return videoSource(
    linked(pid),
    () => bytes('/api/video-asset?id=' + id + '&p=' + pid),
    () =>
      bytes('/api/video-original?p=' + encodeURIComponent(pid), {
        method: 'POST',
        headers: { 'X-Rayro': 'studio', 'Content-Type': 'application/json' },
        body: JSON.stringify({ item, id, type }),
      }),
  )
}

export async function videoItem(id: string, pid: string): Promise<Original> {
  return videoSource(
    linked(pid),
    async () => originalItem(id, await bytes('/api/video-asset?id=' + id + '&p=' + pid)),
    async () => {
      const item = await api<Original>(
        'video-original',
        { item: id, id, type: 'rbxm', wrap: 1, segments: 1 },
        pid,
      )
      if (profile.value?.id === pid) profile.value.videoConnected = true
      return item
    },
  )
}

// Keep catalogue icons private too, so reopening a saved project doesn't
// contact Roblox. These previews are never an input to the 3D renderer.
async function preview(url: string, pid: string) {
  if (url.startsWith('/api/file/')) return url
  if (!/^https:\/\/tr\.rbxcdn\.com\//i.test(url)) return ''
  try {
    const r = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3000) })
    if (!r.ok) return ''
    const image = await r.blob()
    if (image.size > 2_000_000) return ''
    const data = await png(new File([image], 'preview', { type: image.type }))
    return fileUrl(await file(data, 'image', pid))
  } catch {
    return ''
  }
}

async function texture(item: string, id: string, pid: string) {
  const raw = await dependency(item, id, pid, 'png')
  if (raw.byteLength < 12) throw Error('Invalid texture ' + id + '.')
  const view = new DataView(raw)
  const type = view.getUint16(0)
  const mime =
    type === 0x8950
      ? 'image/png'
      : type === 0xffd8
        ? 'image/jpeg'
        : view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250
          ? 'image/webp'
          : ''
  if (!mime) throw Error('Unsupported texture ' + id + '.')
  return new File([raw], id, { type: mime })
}

export async function clothing(p: Original, pid: string) {
  if (p.garment) return { ...p.garment }
  const origin = p.layerId ? p : await videoItem(p.id, pid)
  if (!origin.layerId || origin.kind !== p.kind) throw Error('This file does not match the clothing layer.')
  const img = await png(await texture(origin.id, origin.layerId, pid))
  const [stored, thumb] = await Promise.all([file(img, 'image', pid), preview(p.image, pid)])
  return {
    file: stored,
    name: p.name,
    id: p.id,
    price: p.price,
    thumb,
  }
}

async function meshData(item: string, id: string, pid: string, wrap?: Wrap) {
  const data = await dependency(item, id, pid, 'mesh')
  const geo = await decodeMesh(data)
  try {
    const raw = geometryData(geo, maxRigidTriangles)
    if (!wrap) return { geometry: raw.buffer }
    const { skinData, prepareWrap } = await import('./wrapSource')
    const skin = skinData(data, geo, raw.length / 8)
    const [target, inside, outside] = await Promise.all([
      bytes(fileUrl('r6-cage')),
      dependency(item, wrap.inner, pid, 'mesh'),
      dependency(item, wrap.outer, pid, 'mesh'),
    ])
    const inner = await decodeMesh(inside)
    try {
      const outer = await decodeMesh(outside)
      try {
        return { geometry: raw.buffer, binding: prepareWrap(wrap, target, inner, outer, skin) }
      } finally {
        outer.dispose()
      }
    } finally {
      inner.dispose()
    }
  } finally {
    geo.dispose()
  }
}

function storedMaps(piece: MeshSpec, surfaces: Map<string, string>) {
  if (!piece.maps) return
  const maps: Maps = {}
  for (const name of surfaceMaps) {
    const map = piece.maps[name]
    if (!map) continue
    const file = surfaces.get(map.id)
    if (!file) throw Error('Missing accessory material texture.')
    maps[name] = { id: map.id, file }
  }
  return maps
}

export async function fitItem(entry: EditItem, p: Original, pid: string) {
  const { rig } = await ready()
  function checkAnchor(anchor: string) {
    if (!skeleton(rig).anchors.has(anchor)) throw Error('This attachment does not exist on the R6.')
  }
  if (p.saved) {
    const { mount, modelFile, privateFile, body } = p.saved
    if (mount && !mount.wrap) checkAnchor(mount.anchor)
    Object.assign(entry, { mount, modelFile, privateFile, body })
  } else {
    const origin = p.part || p.mount ? p : await videoItem(p.id, pid)
    const part = origin.part
    const m = origin.mount
    if (entry.mode === 'body' ? !part || !bodyMatches(p.kind, origin.kind) : !m)
      throw Error('This model does not match the requested R6 item.')
    if (m && !m.wrap) checkAnchor(m.anchor)
    // Resolve every dependency before uploading. A restricted texture must
    // neither leave an orphan model nor produce a white substitute.
    const meshes = new Map<string, ArrayBuffer>()
    const maps = new Map<string, Blob>()
    let binding: ArrayBuffer | undefined
    const pieces: (BodyMesh | (MeshSpec & Pick<Segment, 'target'>))[] = part
      ? part.assembly?.pieces || [part]
      : [m!, ...(m!.pieces || [])]
    for (const piece of pieces) {
      const inputs: Promise<unknown>[] = []
      const target = 'target' in piece ? piece.target : undefined
      if (target && !meshes.has(target.mesh) && target.mesh !== piece.mesh)
        inputs.push(
          meshData(origin.id, target.mesh, pid).then((data) => meshes.set(target.mesh, data.geometry)),
        )
      if (!meshes.has(piece.mesh))
        inputs.push(
          meshData(origin.id, piece.mesh, pid, m?.wrap).then((data) => {
            meshes.set(piece.mesh, data.geometry)
            if (data.binding) binding = data.binding
          }),
        )
      const textures =
        'texture' in piece
          ? [piece.texture, ...Object.values(piece.maps || {}).map((ref) => ref.id)]
          : [piece.base, piece.overlay]
      for (const id of new Set(textures)) {
        if (id && !maps.has(id))
          inputs.push(
            texture(origin.id, id, pid)
              .then(surfacePng)
              .then((data) => maps.set(id, data)),
          )
      }
      const results = await Promise.allSettled(inputs)
      const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason.message] : []))
      if (errors.length) throw Error(errors.join(' '))
    }
    const models = new Map<string, string>()
    const surfaces = new Map<string, string>()
    // At most one geometry and one texture upload at once, even for
    // multipart tools. A missing preview never blocks the 3D import.
    const saved = memory
    async function store(
      inputs: Map<string, Blob | ArrayBuffer>,
      target: Map<string, string>,
      type: 'surface' | 'rigid',
    ) {
      for (const [id, data] of inputs) {
        const key = await file(data, type, pid)
        saved.keep(fileUrl(key), data)
        target.set(id, key)
      }
    }
    const [icon, wrapId] = await Promise.all([
      preview(p.image, pid),
      binding ? file(binding, 'wrap', pid) : undefined,
      store(meshes, models, 'rigid'),
      store(maps, surfaces, 'surface'),
    ])
    entry.image = icon
    if (wrapId && binding) saved.keep(fileUrl(wrapId), binding)
    entry.modelFile = models.get((part || m)!.mesh)
    const savedPiece = (piece: Segment): Segment => ({
      ...piece,
      maps: storedMaps(piece, surfaces),
      modelFile: models.get(piece.mesh),
      privateFile: surfaces.get(piece.texture),
      target: piece.target ? { ...piece.target, file: models.get(piece.target.mesh) } : undefined,
    })
    if (part)
      entry.body = {
        ...part,
        assembly: part.assembly && {
          sockets: part.assembly.sockets,
          pieces: part.assembly.pieces.map(savedPiece),
        },
        baseFile: surfaces.get(part.base || ''),
        overlayFile: surfaces.get(part.overlay || ''),
      }
    else if (m) {
      entry.privateFile = surfaces.get(m.texture)
      entry.mount = {
        ...m,
        maps: storedMaps(m, surfaces),
        wrap: m.wrap ? { ...m.wrap, file: wrapId } : undefined,
        pieces: m.pieces?.map(savedPiece),
      }
    }
  }
  // Exercise the same private resources and transform used for playback before
  // changing the outfit. Never insert an image when geometry is missing.
  if (entry.mount?.wrap) {
    entry.mode = 'layered'
    const mannequin = skeleton(rig)
    try {
      await dress(mannequin.parts, entry, new Map(), false)
    } finally {
      disposeTree(mannequin.root)
    }
  } else if (entry.mode === 'rigid') disposeTree(await mounted(entry))
  else if (entry.body?.assembly) disposeTree(await bodyChain(entry.body.assembly, '#ffffff'))
}

type BodyLayer = { color: string; clothing?: HTMLCanvasElement }
async function material(m: MeshSpec, modelFile?: string, privateFile?: string, skin?: BodyLayer) {
  if (modelFile && m.texture && !privateFile) throw Error('Incomplete saved accessory.')
  const [img, ...detail] = await Promise.all([
    modelFile ? (privateFile ? savedImage(privateFile) : null) : m.texture ? image(m.texture) : null,
    ...surfaceMaps.map(async (name) => {
      const ref = m.maps?.[name]
      if (!ref) return null
      if (!ref.file) throw Error('Incomplete saved material.')
      return savedImage(ref.file)
    }),
  ])
  const [normalMap, roughnessMap, metalnessMap, emissiveMap] = detail.map((img) => {
    if (!img) return null
    const map = makeTexture(img)
    map.colorSpace = T.NoColorSpace
    return map
  })
  let paint: HTMLCanvasElement | HTMLImageElement | null = img
  if (skin) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(img?.width || 1, skin.clothing?.width || 1)
    canvas.height = Math.max(img?.height || 1, skin.clothing?.height || 1)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = skin.color
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (img) ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    if (skin.clothing) ctx.drawImage(skin.clothing, 0, 0, canvas.width, canvas.height)
    paint = canvas
  }
  return new T.MeshStandardMaterial({
    map: paint ? makeTexture(paint) : null,
    color: new T.Color().fromArray(m.tint),
    normalMap,
    roughnessMap,
    metalnessMap,
    emissiveMap,
    emissive: emissiveMap ? 0xffffff : 0,
    roughness: roughnessMap ? 1 : 0.83,
    metalness: metalnessMap ? 1 : 0,
    alphaTest: 0.16,
    side: T.DoubleSide,
  })
}

export async function dress(parts: Record<Body, T.Group>, item: EditItem, surface: Surface, more: boolean) {
  const m = item.mount
  const w = m?.wrap
  if (!m || !w?.file || !item.modelFile) throw Error('Incomplete saved clothing.')
  const [{ fitGeometry }, raw, layer] = await Promise.all([
    import('./wrapFit'),
    bytes(fileUrl(item.modelFile)),
    bytes(fileUrl(w.file)),
  ])
  const geometry = fitGeometry(new Float32Array(raw), layer, w, surface, more)
  try {
    const mat = await material(m, item.modelFile, item.privateFile)
    const graphic = new T.SkinnedMesh(geometry, mat)
    graphic.frustumCulled = false
    const bones = bodySlots.map((name) => {
      const joint = new T.Bone()
      parts[name].add(joint)
      joint.updateWorldMatrix(true, false)
      return joint
    })
    parts.torso.add(graphic)
    graphic.updateWorldMatrix(true, false)
    graphic.bind(new T.Skeleton(bones))
    return graphic
  } catch (e) {
    geometry.dispose()
    throw e
  }
}

async function shapeFor(m: MeshSpec, modelFile?: string, privateFile?: string, skin?: BodyLayer) {
  const [geo, mat] = await Promise.all([
    modelFile ? bytes(fileUrl(modelFile)).then(fromBinary) : source(m.mesh).then(decodeMesh),
    material(m, modelFile, privateFile, skin),
  ])
  const shape = new T.Mesh(geo, mat)
  const scale = new T.Vector3().fromArray(m.scale)
  if (m.size) {
    geo.computeBoundingBox()
    const dims = geo.boundingBox!.getSize(new T.Vector3())
    scale.fromArray(m.size).divide(dims)
  }
  if (!scale.toArray().every((n) => Number.isFinite(n) && n > 0 && n <= 250)) {
    disposeTree(shape)
    throw Error('Incompatible accessory size.')
  }
  shape.scale.copy(scale)
  shape.position.fromArray(m.offset)
  return shape
}

export const bodyTarget = (id: string) => bytes(fileUrl(id))
export async function bodyChain(assembly: Assembly, color: string, clothing?: HTMLCanvasElement) {
  const chain = new T.Group()
  try {
    for (const piece of assembly.pieces) {
      if (!piece.modelFile) throw Error('Missing original body segment.')
      const group = new T.Group()
      group.applyMatrix4(cframe(piece.frame))
      chain.add(group)
      group.add(await shapeFor(piece, piece.modelFile, piece.privateFile, { color, clothing }))
    }
    return chain
  } catch (e) {
    disposeTree(chain)
    throw e
  }
}

export async function mounted(item: EditItem) {
  const m = item.mount!
  const base = new T.Group()
  const mount = new T.Group()
  mount.applyMatrix4(cframe(m.frame).invert())
  base.add(mount)
  try {
    mount.add(await shapeFor(m, item.modelFile, item.privateFile))
    for (const piece of m.pieces || []) {
      if (!piece.modelFile) throw Error('Incomplete saved accessory.')
      const node = new T.Group()
      node.applyMatrix4(cframe(piece.frame))
      node.add(await shapeFor(piece, piece.modelFile, piece.privateFile))
      mount.add(node)
    }
  } catch (e) {
    disposeTree(base)
    throw e
  }
  base.position.set(0, item.y, -item.z)
  base.rotation.y = T.MathUtils.degToRad(item.angle)
  base.scale.setScalar(item.scale)
  return base
}
