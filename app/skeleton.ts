import * as T from 'three'
export type Limb = 'head' | 'leftarm' | 'rightarm' | 'leftleg' | 'rightleg'
export type Body = Limb | 'torso'
export type Rig = Record<
  Body,
  { frame: number[]; c0?: number[]; c1?: number[]; attachments: Record<string, number[]> }
>
export function cframe(values: number[]) {
  if (!Array.isArray(values) || values.length !== 12 || !values.every(Number.isFinite))
    throw Error('Invalid Roblox CFrame.')
  const [x, y, z, xx, xy, xz, yx, yy, yz, zx, zy, zz] = values
  return new T.Matrix4().set(xx, xy, xz, x, yx, yy, yz, y, zx, zy, zz, z, 0, 0, 0, 1)
}
function child(parent: T.Object3D, name: string, transform = new T.Matrix4()) {
  const group = new T.Group()
  group.name = name
  group.applyMatrix4(transform)
  parent.add(group)
  return group
}
export function skeleton(rig: Rig) {
  // The XML uses -Z as the viewing direction. Keep every original CFrame, expressed in camera space.
  const forward = new T.Matrix4().makeRotationY(Math.PI)
  const normalize = forward.clone().multiply(cframe(rig.torso.frame).invert())
  const matrices = Object.fromEntries(
    Object.entries(rig).map(([name, node]) => [name, normalize.clone().multiply(cframe(node.frame))]),
  )
  const floor = Math.min(matrices.leftleg.elements[13], matrices.rightleg.elements[13]) - 1
  const root = new T.Group()
  const hips = child(root, 'RootJoint', new T.Matrix4().makeTranslation(0, -floor, 0))
  const body = child(hips, 'Upper body')
  const parts = { torso: child(body, 'Torso', matrices.torso) } as Record<Body, T.Group>
  const joints = {} as Record<Limb, T.Group>
  const anchors = new Map<string, T.Group>()
  for (const name of ['head', 'rightarm', 'leftarm', 'rightleg', 'leftleg'] as const) {
    const mount = forward.clone().multiply(cframe(rig[name].c0!))
    const rest = mount.clone().multiply(cframe(rig[name].c1!).invert())
    // Validate the motor pair against the saved Studio pose before permitting animation.
    if (rest.elements.some((n, k) => Math.abs(n - matrices[name].elements[k]) > 0.0001))
      throw Error('The rig R6 and its joints do not match.')
    const pivot = new T.Matrix4().setPosition(new T.Vector3().setFromMatrixPosition(mount))
    const joint = child(name.endsWith('leg') ? hips : body, name + ' motor', pivot)
    const offset = pivot.clone().invert().multiply(rest)
    parts[name] = child(joint, name, offset)
    joints[name] = joint
  }
  for (const name of Object.keys(parts) as Body[]) {
    for (const [anchor, cf] of Object.entries(rig[name].attachments))
      anchors.set(anchor, child(parts[name], anchor, cframe(cf)))
  }
  // Studio's binary R6 mannequin includes these sockets at the bottom of
  // each two-stud limb. Older R6.rbxmx packs omit them.
  for (const side of ['left', 'right'] as const) {
    for (const [limb, socket] of [
      ['arm', 'Grip'],
      ['leg', 'Foot'],
    ] as const) {
      const name = (side === 'left' ? 'Left' : 'Right') + socket + 'Attachment'
      if (!anchors.has(name))
        anchors.set(name, child(parts[`${side}${limb}`], name, new T.Matrix4().makeTranslation(0, -1, 0)))
    }
  }
  // A legacy Hat weld uses the top of the one-stud R6 Head part.
  anchors.set(
    'LegacyHatAttachment',
    child(parts.head, 'LegacyHatAttachment', new T.Matrix4().makeTranslation(0, 0.5, 0)),
  )
  const parents = {
    Tête: child(parts.head, 'Head mount', forward),
    Visage: child(parts.head, 'Face mount', forward),
    Dos: body,
    Torse: body,
    Taille: body,
    Épaules: body,
    Main: child(parts.rightarm, 'Hand mount', forward),
  }
  return { root, hips, body, parts, joints, anchors, parents }
}
