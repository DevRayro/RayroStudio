import * as T from 'three'
import { characterKinds, segmentSockets, type BodyMesh, type Segment } from './film'
import { appearance, checkedFrame, frameValues, socketFrame } from './fit'
import { contentId, type Node } from './rbxm'

// Piece names and the incoming joint on each piece, ordered from the root.
// Use only one of Roblox's published folders, never a mixture of body versions.
const chains = [
  [['Head', 'Neck']],
  [
    ['LowerTorso', 'Root'],
    ['UpperTorso', 'Waist'],
  ],
  ...['Left', 'Right'].map((s) => [
    [s + 'UpperArm', s + 'Shoulder'],
    [s + 'LowerArm', s + 'Elbow'],
    [s + 'Hand', s + 'Wrist'],
  ]),
  ...['Left', 'Right'].map((s) => [
    [s + 'UpperLeg', s + 'Hip'],
    [s + 'LowerLeg', s + 'Knee'],
    [s + 'Foot', s + 'Ankle'],
  ]),
]
function referenceFrame(v: unknown) {
  if (v === undefined) return new T.Matrix4()
  if (!Array.isArray(v) || v.length !== 12 || !v.every((n) => Number.isFinite(n) && Math.abs(n) < 500))
    throw Error('Invalid body cage transform.')
  return checkedFrame(v)
}
export function segmentedBody(nodes: Node[]) {
  const folders = nodes.filter((n) => n.kind === 'Folder' && n.parent === -1)
  let folder: Node | undefined
  for (const name of ['R15ArtistIntent', 'R15Fixed', 'R15']) {
    const matches = folders.filter((n) => n.props.Name === name)
    if (matches.length > 1) throw Error('Ambiguous body folder.')
    if (matches.length && nodes.some((n) => n.parent === matches[0].id && n.kind === 'MeshPart')) {
      folder = matches[0]
      break
    }
  }
  if (!folder) return
  const parts = nodes.filter((n) => n.parent === folder.id && n.kind === 'MeshPart')
  const index = chains.findIndex(
    (chain) =>
      chain.length === parts.length && chain.every(([key]) => parts.some((n) => n.props.Name === key)),
  )
  if (index < 0) throw Error('This Roblox body part is incomplete.')
  const sockets: Record<string, number[]> = {}
  const pieces: Segment[] = []
  let parent = new T.Matrix4().makeTranslation(0, index === 1 ? -1 : 0, 0)
  let previous: Map<string, T.Matrix4> | undefined
  for (const [key, incoming] of chains[index]) {
    const node = parts.find((n) => n.props.Name === key)!
    const children = nodes.filter((n) => n.parent === node.id)
    const points = new Map<string, T.Matrix4>()
    for (const child of children) {
      if (child.kind !== 'Attachment') continue
      const name = String(child.props.Name)
      if (!name.endsWith('RigAttachment') && !segmentSockets[index].includes(name)) continue
      if (points.has(name)) throw Error('Ambiguous body attachment.')
      points.set(name, checkedFrame(socketFrame(child)))
    }
    const joint = incoming + 'RigAttachment'
    const a = previous?.get(joint)
    const b = points.get(joint)
    if ((previous && !a) || !b) throw Error('Missing ' + joint + ' on the original body.')
    if (a) parent.multiply(a)
    parent.multiply(b.clone().invert())
    const part: Segment = { ...appearance(node, children), frame: frameValues(parent) }
    if (!part.texture) part.tint = [1, 1, 1]
    const targets = children.filter((n) => n.kind === 'WrapTarget')
    if (targets.length > 1) throw Error('Ambiguous body cage.')
    const target = targets[0]
    const mesh = target && (contentId(target.props.CageMeshContent) || contentId(target.props.CageMeshId))
    if (mesh) part.target = { mesh, frame: frameValues(referenceFrame(target?.props.CageOrigin)) }
    for (const name of segmentSockets[index]) {
      const cf = points.get(name)
      if (!cf) continue
      if (sockets[name]) throw Error('Ambiguous body socket.')
      sockets[name] = frameValues(parent.clone().multiply(cf))
    }
    pieces.push(part)
    previous = points
  }
  if (index === 1 && segmentSockets[1].some((name) => name.endsWith('RigAttachment') && !sockets[name]))
    throw Error('Missing torso joints.')
  const part: BodyMesh = { mesh: pieces[0].mesh, assembly: { pieces, sockets } }
  return { owner: folder, kind: characterKinds[index], part, sources: [folder, ...parts] }
}
