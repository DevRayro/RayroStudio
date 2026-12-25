import * as T from 'three'
import { contentId, type Node } from './rbxm'
import { cframe } from './skeleton'
import type { Mount } from './film'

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
function socketFrame(socket: Node) {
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
export function describe(list: Node[]): Mount {
  const owner = list.find((x) => ['Accessory', 'Hat', 'Tool'].includes(x.kind))
  const handles = list.filter((x) => ['MeshPart', 'Part'].includes(x.kind) && x.props.Name === 'Handle')
  const h = handles.find((x) => x.parent === owner?.id) || handles[0]
  if (!h) throw Error('This item has no R6 accessory handle.')
  const children = list.filter((x) => x.parent === h.id)
  if (children.some((x) => x.kind === 'WrapLayer')) throw Error('Layered clothing requires an R15 avatar.')
  const special = children.find((x) => x.kind === 'SpecialMesh')
  const p = (special || h).props
  const mesh = contentId(p.MeshContent) || contentId(p.MeshId) || contentId(p.MeshID)
  if (!mesh) throw Error('This accessory has no usable mesh.')
  const surface = children.find((x) => x.kind === 'SurfaceAppearance')?.props
  const texture =
    contentId(surface?.ColorMapContent) ||
    contentId(surface?.ColorMap) ||
    contentId(p.TextureContent) ||
    contentId(p.TextureId) ||
    contentId(p.TextureID)
  const tool = owner?.kind === 'Tool'
  const socket = children.find(
    (x) =>
      x.kind === 'Attachment' &&
      (tool ? x.props.Name === 'RightGripAttachment' : sockets.has(String(x.props.Name))),
  )
  if (!socket && !tool && !owner?.props.AttachmentPoint) throw Error('No compatible R6 attachment.')
  const anchor = socket ? String(socket.props.Name) : tool ? 'RightGripAttachment' : 'LegacyHatAttachment'
  const frame = socket
    ? socketFrame(socket)
    : requireVector(tool ? (owner?.props.Grip ?? identity) : owner?.props.AttachmentPoint, 12)
  const rotation = cframe(frame)
  const axes = [0, 1, 2].map((i) => new T.Vector3().setFromMatrixColumn(rotation, i))
  if (Math.abs(rotation.determinant() - 1) > 0.003 || axes.some((v) => Math.abs(v.lengthSq() - 1) > 0.003))
    throw Error('This item has an invalid attachment rotation.')
  // MeshPart.Size describes a resized part. Use the original dimensions, not
  // a recomputed AABB of a possibly simplified level of detail.
  const dims = dimensions(h.props.Size ?? h.props.size)
  const original = dimensions(h.props.InitialSize) || dimensions(h.props.MeshSize)
  const scale = !special && dims && original ? dims.map((n, i) => n / original[i]) : vec(p.Scale, [1, 1, 1])
  const tint = texture ? p.VertexColor : h.props.Color || h.props.Color3uint8
  return {
    mesh,
    texture,
    anchor,
    frame,
    scale,
    offset: vec(p.Offset, [0, 0, 0]),
    size: !special && !original ? dims : undefined,
    tint: vec(tint, [1, 1, 1]),
  }
}
