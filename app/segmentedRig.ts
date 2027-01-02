import * as T from 'three'
import { cageKey } from '../shared/wrap'
import type { Assembly, Segment } from './film'
import { cframe, type Body, type Limb, type skeleton } from './skeleton'
import type { Surface } from './wrapFit'

type Actor = ReturnType<typeof skeleton>
// Rest positions on Studio's classic R15 unification model, in torso space.
// A custom torso replaces these with the frames from its own attachments.
const reference: Record<Limb, [string, number, number]> = {
  head: ['Neck', 0, 1],
  leftarm: ['LeftShoulder', -1, 0.763017],
  rightarm: ['RightShoulder', 1, 0.763017],
  leftleg: ['LeftHip', -0.5, -1],
  rightleg: ['RightHip', 0.5, -1],
}
function place(node: T.Group, frame: T.Matrix4) {
  frame.decompose(node.position, node.quaternion, node.scale)
  node.updateMatrix()
}

export function alignBody(actor: Actor, assemblies: Map<Body, Assembly>) {
  const { parts, joints, anchors } = actor
  const torso = assemblies.get('torso')
  parts.torso.updateMatrix()
  const origin = parts.torso.matrix
  for (const slot of Object.keys(reference) as Limb[]) {
    const [name, x, y] = reference[slot]
    const rest = new T.Matrix4().makeTranslation(x, y, 0)
    const custom = torso?.sockets[name + 'RigAttachment']
    const frame = origin.clone().multiply(custom ? cframe(custom) : rest)
    const center = new T.Vector3().setFromMatrixPosition(frame)
    if (assemblies.has(slot)) {
      // Move the existing motor so the editor's animations still drive it.
      // All elbow/knee, wrist/ankle and waist offsets are already in each chain.
      joints[slot].position.copy(center)
      place(parts[slot], frame.setPosition(0, 0, 0))
    } else if (custom) {
      // A classic part keeps its R6 pivot relative to the replacement torso.
      joints[slot].position.add(center.sub(new T.Vector3(x, y, 0).applyMatrix4(origin)))
    }
  }
  for (const [slot, assembly] of assemblies)
    for (const [name, frame] of Object.entries(assembly.sockets)) {
      if (name.endsWith('RigAttachment')) continue
      const node = anchors.get(name) || new T.Group()
      node.name = name
      parts[slot].add(node)
      place(node, cframe(frame))
      anchors.set(name, node)
    }
  actor.root.updateMatrixWorld(true)
}

export function alignFloor(actor: Actor) {
  actor.root.updateMatrixWorld(true)
  const bounds = new T.Box3()
  for (const part of [actor.parts.leftleg, actor.parts.rightleg]) bounds.expandByObject(part, true)
  if (!bounds.isEmpty() && Number.isFinite(bounds.min.y)) actor.hips.position.y -= bounds.min.y
  actor.root.updateMatrixWorld(true)
}

// Preserve the actual WrapTarget control points supplied by each segment.
// Work in torso space, the coordinate system of the inner clothing cages.
export function putCage(surface: Surface, data: ArrayBuffer, segment: Segment, relative: T.Matrix4) {
  if (!segment.target || !data.byteLength || data.byteLength % 96) throw Error('Missing body cage.')
  const points = new Float32Array(data)
  const t = relative
    .clone()
    .multiply(cframe(segment.frame))
    .multiply(new T.Matrix4().makeScale(...(segment.scale as [number, number, number])))
    .multiply(cframe(segment.target.frame))
  for (let i = 0; i < points.length; i += 8) {
    const key = cageKey(points[i + 3], points[i + 4])
    if (surface.has(key)) continue
    const p = new T.Vector3().fromArray(points, i).applyMatrix4(t)
    if (!Number.isFinite(p.lengthSq()) || p.lengthSq() > 250000) throw Error('Invalid body cage position.')
    surface.set(key, p)
  }
}
