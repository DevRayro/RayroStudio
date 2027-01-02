import { expect, test } from 'vitest'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { clip, type EditItem, type Film } from '../app/film'
import { prepareWrap, skinData } from '../app/wrapSource'
import { fitGeometry } from '../app/wrapFit'
import { readWrap, validTarget, wrapFile } from '../shared/wrap'
import { videoProblem } from '../shared/renders'
import { validateFilm } from '../worker/project'
import { videoFiles } from '../worker/videoFiles'
import { savedOriginal } from '../app/originals'

const frame = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
const spec = { inner: '11', outer: '12', reference: frame, cage: frame, bind: frame }
const triangle = Float32Array.from([0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1])
const authored = Uint8Array.from(Array(3).fill([2, 3, 1, 0, 128, 100, 27, 0]).flat())
const controls = [
  0, 0, 0, 0, 0, 0.2, 0, 0, 2, 1, 0, 0, 1, 0, 0, 1, 0, 0.2, 1, 0, 2, 1, 1, 0, 0, 1, 0, 0, 1, 0.2, 0, 1, 2, 1,
  0, 1,
]

test('cage correspondence uses the actual UVs even across reordered or duplicate vertices', () => {
  const target = new Float32Array(1200 * 6)
  for (let i = 0; i < 1200; i++) target.set([i / 1200, 0.25, i / 1200, 0, 2, i % 6], i * 6)
  const cage = (ids: number[], z: number) => {
    const g = new BufferGeometry()
    g.setAttribute(
      'position',
      new Float32BufferAttribute(
        ids.flatMap((i) => [i / 1200, 0, z]),
        3,
      ),
    )
    g.setAttribute(
      'uv',
      new Float32BufferAttribute(
        ids.flatMap((i) => [i / 1200, 0.25]),
        2,
      ),
    )
    return g
  }
  expect(validTarget(target.buffer)).toBe(true)
  const data = prepareWrap(spec, target.buffer, cage([2, 0, 1], 0), cage([1, 0, 2, 2], 0.2), authored)
  const packet = readWrap(data)!
  expect(packet.controls.length).toBe(36)
  expect(packet.controls[6]).toBe(0)
  expect(packet.controls[17]).toBeCloseTo(0.2)
  expect(packet.controls[18]).toBeCloseTo(1 / 1200)
  expect(packet.skin).toEqual(authored)
  expect(() => prepareWrap(spec, target.buffer, cage([2, 0, 1], 0), cage([5, 4, 3], 0.1), authored)).toThrow(
    'match',
  )
  target[4] = NaN
  expect(validTarget(target.buffer)).toBe(false)
})
test('positions fit without losing garment topology, UV or creator bone weights and a second layer fits over the first', () => {
  const data = wrapFile(controls, authored)
  const surface = new Map()
  const shape = fitGeometry(triangle, data, spec, surface, true)
  const { position, uv, skinIndex, skinWeight, normal } = shape.attributes
  expect(position.count).toBe(3)
  expect(position.getZ(0)).toBeCloseTo(2)
  expect(position.getY(2)).toBeCloseTo(1)
  expect(uv.getY(2)).toBe(1)
  expect(normal.getZ(0)).toBeCloseTo(1)
  expect(skinIndex.getX(0)).toBe(2)
  expect(skinWeight.getX(0)).toBeCloseTo(128 / 255)
  expect(surface.size).toBe(3)
  expect(new Set(surface.values()).size).toBe(3)
  const next = fitGeometry(triangle, wrapFile(controls, new Uint8Array(24)), spec, surface)
  expect(next.attributes.position.getX(1)).toBeCloseTo(1)
  expect(next.attributes.position.getY(2)).toBeCloseTo(1)
  expect(next.attributes.position.getZ(0)).toBeCloseTo(2.2)
  expect(next.attributes.skinIndex.getX(0)).toBe(1)
  expect(next.attributes.skinWeight.getX(0)).toBe(1)
  expect(triangle[2]).toBe(0)
})
test('invalid joint indices, mismatched triangles, malformed bodies and excessive sizes fail closed', () => {
  const data = wrapFile(controls, authored)
  expect(readWrap(data.slice(0, -1))).toBeUndefined()
  expect(() => fitGeometry(new Float32Array(8), data, spec, new Map())).toThrow('match')
  const broken = authored.slice()
  broken[0] = 6
  expect(() => wrapFile(controls, broken)).toThrow()
  broken[0] = 1
  broken[4] = 0
  expect(() => wrapFile(controls, broken)).toThrow()
  expect(() => wrapFile([...controls.slice(0, -2), NaN, 0], authored)).toThrow()
  expect(() => wrapFile(controls, new Uint8Array(8 * 60003))).toThrow()
  expect(() => skinData(new ArrayBuffer(16), new BufferGeometry(), 3)).toThrow()
  expect(readWrap(new ArrayBuffer(0))).toBeUndefined()
})
test('the offline plan lists only validated private layers and PBR textures and keeps no extra model fields', async () => {
  const file = () => crypto.randomUUID()
  const modelFile = file(),
    privateFile = file(),
    normal = file(),
    roughness = file(),
    wrap = file()
  const item: EditItem = {
    id: '111',
    name: 'test',
    kind: 67,
    image: '',
    mode: 'layered',
    slot: 'Torse',
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
    modelFile,
    privateFile,
    mount: {
      mesh: '20',
      texture: '21',
      anchor: 'BodyFrontAttachment',
      frame,
      offset: [0, 0, 0],
      scale: [1, 1, 1],
      tint: [1, 1, 1],
      maps: { normal: { id: '22', file: normal }, roughness: { id: '23', file: roughness } },
      wrap: { ...spec, file: wrap },
    },
  }
  const film: Film = { format: '9:16', clips: [{ ...clip(), items: [item] }] }
  const w = item.mount!.wrap!
  Object.assign(w, { extra: 'never-include-this' })
  Object.assign(item.mount!.maps!.normal!, { extra: 'never-include-this' })
  const plan = await videoFiles({ film, quality: 720, fps: 24 }, async () => {
    throw Error('Network access')
  })
  expect(plan.inputs.sort()).toEqual(
    [modelFile, privateFile, normal, roughness, wrap, 'r6-studio'].map((id) => '/api/file/' + id).sort(),
  )
  expect(JSON.stringify(plan.ticket)).not.toContain('never-include-this')
  expect(videoProblem(plan.ticket, false)).toContain('This device')
  expect(videoProblem(plan.ticket, true)).toBe('')
  expect(savedOriginal('111', [film])?.saved).toBe(item)
  item.mode = 'rigid'
  expect(() => validateFilm(film)).toThrow()
  item.mode = 'layered'
  delete w.file
  expect(() => validateFilm(film)).toThrow()
  expect(savedOriginal('111', [film])).toBeUndefined()
  w.file = wrap
  delete item.mount!.maps!.normal!.file
  expect(() => validateFilm(film)).toThrow()
  expect(savedOriginal('111', [film])).toBeUndefined()
})
