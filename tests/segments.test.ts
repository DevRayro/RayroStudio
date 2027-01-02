import { expect, test } from 'vitest'
import type { Node } from '../app/rbxm'
import { segmentedBody } from '../app/segments'
import { originalItem } from '../app/originals'
import * as T from 'three'
import { clip, type EditItem, type Film } from '../app/film'
import { savedOriginal } from '../app/originals'
import { alignBody, alignFloor, putCage } from '../app/segmentedRig'
import { skeleton } from '../app/skeleton'
import { atlasMagic, readAtlas } from '../shared/atlas'
import { validateFilm } from '../worker/project'
import { videoFiles } from '../worker/videoFiles'

const frame = (x: number, y: number, z = 0) => [x, y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1]
const arm = (side = 'Left') => {
  const nodes: Node[] = []
  function part(kind: string, parent: number, Name: string, props: Node['props'] = {}) {
    const id = nodes.length
    nodes.push({ id, parent, kind, props: { Name, ...props } })
    return id
  }
  const folder = part('Folder', -1, 'R15ArtistIntent')
  const piece = (name: string, mesh: string) =>
    part('MeshPart', folder, side + name, {
      MeshContent: 'rbxassetid://' + mesh,
      TextureID: '22',
      CFrame: frame(50, 100),
    })
  const joint = (owner: number, name: string, y: number) =>
    part('Attachment', owner, side + name + 'RigAttachment', { CFrame: frame(0, y) })
  const upper = piece('UpperArm', '121')
  const lower = piece('LowerArm', '122')
  const hand = piece('Hand', '123')
  joint(upper, 'Shoulder', 0.4)
  joint(upper, 'Elbow', -0.4)
  joint(lower, 'Elbow', 0.4)
  joint(lower, 'Wrist', -0.4)
  joint(hand, 'Wrist', 0.1)
  part('Attachment', hand, side + 'GripAttachment', { CFrame: frame(0, -0.05) })
  part('WrapTarget', hand, 'Target', { CageMeshId: '144', CageOrigin: frame(0, 0.2) })
  const second = part('Folder', -1, 'R15Fixed')
  part('MeshPart', second, side + 'UpperArm', { MeshId: '999' })
  return nodes
}
test('a complete R15 arm follows the coincident shoulder, elbow and wrist joints from one folder', () => {
  const limb = segmentedBody(arm())!
  expect(limb.kind).toBe(29)
  const assembly = limb.part.assembly!
  expect(assembly.pieces.map((p) => p.mesh)).toEqual(['121', '122', '123'])
  expect(assembly.pieces.map((p) => p.frame[0])).toEqual([0, 0, 0])
  expect(assembly.pieces[0].frame[1]).toBeCloseTo(-0.4)
  expect(assembly.pieces[1].frame[1]).toBeCloseTo(-1.2)
  expect(assembly.pieces[2].frame[1]).toBeCloseTo(-1.7)
  expect(assembly.pieces[2].target).toEqual({ mesh: '144', frame: frame(0, 0.2) })
  expect(assembly.sockets.LeftGripAttachment[1]).toBeCloseTo(-1.75)
  expect(segmentedBody(arm('Right'))?.kind).toBe(28)
})
test('unrelated accessories, missing limbs and malformed joints cannot become a body part', () => {
  const nodes = arm()
  expect(segmentedBody([])).toBeUndefined()
  expect(() => segmentedBody([...nodes, { ...nodes[0], id: 501 }])).toThrow('Ambiguous body folder')
  const target = nodes.find((p) => p.kind === 'WrapTarget')!
  expect(() => segmentedBody([...nodes, { ...target, id: 502 }])).toThrow('Ambiguous body cage')
  expect(() => segmentedBody(nodes.filter((p) => p.props.Name !== 'LeftHand'))).toThrow('incomplete')
  expect(() => segmentedBody(nodes.filter((p) => p.props.Name !== 'LeftElbowRigAttachment'))).toThrow(
    'Missing',
  )
  const wrist = nodes.find((p) => p.props.Name === 'LeftWristRigAttachment')!
  expect(() => segmentedBody([...nodes, wrist])).toThrow('Ambiguous')
  wrist.props.CFrame = Array(12).fill(0)
  expect(() => segmentedBody(nodes)).toThrow('rotation')
})
test('an original R6 body in the same catalogue file stays preferred', () => {
  const doc =
    '<roblox version="4"><Item class="Folder"><Properties><string name="Name">R15ArtistIntent</string></Properties><Item class="MeshPart"><Properties><string name="Name">UpperTorso</string></Properties></Item></Item><Item class="CharacterMesh"><Properties><token name="BodyPart">1</token><int64 name="MeshId">581</int64></Properties></Item></roblox>'
  const result = originalItem('12', new TextEncoder().encode(doc).buffer)
  expect(result.part?.mesh).toBe('581')
  expect(result.part?.assembly).toBeUndefined()
})

test('body sockets and original cage points remain relative to an animated joint', () => {
  const node = (x: number, y: number) => ({
    frame: frame(x, y),
    c0: frame(x, y),
    c1: frame(0, 0),
    attachments: {},
  })
  const rig = skeleton({
    torso: node(0, 0),
    leftleg: node(-0.5, -2),
    rightleg: node(0.5, -2),
    head: node(0, 1.5),
    leftarm: node(-1.5, 0),
    rightarm: node(1.5, 0),
  })
  const original = segmentedBody(arm())!.part.assembly!
  const torso = { pieces: [], sockets: { LeftShoulderRigAttachment: frame(-1.1, 0.9) } }
  alignBody(
    rig,
    new Map([
      ['torso', torso],
      ['leftarm', original],
    ]),
  )
  const grip = rig.anchors.get('LeftGripAttachment')!
  expect(grip.parent).toBe(rig.parts.leftarm)
  const relative = rig.parts.torso.matrixWorld.clone().invert().multiply(rig.parts.leftarm.matrixWorld)
  const surface = new Map()
  const triangle = new Float32Array(24)
  triangle[3] = 0.1
  putCage(surface, triangle.buffer, original.pieces[2], relative)
  expect(surface.size).toBe(2)
  expect(surface.get('10000,0').y).toBeCloseTo(-0.6)
  const base = grip.getWorldPosition(new T.Vector3())
  rig.joints.leftarm.rotation.z = Math.PI / 2
  expect(grip.getWorldPosition(new T.Vector3()).distanceTo(base)).toBeCloseTo(1.75 * Math.SQRT2)
  rig.parts.leftleg.add(new T.Mesh(new T.BoxGeometry(1, 3, 1)))
  alignFloor(rig)
  expect(new T.Box3().setFromObject(rig.parts.leftleg).min.y).toBeCloseTo(0)
})

test('saved R15 pieces require all original meshes, typed sockets and garment maps', async () => {
  const body = segmentedBody(arm())!.part
  const a = body.assembly!
  const texture = crypto.randomUUID()
  for (const piece of a.pieces) {
    piece.modelFile = crypto.randomUUID()
    piece.privateFile = texture
    if (piece.target) piece.target.file = crypto.randomUUID()
  }
  const item: EditItem = {
    id: '123',
    name: 'Private name',
    image: '',
    mode: 'body',
    kind: 29,
    slot: 'Torse',
    body,
    modelFile: a.pieces[0].modelFile,
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
  }
  const film: Film = {
    format: '9:16',
    clips: [{ ...clip(), items: [item], clothing: { shirt: { name: 'Shirt', file: crypto.randomUUID() } } }],
  }
  validateFilm(film)
  expect(savedOriginal('123', [film])?.saved).toBe(item)
  const target = a.pieces[2].target!
  Object.assign(target, { privateData: 'secret' })
  const plan = await videoFiles({ film, quality: 720, fps: 24 }, () => {
    throw Error('Network access')
  })
  expect(plan.inputs).toContain('/api/file/r15-atlas')
  expect(plan.inputs).not.toContain('/api/file/' + target.file)
  for (const part of a.pieces) expect(plan.inputs).toContain('/api/file/' + part.modelFile)
  expect(plan.inputs.filter((k) => k === '/api/file/' + texture)).toHaveLength(1)
  expect(JSON.stringify(plan.ticket)).not.toMatch(/secret|Private name/)
  a.sockets.HatAttachment = frame(0, 0)
  expect(() => validateFilm(film)).toThrow()
  delete a.sockets.HatAttachment
  delete target.file
  expect(() => validateFilm(film)).toThrow()
  expect(savedOriginal('123', [film])).toBeUndefined()
  a.pieces.pop()
  expect(() => validateFilm(film)).toThrow()
})
test('templates reject unknown layouts, excessive dimensions and truncated data', () => {
  const data = new ArrayBuffer(16 + 4 * 36)
  const header = new Uint32Array(data, 0, 4)
  header.set([atlasMagic, 12, 12, 12])
  expect(readAtlas(data)?.length).toBe(3)
  expect(readAtlas(data.slice(0, -4))).toBeUndefined()
  const table = new Float32Array(data, 16)
  table[3] = 1.01
  expect(readAtlas(data)).toBeUndefined()
  table[3] = 1
  table[1] = NaN
  expect(readAtlas(data)).toBeUndefined()
  table[1] = 999999
  expect(readAtlas(data)).toBeUndefined()
  header.set([atlasMagic, 4, 0, 32])
  expect(readAtlas(data)).toBeUndefined()
})
