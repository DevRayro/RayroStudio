import { isId, type Product } from '../shared/model'
import {
  characterKinds,
  headSockets,
  type BodyMesh,
  type EditItem,
  type Film,
  type Garment,
  type Mount,
} from './film'
import { describe } from './fit'
import { contentId, imageReference, model, type Node } from './rbxm'
import { r6Layer } from './imports'

export type Original = Product & {
  saved?: EditItem
  garment?: Garment
  mount?: Mount
  layerId?: string
  part?: BodyMesh
}

function complete(item: EditItem) {
  if (!item.modelFile) return false
  if (item.mode === 'body' && item.body) {
    const b = item.body
    return !!b.base === !!b.baseFile && !!b.overlay === !!b.overlayFile
  }
  if (item.mode !== 'rigid' || !item.mount) return false
  return (
    !!item.mount.texture === !!item.privateFile &&
    (item.mount.pieces || []).every((piece) => piece.modelFile && !!piece.texture === !!piece.privateFile)
  )
}

// Only reuse complete files saved with the exact catalogue ID. Old thumbnail
// objects and manually adjusted positions must never become the new default.
export function savedOriginal(id: string, films: Film[]): Original | undefined {
  for (const film of films) {
    for (const c of film.clips) {
      const item = c.items.find((i) => i.id === id && complete(i))
      if (item) {
        return {
          id,
          name: item.name,
          kind: item.kind,
          image: item.image?.startsWith('/api/file/') ? item.image : '',
          price: item.price ?? null,
          saved: item,
        }
      }
      for (const [kind, layer] of Object.entries(r6Layer)) {
        const g = layer === 'face' ? c.face : c.clothing?.[layer]
        if (g?.id === id && g.file) {
          const thumb = g.thumb?.startsWith('/api/file/') ? g.thumb : ''
          return {
            id,
            name: g.name,
            kind: +kind,
            image: thumb,
            price: g.price ?? null,
            garment: { ...g, thumb },
          }
        }
      }
    }
  }
}

export type Originals = ReturnType<typeof originals>
export function originals(files: File[]) {
  const models = new Map<string, File>(),
    meshes = new Map<string, File>(),
    textures = new Map<string, File>()
  if (files.length > 120 || files.reduce((total, f) => total + f.size, 0) > 96_000_000)
    throw Error('Choose up to 120 original files, 96 MB total.')
  for (const f of files) {
    const [, id, ext] = f.name.toLowerCase().match(/^(\d+)\.(rbxm|rbxmx|mesh|obj|png|jpe?g|webp)$/) || []
    if (!isId(id)) throw Error('Name each original file with its own Roblox ID, for example 123.rbxm.')
    const group = ext.startsWith('rbxm') ? models : ext === 'mesh' || ext === 'obj' ? meshes : textures
    if (group.has(id)) throw Error('Choose only one ' + ext + ' file for ' + id + '.')
    if (!f.size || f.size > 12_000_000) throw Error('Check the file size for ' + id + ' (12 MB maximum).')
    group.set(id, f)
  }
  return { models, meshes, textures }
}

export function checkSource(node: Node, id: string) {
  const source = String(node.props.SourceAssetId)
  if (isId(source) && source !== id) throw Error('This file identifies item ' + source + ', not ' + id + '.')
}

function reference(value: unknown) {
  if (!value || /^(?:rbxassetid:\/\/)?0$/i.test(String(value))) return
  const id = contentId(value)
  if (!id) throw Error('Unsupported Roblox file reference.')
  return id
}

function vector(raw: unknown) {
  if (raw === undefined) return
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every((x) => Number.isFinite(x) && Math.abs(x) < 500))
    throw Error('Invalid R6 body transform.')
  return raw as number[]
}

export function characterMesh(nodes: Node[]) {
  const candidates = nodes.filter(
    (n) => n.kind === 'CharacterMesh' || (n.kind === 'SpecialMesh' && n.parent === -1),
  )
  if (!candidates.length) return
  if (candidates.length !== 1) throw Error('Choose a single R6 body part.')
  const owner = candidates[0]
  const p = owner.props
  const head = owner.kind === 'SpecialMesh'
  const kind = characterKinds[head ? 0 : Number(p.BodyPart)]
  const mesh = contentId(p.MeshContent) || contentId(p.MeshId)
  if (!kind || !mesh) throw Error('Missing R6 body mesh.')
  const part: BodyMesh = {
    mesh,
    base: reference(head ? p.TextureContent || p.TextureId : p.BaseTextureContent || p.BaseTextureId),
    overlay: reference(p.OverlayTextureContent || p.OverlayTextureId),
  }
  if (head) {
    part.scale = vector(p.Scale)
    if (part.scale?.some((n) => n <= 0)) throw Error('Invalid R6 head scale.')
    part.offset = vector(p.Offset)
    for (const { kind, parent, props } of nodes) {
      const name = String(props.Name)
      if (parent !== owner.id || kind !== 'Vector3Value' || !headSockets.includes(name)) continue
      const value = vector(props.Value)
      if (value) (part.sockets ??= {})[name] = value
    }
  }
  return { owner, kind, part }
}

function accessoryKind(anchor: string) {
  if (anchor.includes('Grip')) return 19
  if (anchor.startsWith('Face')) return 42
  if (anchor.startsWith('Hair')) return 41
  if (anchor.startsWith('Neck')) return 43
  if (/Shoulder|Collar/.test(anchor)) return 44
  if (anchor.startsWith('BodyFront')) return 45
  if (anchor.startsWith('BodyBack')) return 46
  if (anchor.startsWith('Waist')) return 47
  return 8
}

// With complete originals, the file itself supplies the type and attachment.
// Discard everything except validated render data, including any scripts.
export function originalItem(id: string, bytes: ArrayBuffer): Original {
  const nodes = model(bytes)
  const base = { id, price: null, image: '' }
  const body = characterMesh(nodes)
  const owners = nodes.filter((n) =>
    ['Accessory', 'Hat', 'Tool', 'Shirt', 'ShirtGraphic', 'Pants', 'Decal'].includes(n.kind),
  )
  const wearables = owners.filter((n) => n.kind !== 'Decal')
  if (body) {
    if (wearables.length) throw Error('Choose the original file for a single item.')
    checkSource(body.owner, id)
    return {
      ...base,
      name: String(body.owner.props.Name || id).slice(0, 100),
      kind: body.kind,
      part: body.part,
    }
  }
  const candidates = wearables.length ? wearables : owners
  if (candidates.length !== 1) throw Error('Choose the original file for a single item.')
  const owner = candidates[0]
  checkSource(owner, id)
  const name = String(owner.props.Name || id).slice(0, 100)
  const kinds: Record<string, number> = { Shirt: 11, Pants: 12, ShirtGraphic: 2, Decal: 18 }
  const kind = kinds[owner.kind]
  if (kind) return { ...base, name, kind, layerId: imageReference(nodes, kind) }
  const mount = describe(nodes)
  return { ...base, name, kind: accessoryKind(mount.anchor), mount }
}
