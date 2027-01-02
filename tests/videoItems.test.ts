import { expect, test, vi } from 'vitest'
import * as T from 'three'
import { bodyMatches, clip, type EditItem, type Film } from '../app/film'
import { appearance, describe as fit } from '../app/fit'
import { glassesHeight, initialFit, necklaceDepth } from '../app/classicFit'
import { surfaceAlpha } from '../app/surfaceAlpha'
import { geometryData } from '../app/geometryData'
import { sources } from '../app/imports'
import { characterMesh, originalItem, savedOriginal } from '../app/originals'
import { model, type Node } from '../app/rbxm'
import { wardrobe } from '../worker/library'
import { validateFilm } from '../worker/project'
import { videoFiles } from '../worker/videoFiles'

const rotation = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const identity = [0, 0, 0, ...rotation]
const tool = (): Node[] => [
  { id: 1, parent: -1, kind: 'Tool', props: { Name: 'Tool', Grip: identity } },
  {
    id: 2,
    parent: 1,
    kind: 'MeshPart',
    props: { Name: 'Handle', MeshId: 'rbxassetid://25', TextureID: '27', CFrame: [8, 2, 3, ...rotation] },
  },
  { id: 3, parent: 1, kind: 'Part', props: { Name: 'Blade', CFrame: [9, 5, 3, ...rotation] } },
  { id: 4, parent: 3, kind: 'SpecialMesh', props: { MeshId: '26', TextureId: '27', Offset: [0, 1, 0] } },
]

test('only a buried necklace gets a reversible depth adjustment on the classic chest', () => {
  const mount = {
    anchor: 'NeckAttachment',
    mesh: '42',
    texture: '43',
    frame: identity.slice(),
    scale: [1, 1, 1],
    offset: [0, 0, 0],
    tint: [1, 1, 1],
  }
  const record = { kind: 43, mount }
  const model = new T.Group()
  const shape = new T.BoxGeometry(0.5, 0.2, 0.04)
  const paint = new T.MeshBasicMaterial()
  const pendant = new T.Mesh(shape, paint)
  model.position.set(0, -0.25, -0.1)
  pendant.position.z = -0.25
  model.add(pendant)
  const before = shape.attributes.position.array.slice()
  expect(necklaceDepth(record, model)).toBe(0.2)
  expect(shape.attributes.position.array).toEqual(before)
  expect(mount.frame).toEqual(identity)
  expect(pendant.position.z).toBe(-0.25)
  expect(necklaceDepth({ ...record, kind: 44 }, model)).toBe(0)
  expect(necklaceDepth({ ...record, mount: { ...mount, anchor: 'BodyFrontAttachment' } }, model)).toBe(0)
  pendant.position.x = 0.85
  expect(necklaceDepth(record, model)).toBe(0)
  pendant.position.set(0, 0, -0.45)
  expect(necklaceDepth(record, model)).toBe(0)
  pendant.position.set(0, 0, 0)
  expect(necklaceDepth(record, model)).toBe(0)
  shape.dispose()
  paint.dispose()
})
test('item and bundle IDs remain distinct, and only the requested bundle supplies assets', async () => {
  expect(sources('https://www.roblox.com/fr/bundles/15/test bundle:15 15')).toEqual([
    { type: 'bundle', id: '15' },
    { type: 'item', id: '15' },
  ])
  expect(() => sources('https://example.com/bundles/15')).toThrow()
  expect(() => sources('https://www.roblox.com/share?code=12345&type=AvatarItemDetails')).toThrow(
    'numeric ID',
  )
  expect(sources('https://www.roblox.com/fr/catalog/12345/My-Hat?ref=mobile')).toEqual([
    { type: 'item', id: '12345' },
  ])
  const data = {
    id: 15,
    name: 'Test',
    items: [
      { id: 42, type: 'UserOutfit', name: 'Preview', assetType: 8 },
      { id: 29, type: 'Asset', name: 'Left arm', assetType: 29 },
      { id: 14488197116, type: 'Asset', name: 'Faceless', assetType: 79 },
      { id: 99, type: 'Asset', name: 'Animation', assetType: 24 },
    ],
  }
  const fetcher = vi.fn(async (url: string) =>
    Response.json(url.startsWith('https://catalog.roblox.com/') ? data : { data: [] }),
  )
  vi.stubGlobal('fetch', fetcher)
  try {
    const bundle = await wardrobe('bundle', '15')
    expect(fetcher.mock.calls[0][0]).toBe('https://catalog.roblox.com/v1/bundles/15/details')
    expect(bundle.assets).toEqual([
      { id: '29', kind: 29, name: 'Left arm', image: '', price: null },
      { id: '14488197116', kind: 79, name: 'Faceless', image: '', price: null },
    ])
    expect(bundle.skipped).toBe(1)
    Object.assign(data, {
      bundleType: 'DynamicHead',
      items: [data.items[2], { id: 100, type: 'Asset', name: 'Mood', assetType: 78 }],
    })
    const head = await wardrobe('bundle', '15')
    expect(head.skipped).toBe(0)
    expect(head.assets.map((x) => x.kind)).toEqual([79])
    await expect(wardrobe('bundle', '16')).rejects.toThrow('bundle')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a republished accessory keeps its delivered mesh, never its template listing', () => {
  const data = `<roblox version="4"><Item class="Accessory"><Properties>
    <int64 name="SourceAssetId">15801583332</int64></Properties>
    <Item class="Part"><Properties><string name="Name">Handle</string></Properties>
    <Item class="SpecialMesh"><Properties><Content name="MeshId"><url>rbxassetid://15801841305</url></Content></Properties></Item>
    <Item class="Attachment"><Properties><string name="Name">FaceFrontAttachment</string>
    <Vector3 name="Position"><X>0</X><Y>0</Y><Z>0</Z></Vector3></Properties></Item>
    </Item></Item></roblox>`
  const item = originalItem('15801851063', new TextEncoder().encode(data).buffer)
  expect(item).toMatchObject({
    id: '15801851063',
    mount: { mesh: '15801841305', anchor: 'FaceFrontAttachment' },
  })
  expect(JSON.stringify(item)).not.toContain('15801583332')
})

test('R6 body part enums map to the right catalogue limbs and keep both clothing layers', () => {
  const left = {
    id: 1,
    parent: -1,
    kind: 'CharacterMesh',
    props: { BodyPart: 2, MeshId: 11, BaseTextureId: 12, OverlayTextureId: 13 },
  }
  expect(characterMesh([left])).toMatchObject({ kind: 29, part: { mesh: '11', base: '12', overlay: '13' } })
  left.props.BodyPart = 3
  expect(characterMesh([left])?.kind).toBe(28)
  expect(() => characterMesh([left, left])).toThrow('single')
  const head = characterMesh([
    {
      id: 1,
      parent: -1,
      kind: 'SpecialMesh',
      props: { MeshId: '11', Scale: [1, 1.1, 1], TextureId: 'rbxassetid://0' },
    },
    { id: 2, parent: 1, kind: 'Vector3Value', props: { Name: 'HatAttachment', Value: [0, 0.75, 0] } },
    { id: 3, parent: 9, kind: 'Vector3Value', props: { Name: 'HatAttachment', Value: [1, 0, 0] } },
  ])
  expect(head).toMatchObject({
    kind: 17,
    part: { scale: [1, 1.1, 1], sockets: { HatAttachment: [0, 0.75, 0] } },
  })
  expect(head?.part.base).toBeUndefined()
})

test('tools keep every original part relative to the handle and reject ambiguous or layered files', () => {
  expect(fit(tool())).toMatchObject({
    anchor: 'RightGripAttachment',
    mesh: '25',
    texture: '27',
    pieces: [{ mesh: '26', texture: '27', offset: [0, 1, 0], frame: [1, 3, 0, ...rotation] }],
  })
  const nodes = tool()
  delete nodes[2].props.CFrame
  expect(() => fit(nodes)).toThrow('transform')
  nodes[2].parent = 99
  expect(() => fit(nodes)).toThrow('hierarchy')
  expect(() => fit([...tool(), tool()[0]])).toThrow('single')
  expect(() => fit([...tool(), { id: 5, parent: 2, kind: 'WrapLayer', props: {} }])).toThrow('R15')
  const bad = tool()
  bad[1].props.TextureID = 'https://example.com/texture'
  expect(() => fit(bad)).toThrow('texture')
})

test('only the author-provided inner and outer cages and material maps are used', () => {
  const nodes = tool().slice(0, 2)
  nodes[0].kind = 'Accessory'
  nodes[1].kind = 'MeshPart'
  nodes.push({
    id: 3,
    parent: 2,
    kind: 'Attachment',
    props: { Name: 'BodyFrontAttachment', CFrame: identity },
  })
  nodes.push({
    id: 4,
    parent: 2,
    kind: 'WrapLayer',
    props: {
      ReferenceMeshContent: 'rbxassetid://500',
      CageMeshId: 'rbxassetid://501',
      CageOrigin: identity,
      ReferenceOrigin: identity,
    },
  })
  nodes.push({
    id: 5,
    parent: 2,
    kind: 'SurfaceAppearance',
    props: {
      ColorMap: 'rbxassetid://502',
      NormalMapContent: 'rbxassetid://503',
      RoughnessMap: 'rbxassetid://504',
    },
  })
  const mount = fit(nodes)
  expect(mount).toMatchObject({
    texture: '502',
    wrap: { inner: '500', outer: '501', cage: identity, reference: identity },
    maps: { normal: { id: '503' }, roughness: { id: '504' } },
  })
  nodes[3].props.CageMeshId = 'https://invalid.example/501'
  expect(() => fit(nodes)).toThrow('cages')
})

test('opaque parts keep RGB under zero alpha while authored cutouts and overlays stay distinct', () => {
  const part = tool()[1]
  part.props.Color3uint8 = [0.2, 0.3, 0.9]
  const surface: Node = { id: 4, parent: 2, kind: 'SurfaceAppearance', props: { ColorMap: '123' } }
  const make = (spec: ReturnType<typeof appearance>) =>
    surfaceAlpha(new T.MeshStandardMaterial({ map: new T.Texture() }), spec)
  const original = make(appearance(part, []))
  expect(original.alphaTest).toBe(0)
  expect(original.transparent).toBe(false)
  expect(original.map!.premultiplyAlpha).toBe(false)
  const overlay = appearance(part, [surface])
  expect(overlay).toMatchObject({ alphaMode: 0, partColor: [0.2, 0.3, 0.9] })
  const first = make(overlay)
  surface.props.AlphaMode = '2'
  const second = make(appearance(part, [surface]))
  expect(first.customProgramCacheKey()).not.toBe(second.customProgramCacheKey())
  surface.props.AlphaMode = 3
  expect(make(appearance(part, [surface])).alphaTest).toBe(0)
  surface.props.AlphaMode = 1
  const cutout = make(appearance(part, [surface]))
  expect(cutout.alphaTest).toBeGreaterThan(0)
  expect(cutout.transparent).toBe(false)
  part.props.Transparency = '0.25'
  const translucent = make(appearance(part, [surface]))
  expect(translucent.transparent).toBe(true)
  expect(translucent.opacity).toBe(0.75)
  surface.props.AlphaMode = 4
  expect(() => appearance(part, [surface])).toThrow('alpha')
  part.props.Transparency = -0.1
  expect(() => appearance(part, [])).toThrow('transparency')
})

test('project validation preserves valid surface modes and rejects invalid alpha controls', () => {
  const film = outfit()
  const m = film.clips[0].items[0].mount!
  Object.assign(m, { alphaMode: 0, partColor: [0.6, 0.1, 0.9], opacity: 0.65 })
  validateFilm(film)
  m.opacity = NaN
  expect(() => validateFilm(film)).toThrow()
  m.opacity = 1
  m.alphaMode = 2
  expect(() => validateFilm(film)).toThrow()
  delete m.partColor
  validateFilm(film)
  Object.assign(m, { alphaMode: 99 })
  expect(() => validateFilm(film)).toThrow()
})

test('the stored triangles keep absolute coordinates, UVs and normals and exclude lower LODs', () => {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([8, 1, 3, 10, 1, 3, 8, 4, 3], 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2))
  geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  geo.setIndex([1, 2, 0, 0, 1, 2])
  geo.setDrawRange(0, 3)
  expect(Array.from(geometryData(geo, 1))).toEqual([
    10, 1, 3, 1, 0, 0, 0, 1, 8, 4, 3, 0, 1, 0, 0, 1, 8, 1, 3, 0, 0, 0, 0, 1,
  ])
  geo.setIndex([0, 0, 0])
  expect(() => geometryData(geo, 1)).toThrow('triangles')
  geo.deleteAttribute('uv')
  expect(() => geometryData(geo, 1)).toThrow('UV')
})

const outfit = (): Film => {
  const texture = crypto.randomUUID()
  const mount = fit(tool())
  mount.pieces![0].modelFile = crypto.randomUUID()
  mount.pieces![0].privateFile = texture
  const accessory: EditItem = {
    id: '44',
    name: 'Private tool',
    image: '',
    kind: 19,
    mode: 'rigid',
    slot: 'Main',
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
    mount,
    modelFile: crypto.randomUUID(),
    privateFile: texture,
  }
  const body: EditItem = {
    id: '45',
    name: 'Private head',
    image: '',
    kind: 17,
    mode: 'body',
    slot: 'Tête',
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
    body: { mesh: '31', base: '27', baseFile: texture, sockets: { HatAttachment: [0, 1, 0] } },
    modelFile: crypto.randomUUID(),
  }
  return { format: '9:16', clips: [{ ...clip(), items: [accessory, body] }] }
}

function spectacleFrame() {
  const shot = outfit().clips[0]
  const [entry, head] = shot.items
  const mount = entry.mount!
  delete mount.pieces
  mount.anchor = 'FaceFrontAttachment'
  entry.kind = 42
  entry.slot = 'Visage'
  const standards = {
    frame: identity,
    attachments: { FaceFrontAttachment: [0, 0, -0.6, ...rotation], FaceCenterAttachment: identity },
  }
  const model = new T.Group()
  const mat = new T.MeshBasicMaterial()
  const pieces: T.Mesh[] = []
  function add(w: number, h: number, d: number, x: number, y: number, z: number) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    model.add(mesh)
    pieces.push(mesh)
    return mesh
  }
  for (const sign of [-1, 1]) add(0.18, 0.25, 0.03, sign * 0.2, -0.065, -0.04)
  const bridge = add(0.06, 0.06, 0.03, 0, 0, -0.04)
  const temples = [-1, 1].map((sign) => add(0.04, 0.06, 0.86, sign * 0.59, 0.05, 0.47))
  const dispose = () => {
    pieces.forEach((mesh) => mesh.geometry.dispose())
    mat.dispose()
  }
  return { shot, entry, head, mount, standards, model, bridge, temples, dispose }
}

test('aligns a low pair of glasses in real head space and preserves the creator frame', () => {
  const { entry, mount, standards, model, bridge, temples, dispose } = spectacleFrame()
  const original = JSON.stringify(entry)
  const suggest = () => glassesHeight(entry, model, standards)
  expect(suggest()).toBe(0.35)
  expect(JSON.stringify(entry)).toBe(original)
  model.position.y = 0.3
  expect(suggest()).toBe(0)
  model.position.y = 0
  model.remove(bridge)
  expect(suggest()).toBe(0)
  model.add(bridge)
  bridge.scale.y = 4
  expect(suggest()).toBe(0)
  bridge.scale.y = 1
  model.remove(temples[1])
  expect(suggest()).toBe(0)
  model.add(temples[1])
  mount.anchor = 'FaceCenterAttachment'
  expect(suggest()).toBe(0)
  model.position.z = -0.6
  expect(suggest()).toBe(0.35)
  temples.forEach((side) => (side.position.y += 0.08))
  expect(suggest()).toBe(0.3)
  mount.anchor = 'HatAttachment'
  expect(suggest()).toBe(0)
  dispose()
})

test('applies new glasses height only after the final default head and face are known', () => {
  const { shot, entry, head, model, standards, dispose } = spectacleFrame()
  const adjust = initialFit(entry, model, standards)!
  dispose()
  expect(entry.y).toBe(0)
  adjust(shot)
  expect(entry.y).toBe(0)
  head.kind = 79
  adjust(shot)
  expect(entry.y).toBe(0)
  shot.items = [entry]
  shot.face = { file: crypto.randomUUID(), name: 'Custom face' }
  adjust(shot)
  expect(entry.y).toBe(0)
  delete shot.face
  for (const layer of [
    { ...entry, mode: 'mask' as const, kind: 8 },
    { ...entry, kind: 76 },
    { ...entry, kind: 42 },
  ]) {
    shot.items = [entry, layer]
    adjust(shot)
    expect(entry.y).toBe(0)
  }
  shot.items = [entry]
  adjust(shot)
  expect(entry.y).toBe(0.35)
  expect([entry.scale, entry.z, entry.angle]).toEqual([1, 0, 0])
})

test('reusing an ID requires a saved original instead of a thumbnail or an unrelated item', () => {
  const film = outfit()
  const [tool, body] = film.clips[0].items
  const old = outfit()
  const [partial, head] = old.clips[0].items
  partial.mount!.pieces![0].privateFile = undefined
  head.body!.baseFile = undefined
  old.clips[0].items.push({ ...tool, mode: 'poster' }, { ...tool, modelFile: undefined })
  expect(savedOriginal('44', [old])).toBeUndefined()
  expect(savedOriginal('45', [old])).toBeUndefined()
  expect(savedOriginal('44', [old, film])?.saved).toBe(tool)
  expect(savedOriginal('45', [film])?.saved).toBe(body)
  expect(savedOriginal('27', [film])).toBeUndefined()
  film.clips[0].clothing = { shirt: { id: '72', name: 'shirt', file: crypto.randomUUID() } }
  expect(savedOriginal('72', [film])?.garment?.file).toBe(film.clips[0].clothing.shirt?.file)
})

test('a dynamic head uses its exact R6 mesh and sockets and replaces the classic head slot', async () => {
  expect(bodyMatches(79, 17)).toBe(true)
  expect(bodyMatches(79, 27)).toBe(false)
  expect(bodyMatches(79, 8)).toBe(false)
  expect(bodyMatches(8, 42)).toBe(false)
  const film = outfit()
  const head = film.clips[0].items[1]
  head.kind = 79
  head.body!.scale = [1, 1, 1]
  const job = await videoFiles(
    { film, quality: 720, fps: 24 },
    vi.fn(async () => 'unused'),
  )
  expect(job.ticket.film.clips[0].items[1]).toMatchObject({
    kind: 79,
    body: head.body,
    modelFile: head.modelFile,
  })
  film.clips[0].items.push({ ...head, kind: 17, id: '46' })
  expect(() => validateFilm(film)).toThrow()
})

test('a saved outfit exports with private geometry, shared textures and no Roblox dependency', async () => {
  const film = outfit()
  const [item, head] = film.clips[0].items
  const piece = item.mount!.pieces![0]
  const key = vi.fn(async () => 'unused')
  const job = await videoFiles({ film, quality: 720, fps: 24 }, key)
  expect(key).not.toHaveBeenCalled()
  expect(job.inputs.sort()).toEqual(
    ['r6-studio', item.modelFile, piece.modelFile, item.privateFile, head.modelFile]
      .map((x) => '/api/file/' + x)
      .sort(),
  )
  expect(job.ticket.film.clips[0].items[0].mount?.pieces?.[0]).toEqual(piece)
  expect(job.ticket.film.clips[0].items[1].body).toEqual(head.body)
  expect(JSON.stringify(job)).not.toContain('Private')
  piece.privateFile = undefined
  expect(() => validateFilm(film)).toThrow()
  piece.privateFile = item.privateFile
  film.clips[0].items.push(head)
  expect(() => validateFilm(film)).toThrow()
  film.clips[0].items.pop()
  head.body!.sockets!.Invalid = [0, 0, 0]
  expect(() => validateFilm(film)).toThrow()
})

test('the same bounded XML reader works in the editor and server without DOM or external entities', () => {
  const read = (raw: string) => model(new TextEncoder().encode(raw).buffer)
  const data = `<roblox version="4"><Item class="Accessory"><Properties><string name="Name"><![CDATA[Crown & Snow]]></string>
  <int64 name="SourceAssetId">111769587084929</int64></Properties>
  <Item class="MeshPart"><Properties><string name="Name">Handle</string>
  <Content name="MeshId"><url>rbxassetid://117966279385629</url></Content><Color3uint8 name="Color3uint8">16711935</Color3uint8></Properties>
  <Item class="Attachment"><Properties><string name="Name">HatAttachment</string>
  <CoordinateFrame name="CFrame"><X>0</X><Y>-0.1</Y><Z>0</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame>
  </Properties></Item></Item></Item></roblox>`
  const list = read(data)
  expect(list.map((n) => n.parent)).toEqual([-1, 0, 1])
  expect(list[0].props.Name).toBe('Crown & Snow')
  expect(fit(list)).toMatchObject({
    mesh: '117966279385629',
    anchor: 'HatAttachment',
    frame: [0, -0.1, 0, ...rotation],
    tint: [1, 0, 1],
  })
  expect(() => read(data.slice(0, -2))).toThrow('unreadable')
  expect(() => read('<!DOCTYPE roblox SYSTEM "https://example.com/record">' + data)).toThrow('unreadable')
  expect(() => read('<roblox>' + '<Item>'.repeat(129) + '</Item>'.repeat(129) + '</roblox>')).toThrow(
    'unreadable',
  )
})
