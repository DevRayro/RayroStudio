import * as T from 'three'
import { watch } from 'vue'
import { api, auth, file, fileUrl, profile } from './state'
import { fromBinary, makeTexture, loadImage, png, surfacePng, disposeTree } from './mesh'
import { cframe, skeleton } from './skeleton'
import { decodeMesh } from './filemesh'
import { maxRigidTriangles } from '../shared/space'
import { geometryData } from './geometryData'
import { ready } from './r6'
import { originalItem, type Original, type Originals } from './originals'
import { bodyMatches, type EditItem, type MeshSpec } from './film'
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
    id + '.' + type,
  )
}

export async function videoItem(id: string, pid: string, files?: Originals): Promise<Original> {
  const local = files?.models.get(id)
  if (local) return originalItem(id, await local.arrayBuffer())
  return videoSource(
    linked(pid),
    async () => originalItem(id, await bytes('/api/video-asset?id=' + id + '&p=' + pid)),
    async () => {
      const item = await api<Original>('video-original', { item: id, id, type: 'rbxm' }, pid)
      if (profile.value?.id === pid) profile.value.videoConnected = true
      return item
    },
    id + '.rbxm',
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

async function texture(item: string, id: string, pid: string, files?: Originals) {
  const local = files?.textures.get(id)
  const raw = local ? await local.arrayBuffer() : await dependency(item, id, pid, 'png')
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

export async function clothing(p: Original, pid: string, files?: Originals) {
  if (p.garment) return { ...p.garment }
  const origin = p.layerId ? p : await videoItem(p.id, pid, files)
  if (!origin.layerId || origin.kind !== p.kind) throw Error('This file does not match the clothing layer.')
  const img = await png(await texture(origin.id, origin.layerId, pid, files))
  const [stored, thumb] = await Promise.all([file(img, 'image', pid), preview(p.image, pid)])
  return {
    file: stored,
    name: p.name,
    id: p.id,
    price: p.price,
    thumb,
  }
}

async function meshData(item: string, id: string, pid: string, files?: Originals) {
  const local = files?.meshes.get(id)
  if (local?.name.toLowerCase().endsWith('.obj')) {
    // An original OBJ in mesh-local units needs only the OBJ-to-Roblox UV flip.
    // OBJLoader.parse never loads libraries or external files.
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    const obj = new OBJLoader().parse(await local.text())
    try {
      const part = obj.children[0]
      if (obj.children.length !== 1 || !(part instanceof T.Mesh))
        throw Error('Choose a single mesh in its original local coordinates.')
      const data = geometryData(part.geometry, maxRigidTriangles)
      for (let i = 4; i < data.length; i += 8) data[i] = 1 - data[i]
      return data.buffer
    } finally {
      disposeTree(obj)
    }
  }
  const data = local ? await local.arrayBuffer() : await dependency(item, id, pid, 'mesh')
  const geo = await decodeMesh(data)
  try {
    return geometryData(geo, maxRigidTriangles).buffer
  } finally {
    geo.dispose()
  }
}

export async function fitItem(entry: EditItem, p: Original, pid: string, files?: Originals) {
  const { rig } = await ready()
  function checkAnchor(anchor: string) {
    if (!skeleton(rig).anchors.has(anchor)) throw Error('This attachment does not exist on the R6.')
  }
  if (p.saved) {
    const { mount, modelFile, privateFile, body } = p.saved
    if (mount) checkAnchor(mount.anchor)
    Object.assign(entry, { mount, modelFile, privateFile, body })
  } else {
    const origin = p.part || p.mount ? p : await videoItem(p.id, pid, files)
    const part = origin.part
    const m = origin.mount
    if (entry.mode === 'body' ? !part || !bodyMatches(p.kind, origin.kind) : !m)
      throw Error('This model does not match the requested R6 item.')
    if (m) checkAnchor(m.anchor)
    // Resolve every dependency before uploading. A restricted texture must
    // neither leave an orphan model nor produce a white substitute.
    const meshes = new Map<string, ArrayBuffer>()
    const maps = new Map<string, Blob>()
    const pieces = part ? [part] : [m!, ...(m!.pieces || [])]
    for (const piece of pieces) {
      const inputs: Promise<unknown>[] = []
      if (!meshes.has(piece.mesh))
        inputs.push(meshData(origin.id, piece.mesh, pid, files).then((data) => meshes.set(piece.mesh, data)))
      const textures = 'texture' in piece ? [piece.texture] : [piece.base, piece.overlay]
      for (const id of new Set(textures)) {
        if (id && !maps.has(id))
          inputs.push(
            texture(origin.id, id, pid, files)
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
    const [icon] = await Promise.all([
      preview(p.image, pid),
      store(meshes, models, 'rigid'),
      store(maps, surfaces, 'surface'),
    ])
    entry.image = icon
    entry.modelFile = models.get((part || m)!.mesh)
    if (part)
      entry.body = {
        ...part,
        baseFile: surfaces.get(part.base || ''),
        overlayFile: surfaces.get(part.overlay || ''),
      }
    else if (m) {
      entry.privateFile = surfaces.get(m.texture)
      entry.mount = {
        ...m,
        pieces: m.pieces?.map((piece) => ({
          ...piece,
          modelFile: models.get(piece.mesh),
          privateFile: surfaces.get(piece.texture),
        })),
      }
    }
  }
  // Exercise the same private resources and transform used for playback before
  // changing the outfit. Never insert an image when geometry is missing.
  if (entry.mode === 'rigid') disposeTree(await mounted(entry))
}

async function shapeFor(m: MeshSpec, modelFile?: string, privateFile?: string) {
  if (modelFile && m.texture && !privateFile) throw Error('Incomplete saved accessory.')
  const [geo, img] = modelFile
    ? await Promise.all([
        bytes(fileUrl(modelFile)).then(fromBinary),
        privateFile ? savedImage(privateFile) : null,
      ])
    : await Promise.all([source(m.mesh).then(decodeMesh), m.texture ? image(m.texture) : null])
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
  return shape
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
