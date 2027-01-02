import type { Clip, EditItem, Garment, Mount, MeshSpec } from '../app/film'
import { surfaceMaps } from '../app/film'
import type { ExportPlan } from '../shared/renders'
import { collect, guardCDN, readAsset } from './library'
import { fileId, validateFilm } from './project'
import { blob3d, check, numeric, thumbnail3d } from './roblox'
import type { Media } from './media'

type Thumb = Awaited<ReturnType<typeof thumbnail3d>>
export type VideoFiles = {
  ticket: ExportPlan & { group: string }
  inputs: string[]
  models: Record<string, Thumb>
}

// Only fields that affect the pixels or audio samples can leave the Worker.
// In particular: no project name, library metadata, original filename, key,
// sales data or unused thumbnails in the offline renderer.
function garment(g: Garment): Garment {
  return { file: g.file, name: '', price: g.price }
}
function shape(m: MeshSpec): MeshSpec {
  return {
    mesh: m.mesh,
    texture: m.texture || '',
    offset: m.offset,
    scale: m.scale,
    size: m.size,
    tint: m.tint,
    maps:
      m.maps &&
      Object.fromEntries(
        surfaceMaps.flatMap((name) => {
          const map = m.maps?.[name]
          return map ? [[name, { id: map.id, file: map.file }]] : []
        }),
      ),
  }
}
function mount(m: Mount): Mount {
  return {
    ...shape(m),
    anchor: m.anchor,
    wrap: m.wrap && {
      inner: m.wrap.inner,
      outer: m.wrap.outer,
      reference: m.wrap.reference,
      cage: m.wrap.cage,
      bind: m.wrap.bind,
      file: m.wrap.file,
    },
    frame: m.frame,
    pieces: m.pieces?.map((p) => ({
      ...shape(p),
      frame: p.frame,
      modelFile: p.modelFile,
      privateFile: p.privateFile,
    })),
  }
}
function displayURL(url: string) {
  if (!url || url.startsWith('/api/file/')) return url
  const safe = new URL(guardCDN(url))
  safe.hash = ''
  return safe.href
}
function item(i: EditItem): EditItem {
  const part = {
    id: i.id,
    name: '',
    image: i.mode === 'poster' ? displayURL(i.image) : '',
    kind: 0,
    mode: i.mode,
    price: i.price,
    slot: i.slot,
    scale: i.scale,
    y: i.y,
    z: i.z,
    angle: i.angle,
  }
  if (i.mode === 'mask')
    return {
      ...part,
      privateFile: i.privateFile || undefined,
      modelFile: i.modelFile || undefined,
      texture: i.texture || undefined,
    }
  if ((i.mode === 'rigid' || i.mode === 'layered') && i.mount)
    return {
      ...part,
      kind: i.mode === 'layered' ? i.kind : 0,
      mount: mount(i.mount),
      modelFile: i.modelFile,
      privateFile: i.privateFile,
    }
  if (i.mode === 'body' && i.body) {
    const { mesh, base, overlay, baseFile, overlayFile, sockets, scale, offset, assembly } = i.body
    return {
      ...part,
      kind: i.kind,
      modelFile: i.modelFile,
      body: {
        mesh,
        base,
        overlay,
        baseFile,
        overlayFile,
        sockets,
        scale,
        offset,
        assembly: assembly && {
          sockets: assembly.sockets,
          pieces: assembly.pieces.map((p) => ({
            ...shape(p),
            frame: p.frame,
            modelFile: p.modelFile,
            privateFile: p.privateFile,
            target: p.target && { mesh: p.target.mesh, frame: p.target.frame, file: p.target.file },
          })),
        },
      },
    }
  }
  return part
}
function clip(c: Clip): Clip {
  return {
    id: c.id,
    title: '',
    card: c.card || undefined,
    reveal: c.reveal || undefined,
    picture: c.card && c.picture ? displayURL(c.picture) : '',
    subtitle: c.card ? c.subtitle : '',
    code: c.code,
    price: c.price,
    showPrice: !!c.showPrice,
    duration: c.duration,
    items: c.items.map(item),
    pose: c.pose,
    torso: c.torso,
    classicArms: !!c.classicArms,
    top: c.top,
    pants: c.pants,
    skin: c.skin,
    arms: c.arms,
    clothing: Object.fromEntries(
      (['shirt', 'pants', 'graphic'] as const).flatMap((key) =>
        c.clothing?.[key] ? [[key, garment(c.clothing[key])]] : [],
      ),
    ),
    face: c.face && garment(c.face),
    bg: c.bg,
    back: c.back,
    backdrop: c.backdrop && {
      file: c.backdrop.file,
      name: '',
      x: c.backdrop.x,
      y: c.backdrop.y,
      scale: c.backdrop.scale,
      shade: c.backdrop.shade,
    },
    angle: c.angle,
    turns: c.turns,
    zoom: c.zoom,
    tilt: c.tilt,
    focus: c.focus,
    text: c.text,
    ink: c.ink,
    textPos: c.textPos,
    transition: c.transition,
    movement: c.movement,
    segment: c.segment ? [c.segment[0], c.segment[1]] : undefined,
    destination: c.destination && {
      focus: c.destination.focus,
      angle: c.destination.angle,
      tilt: c.destination.tilt,
      zoom: c.destination.zoom,
      ease: c.destination.ease,
    },
  }
}
export async function videoFiles(plan: ExportPlan, catalog: () => Promise<string>): Promise<VideoFiles> {
  const audio = plan.film.audio
  const film = {
    format: plan.film.format,
    clips: plan.film.clips.map(clip),
    audio: audio
      ? { file: audio.file, name: '', volume: audio.volume, offset: audio.offset, fade: audio.fade }
      : undefined,
  }
  // The actual transfer, after removing private metadata, must still be a
  // complete and valid film. Fail here, before allocating a render session.
  validateFilm(film)
  const sources = new Set<string>()
  const models: Record<string, Thumb> = {}
  const file = (id: string) => sources.add('/api/file/' + id)
  const asset = (id: string) => sources.add('/api/asset?id=' + numeric(id))
  file('r6-studio')
  if (audio) file(audio.file)
  for (const c of film.clips) {
    for (const g of Object.values(c.clothing || {})) if (g) file(g.file)
    if (c.face) file(c.face.file)
    if (c.backdrop) file(c.backdrop.file)
    const picture = (c.card && c.picture) || c.items.find((i) => i.mode === 'poster')?.image
    if (picture) sources.add(picture)
    const mask = c.items.find((i) => i.mode === 'mask')
    if (mask) {
      file(mask.modelFile || 'template-mesh')
      file(mask.privateFile || 'texture-' + numeric(mask.texture!))
    }
    for (const i of c.items) {
      if (i.mode === 'body' && i.body) {
        file(i.modelFile!)
        if (i.body.assembly && Object.values(c.clothing || {}).some(Boolean)) file('r15-atlas')
        if (i.body.baseFile) file(i.body.baseFile)
        if (i.body.overlayFile) file(i.body.overlayFile)
        for (const p of i.body.assembly?.pieces || []) {
          file(p.modelFile!)
          if (p.privateFile) file(p.privateFile)
          if (p.target?.file && c.items.some((it) => it.mode === 'layered')) file(p.target.file)
          for (const ref of Object.values(p.maps || {})) file(ref.file!)
        }
      }
      if ((i.mode === 'rigid' || i.mode === 'layered') && i.mount) {
        if (i.modelFile) {
          file(i.modelFile)
          if (i.privateFile) file(i.privateFile)
          if (i.mount.wrap?.file) file(i.mount.wrap.file)
          for (const part of [i.mount, ...(i.mount.pieces || [])]) {
            for (const ref of Object.values(part.maps || {})) file(ref.file!)
          }
          for (const piece of i.mount.pieces || []) {
            file(piece.modelFile!)
            if (piece.privateFile) file(piece.privateFile)
          }
        } else {
          asset(i.mount.mesh)
          if (i.mount.texture) asset(i.mount.texture)
        }
      }
      if (i.mode === 'object' && !models[i.id]) {
        check(Object.keys(models).length < 10, 'Limit assembly to ten 3D views of the catalogue.')
        const doc = await thumbnail3d(numeric(i.id), await catalog())
        models[i.id] = doc
        sources.add('/api/3d?id=' + i.id)
        for (const hash of [doc.obj, doc.mtl, ...doc.textures]) sources.add('/api/part?key=' + hash)
      }
    }
  }
  check(sources.size <= 120, 'The project uses more than 120 files. Shorten it or export it to this device.')
  // The profile is only used as a browser cache key by the renderer.
  return { ticket: { group: '1', film, quality: plan.quality, fps: plan.fps }, inputs: [...sources], models }
}

export async function videoInput(
  spec: VideoFiles,
  index: number,
  media: Media,
  catalog?: () => Promise<string>,
) {
  const name = spec.inputs[index]
  check(name, 'Media absent from assembly.', 404)
  if (name.startsWith('/api/file/')) {
    const id = name.slice(10)
    check(fileId.test(id) || /^(texture-[1-9]\d{0,15}|template-mesh|r6-studio|r15-atlas)$/.test(id))
    return media.serve(id, null)
  }
  const binary = (data: ArrayBuffer, type = 'application/octet-stream') =>
    new Response(data, { headers: { 'Content-Type': type } })
  if (name.startsWith('/api/asset?id='))
    return binary(await readAsset(numeric(name.slice('/api/asset?id='.length)), catalog))
  if (name.startsWith('/api/3d?id=')) {
    const doc = spec.models[numeric(name.slice('/api/3d?id='.length))]
    check(doc)
    return Response.json(doc)
  }
  if (name.startsWith('/api/part?key=')) return binary(await blob3d(name.slice('/api/part?key='.length)))
  const image = await fetch(guardCDN(name), { redirect: 'manual', signal: AbortSignal.timeout(14000) })
  const type = image.headers.get('Content-Type')?.split(';')[0] || ''
  check(image.ok && /^image\/(png|jpe?g|webp|avif|gif)$/i.test(type), 'Overview Roblox not available.')
  return binary(await collect(image, 6_000_000), type)
}
