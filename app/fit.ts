import * as T from 'three'
import { contentId, type Node } from './rbxm'
import { cframe } from './skeleton'
import { maxPieces, type MeshSpec, type Mount, type Maps, type Wrap, type EditItem } from './film'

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
function requireVector(raw: unknown, length: number) {
  if (
    !Array.isArray(raw) ||
    raw.length !== length ||
    !raw.every((v) => Number.isFinite(v) && Math.abs(v) < 500)
  )
    throw Error('This item has an invalid attachment transform.')
  return raw as number[]
}
export function socketFrame(socket: Node) {
  const p = socket.props
  if (p.CFrame !== undefined) return requireVector(p.CFrame, 12)
  if (p.Position === undefined && p.Orientation === undefined)
    throw Error('This attachment is missing its CFrame.')
  const xyz = requireVector(p.Position ?? [0, 0, 0], 3)
  const [x, y, z] = requireVector(p.Orientation ?? [0, 0, 0], 3).map(T.MathUtils.degToRad)
  const r = new T.Matrix4().makeRotationFromEuler(new T.Euler(x, y, z, 'YXZ')).transpose().elements
  return [...xyz, ...r.slice(0, 3), ...r.slice(4, 7), ...r.slice(8, 11)]
}
function dimensions(raw: unknown) {
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every((n) => Number.isFinite(n) && n > 0 && n < 500))
    return
  return raw as number[]
}
export function appearance(h: Node, children: Node[]): MeshSpec {
  const special = children.find((x) => x.kind === 'SpecialMesh')
  const p = (special || h).props
  const mesh = contentId(p.MeshContent) || contentId(p.MeshId) || contentId(p.MeshID)
  if (!mesh) throw Error('This accessory has no usable mesh.')
  const surface = children.find((x) => x.kind === 'SurfaceAppearance')?.props
  const maps: Maps = {}
  if (surface)
    for (const [key, prop] of [
      ['normal', 'NormalMap'],
      ['roughness', 'RoughnessMap'],
      ['metalness', 'MetalnessMap'],
      ['emissive', 'EmissiveMask'],
    ] as const) {
      const ref = surface[prop + 'Content'] || surface[prop]
      if (!ref || /^(?:rbxassetid:\/\/)?0$/i.test(String(ref))) continue
      const id = contentId(ref)
      if (!id) throw Error('Unsupported Roblox material reference.')
      maps[key] = { id }
    }
  const reference =
    surface?.ColorMapContent || surface?.ColorMap || p.TextureContent || p.TextureId || p.TextureID
  const texture = contentId(reference)
  if (reference && !texture && !/^(?:rbxassetid:\/\/)?0$/i.test(String(reference)))
    throw Error('This accessory uses an unsupported texture reference.')
  // MeshPart.Size describes a resized part. Use the original dimensions, not
  // a recomputed AABB of a possibly simplified level of detail.
  const dims = dimensions(h.props.Size ?? h.props.size)
  const original = dimensions(h.props.InitialSize) || dimensions(h.props.MeshSize)
  const scale = !special && dims && original ? dims.map((n, i) => n / original[i]) : vec(p.Scale, [1, 1, 1])
  const tint = surface?.Color || (texture ? p.VertexColor : h.props.Color || h.props.Color3uint8)
  const transparency = Number(h.props.Transparency ?? 0)
  const alphaMode = surface ? Number(surface.AlphaMode ?? 0) : undefined
  if (!Number.isFinite(transparency) || transparency < 0 || transparency > 1)
    throw Error('This item has an invalid part transparency.')
  if (alphaMode !== undefined && alphaMode !== 0 && alphaMode !== 1 && alphaMode !== 2 && alphaMode !== 3)
    throw Error('Unsupported Roblox material alpha mode.')
  return {
    mesh,
    texture,
    scale,
    offset: vec(p.Offset, [0, 0, 0]),
    size: !special && !original ? dims : undefined,
    tint: vec(tint, [1, 1, 1]),
    alphaMode,
    partColor: alphaMode === 0 ? vec(h.props.Color || h.props.Color3uint8, [1, 1, 1]) : undefined,
    opacity: transparency ? 1 - transparency : undefined,
    maps: Object.keys(maps).length ? maps : undefined,
  }
}

function layerData(node: Node): Wrap {
  const p = node.props
  const inner = contentId(p.ReferenceMeshContent) || contentId(p.ReferenceMeshId)
  const outer = contentId(p.CageMeshContent) || contentId(p.CageMeshId)
  if (!inner || !outer) throw Error('Missing R15 clothing cages.')
  const checked = (raw: unknown) => {
    const frame = requireVector(raw ?? identity, 12)
    checkedFrame(frame)
    return frame
  }
  return {
    inner,
    outer,
    reference: checked(p.ReferenceOrigin),
    cage: checked(p.CageOrigin),
    bind: checked(p.BindOffset),
  }
}

export function checkedFrame(frame: number[]) {
  const rotation = cframe(frame)
  const axes = [0, 1, 2].map((i) => new T.Vector3().setFromMatrixColumn(rotation, i))
  if (Math.abs(rotation.determinant() - 1) > 0.003 || axes.some((v) => Math.abs(v.lengthSq() - 1) > 0.003))
    throw Error('This item has an invalid attachment rotation.')
  return rotation
}

// A tool can consist of multiple mesh parts. Use each part's saved transform
// relative to the handle at rest, without running any scripts or animations.
function relativeFrame(handle: T.Matrix4, part: Node) {
  const relative = handle
    .clone()
    .invert()
    .multiply(checkedFrame(requireVector(part.props.CFrame, 12)))
  return frameValues(relative)
}
export function frameValues(relative: T.Matrix4) {
  const e = relative.elements
  return [e[12], e[13], e[14], e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]]
}

// Some necklaces made for narrow bodies disappear inside a blocky R6 torso.
// Measure the mounted mesh in NeckAttachment space, where the chest is at
// z = -0.5. Suggest the smallest editable depth step that exposes most of
// the necklace. Keep the creator's frame, scale and vertex data unchanged.
export function necklaceDepth(item: Pick<EditItem, 'kind' | 'mount'>, model: T.Object3D) {
  if (item.kind !== 43 || item.mount?.anchor !== 'NeckAttachment' || item.mount.pieces?.length) return 0
  model.updateMatrixWorld(true)
  const point = new T.Vector3()
  const visible = [0, 0, 0, 0, 0, 0]
  let total = 0,
    loose = false
  model.traverse((node) => {
    if (!(node instanceof T.Mesh) || loose) return
    const positions = node.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const { x, y, z } = point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld)
      // Exclude scarves and large pieces that clear another side of the torso.
      if (Math.abs(x) > 0.96 || y > 0.05 || y < -1.96 || z > 0.49 || z < -0.6) {
        loose = true
        return
      }
      total++
      for (let step = 0; step < visible.length; step++) if (z - step / 20 <= -0.51) visible[step]++
    }
  })
  if (loose || !total || visible[0] >= total * 0.1) return 0
  const step = visible.findIndex((v) => v >= total * 0.6)
  return step > 0 ? step / 20 : 0
}

export function describe(list: Node[]): Mount {
  const owners = list.filter((x) => ['Accessory', 'Hat', 'Tool'].includes(x.kind))
  if (owners.length !== 1) throw Error('Choose a single accessory or tool.')
  const owner = owners[0]
  const parts = list.filter((x) => ['MeshPart', 'Part'].includes(x.kind))
  if (
    parts.length > maxPieces ||
    parts.some((x) => x.parent !== owner.id) ||
    parts.filter((x) => x.props.Name === 'Handle').length > 1
  )
    throw Error('This item has an unsupported part hierarchy.')
  const h = parts.find((x) => x.parent === owner.id && x.props.Name === 'Handle')
  if (!h) throw Error('This item has no R6 accessory handle.')
  const children = list.filter((x) => x.parent === h.id)
  const tool = owner.kind === 'Tool'
  const layers = list.filter((x) => x.kind === 'WrapLayer')
  if (
    layers.length &&
    (tool || layers.length !== 1 || parts.length !== 1 || h.kind !== 'MeshPart' || layers[0].parent !== h.id)
  )
    throw Error('Invalid R15 clothing hierarchy.')
  const socket = children.find(
    (x) =>
      x.kind === 'Attachment' &&
      (tool ? x.props.Name === 'RightGripAttachment' : sockets.has(String(x.props.Name))),
  )
  if (!socket && !tool && (!owner.props.AttachmentPoint || children.some((x) => x.kind === 'Attachment')))
    throw Error('No compatible R6 attachment.')
  const anchor = socket ? String(socket.props.Name) : tool ? 'RightGripAttachment' : 'LegacyHatAttachment'
  const frame = socket
    ? socketFrame(socket)
    : requireVector(tool ? (owner.props.Grip ?? identity) : owner.props.AttachmentPoint, 12)
  checkedFrame(frame)
  const mount: Mount = { ...appearance(h, children), anchor, frame }
  if (layers.length) mount.wrap = layerData(layers[0])
  if (parts.length > 1) {
    const handle = checkedFrame(requireVector(h.props.CFrame, 12))
    mount.pieces = parts
      .filter((part) => part !== h)
      .map((part) => ({
        ...appearance(
          part,
          list.filter((x) => x.parent === part.id),
        ),
        frame: relativeFrame(handle, part),
      }))
  }
  return mount
}
