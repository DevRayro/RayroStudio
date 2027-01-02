import * as T from 'three'
import { showcaseTurn } from '../shared/stage'
import { cframe } from './skeleton'
import { gunzipSync } from 'fflate'
import { fileUrl } from './state'
import { fromBinary, getBytes, makeTexture, loadImage, disposeTree } from './mesh'
import { bodyIndex, bodyParts, bodySlots, type Assembly, type Clip, type Layer } from './film'
import { bakeUV } from './uv'
import { skeleton, type Body, type Rig } from './skeleton'

type Part =
  | 'girlLeft'
  | 'girlRight'
  | 'womanLeft'
  | 'womanRight'
  | 'girlBody'
  | 'head'
  | 'torso'
  | 'girl'
  | 'woman'
  | 'leftarm'
  | 'rightarm'
  | 'leftleg'
  | 'rightleg'
type Pack = { rig: Rig; parts: Record<Part | Layer, ArrayBuffer>; face: HTMLImageElement }
let request: Promise<Pack> | undefined
const layout = new Map<Layer, Int32Array>()
async function unpack(): Promise<Pack> {
  const bytes = new Uint8Array(await getBytes(fileUrl('r6-studio')))
  if (
    bytes.length > 400000 ||
    bytes.length < 15000 ||
    new DataView(bytes.buffer).getUint32(bytes.length - 4, true) > 600000
  )
    throw Error('The R6 package is not valid.')
  const raw = gunzipSync(bytes)
  const nl = raw.indexOf(10)
  const manifest: Record<string, number> = JSON.parse(new TextDecoder().decode(raw.slice(0, nl)))
  let offset = nl + 1
  const files: Record<string, ArrayBuffer> = {}
  for (const [name, n] of Object.entries(manifest)) {
    if (!Number.isInteger(n) || n <= 0 || offset + n > raw.byteLength) throw Error('Incomplete R6 package.')
    files[name] = raw.slice(offset, offset + n).buffer
    offset += n
  }
  const src = URL.createObjectURL(new Blob([files.face], { type: 'image/png' }))
  try {
    return { rig: JSON.parse(new TextDecoder().decode(files.rig)), parts: files, face: await loadImage(src) }
  } finally {
    URL.revokeObjectURL(src)
  }
}
export function ready() {
  if (!request)
    request = unpack().catch((e) => {
      request = undefined
      throw e
    })
  return request
}
function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')!
}
function overlay(pack: Pack, layer: Layer, image: HTMLImageElement) {
  const w = 1024,
    h = 512
  const [sw, sh] = layer === 'graphic' ? [512, 512] : [585, 559]
  let map = layout.get(layer)
  if (!map) {
    map = bakeUV(new Float32Array(pack.parts[layer]), w, h, sw, sh)
    layout.set(layer, map)
  }
  const source = canvas(sw, sh)
  source.drawImage(image, 0, 0, sw, sh)
  const rgba = new Uint32Array(source.getImageData(0, 0, sw, sh).data.buffer)
  const result = canvas(w, h)
  const imageData = result.createImageData(w, h)
  const buf = new Uint32Array(imageData.data.buffer)
  for (let i = 0; i < map.length; i++) if (map[i] >= 0) buf[i] = rgba[map[i]]
  result.putImageData(imageData, 0, 0)
  return result.canvas
}
export async function avatar(c: Clip, mesh?: ArrayBuffer, mask?: HTMLImageElement) {
  const { skin, top, pants } = c
  const layers = ['pants', 'shirt', 'graphic'] as const
  const [pack, faceImage, images, replacements] = await Promise.all([
    ready(),
    c.face ? loadImage(fileUrl(c.face.file)) : undefined,
    Promise.all(
      layers.map((k) => {
        const ref = c.clothing?.[k]
        return ref ? loadImage(fileUrl(ref.file)) : undefined
      }),
    ),
    Promise.all(
      c.items
        .filter((item) => item.mode === 'body')
        .map(async (item) => {
          const slot = bodySlots[bodyIndex(item.kind)]
          const spec = item.body
          if (!slot || !spec || !item.modelFile) throw Error('Incomplete R6 body part.')
          const [data, base, overlay] = await Promise.all([
            spec.assembly ? undefined : getBytes(fileUrl(item.modelFile)),
            spec.baseFile && loadImage(fileUrl(spec.baseFile)),
            spec.overlayFile && loadImage(fileUrl(spec.overlayFile)),
          ])
          return { slot, spec, data, base, overlay, dynamicHead: item.kind === 79 }
        }),
    ),
  ])
  const actor = skeleton(pack.rig)
  const { root, body, parts, joints, anchors, parents } = actor
  const assemblies = new Map<Body, Assembly>()
  for (const { slot, spec } of replacements) if (spec.assembly) assemblies.set(slot, spec.assembly)
  const custom = new Map(replacements.map((part) => [part.slot, part]))
  for (const [name, position] of Object.entries(custom.get('head')?.spec.sockets ?? {}))
    anchors.get(name)?.position.fromArray(position)
  const arms = [joints.rightarm, joints.leftarm],
    legs = [joints.rightleg, joints.leftleg]
  const mats = new Map<string, T.MeshStandardMaterial>()
  let overlayCanvas: HTMLCanvasElement | undefined
  if (images.some(Boolean)) {
    const ctx = canvas(1024, 512)
    images.forEach((img, i) => {
      if (img) ctx.drawImage(overlay(pack, layers[i], img), 0, 0)
    })
    overlayCanvas = ctx.canvas
  }
  function part(slot: keyof typeof parts, name: Part, base: string) {
    if (assemblies.has(slot)) return
    const replacement = custom.get(slot)
    const geometry = fromBinary(
      replacement?.data ?? (c.classicArms && name === 'woman' ? pack.parts[name].slice(0) : pack.parts[name]),
    )
    if (!replacement && name === 'woman' && c.classicArms) {
      geometry.computeBoundingBox()
      const size = geometry.boundingBox!.getSize(new T.Vector3())
      geometry.center().scale(2 / size.x, 2 / size.y, 1 / size.z)
    }
    const key = replacement ? slot : name === 'head' ? 'head' : base
    let mat = mats.get(key)
    if (!mat) {
      let color = base,
        map: T.Texture | undefined
      // The neutral pose of a DynamicHead includes its own face (or none).
      // Never paint the default smile or the shirt over that original.
      const middle =
        name !== 'head' ? overlayCanvas : replacement?.dynamicHead ? undefined : faceImage || pack.face
      if (middle || replacement?.base || replacement?.overlay) {
        const layers = [replacement?.base, middle, replacement?.overlay]
        const ctx = canvas(
          Math.max(...layers.map((layer) => (layer ? layer.width : 0))),
          Math.max(...layers.map((layer) => (layer ? layer.height : 0))),
        )
        ctx.fillStyle = base
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
        for (const layer of layers) if (layer) ctx.drawImage(layer, 0, 0, ctx.canvas.width, ctx.canvas.height)
        color = '#ffffff'
        map = makeTexture(ctx.canvas)
      }
      mat = new T.MeshStandardMaterial({ color, map: map || null, roughness: 0.86 })
      mats.set(key, mat)
    }
    const piece = new T.Mesh(geometry, mat)
    piece.name = name
    if (replacement?.spec.scale) piece.scale.fromArray(replacement.spec.scale)
    if (replacement?.spec.offset) piece.position.fromArray(replacement.spec.offset)
    parts[slot].add(piece)
    return geometry
  }
  const meshes = bodyParts(c),
    model = meshes.torso
  const chest = part('torso', model, images[1] ? skin : top)
  // Mixed bundles have a different waist height. Bring their true lower edge
  // to the top of the original legs without changing the shape or the skeleton.
  if (chest) {
    chest.computeBoundingBox()
    body.position.y = Math.min(0, -1 - chest.boundingBox!.min.y)
  }

  for (const side of ['left', 'right'] as const) {
    const arm = (side + 'arm') as 'leftarm' | 'rightarm',
      leg = (side + 'leg') as 'leftleg' | 'rightleg'
    const meshName = meshes[arm]
    part(arm, meshName, images[1] ? skin : c.arms || skin)
    part(leg, meshes[leg], images[0] ? skin : pants)
  }
  // Keep the real head behind the accessory just as in the Studio fitting room.
  part('head', 'head', skin)
  const surface = new Map<string, T.Vector3>()
  if (assemblies.size) {
    try {
      const [{ alignBody, alignFloor, putCage }, { bodyChain, bodyTarget }] = await Promise.all([
        import('./segmentedRig'),
        import('./wardrobe'),
      ])
      alignBody(actor, assemblies)
      const colors = {
        head: skin,
        torso: images[1] ? skin : top,
        leftarm: images[1] ? skin : c.arms || skin,
        rightarm: images[1] ? skin : c.arms || skin,
        leftleg: images[0] ? skin : pants,
        rightleg: images[0] ? skin : pants,
      }
      const layers = c.items.some((i) => i.mode === 'layered')
      const classic = images.some(Boolean)
        ? (await import('./r15Layers')).classicLayers(await bodyTarget('r15-atlas'), images)
        : undefined
      for (const [slot, assembly] of assemblies) {
        const group = await bodyChain(assembly, colors[slot], classic?.(slot))
        parts[slot].add(group)
        if (layers) {
          const relative = parts.torso.matrixWorld.clone().invert().multiply(parts[slot].matrixWorld)
          const cages = await Promise.all(
            assembly.pieces.map((p) => (p.target?.file ? bodyTarget(p.target.file) : undefined)),
          )
          cages.forEach((data, index) => {
            if (data) putCage(surface, data, assembly.pieces[index], relative)
          })
        }
      }
      alignFloor(actor)
    } catch (error) {
      disposeTree(root)
      throw error
    }
  }
  if (mask && mesh) {
    const pic = new T.Mesh(
      fromBinary(mesh),
      new T.MeshStandardMaterial({
        map: makeTexture(mask),
        roughness: 0.88,
        alphaTest: 0.1,
        side: T.DoubleSide,
      }),
    )
    // Inverse of template.Handle.FaceCenterAttachment in the creator’s UGC place.
    pic.applyMatrix4(
      cframe([0, 0, 0, -1, 0, -8.742277657347586e-8, 0, 1, 0, 8.742277657347586e-8, 0, -1]).invert(),
    )
    anchors.get('FaceCenterAttachment')!.add(pic)
  }
  const waist = body.position.y
  function pose(frac: number, t: number, c: Clip, angle = c.angle) {
    const phase = t * Math.PI * 2,
      walk = c.pose === 'walk' ? Math.sin(phase * 1.35) : 0
    const idle = c.pose === 'idle'
    const cycle = phase * 0.5
    const breath = idle ? 0.5 - 0.5 * Math.cos(cycle) : 0
    // The reference holds a frontal pose, turns, then holds the front again.
    // Upper-body motion is local to the R6 motors. Feet stay locked to the floor.
    const turn = idle && Math.abs(c.turns) === 1 ? showcaseTurn(frac) : frac
    root.rotation.y =
      T.MathUtils.degToRad(angle) + (c.turns + (c.pose === 'spin' ? 1 : 0)) * turn * 2 * Math.PI
    root.position.y = c.pose === 'float' ? 0.2 + 0.19 * Math.sin(phase * 0.55) : Math.abs(walk) * 0.075
    body.position.y = waist + 0.024 * breath
    body.rotation.set(-0.011 * breath, walk * 0.084 + (idle ? 0.013 * Math.sin(cycle) : 0), 0)
    joints.head.rotation.set(
      0.022 * breath,
      -walk * 0.085 + (idle ? 0.037 * Math.sin(cycle * 0.5) : 0),
      idle ? 0.009 * Math.sin(cycle) : 0,
    )
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1
      legs[i].rotation.set(walk * 0.53 * sign, 0, 0)
      arms[i].rotation.set(
        -walk * 0.5 * sign + (idle ? 0.024 * Math.sin(cycle) * sign : 0),
        0,
        sign * (c.pose === 'float' ? 0.24 : 0),
      )
    }
    if (c.pose === 'wave') arms[1].rotation.set(-0.3, 0, 2.25 + Math.sin(phase * 1.2) * 0.34)
  }
  const classic = {
    upper: model === 'torso' && !custom.has('torso') && !custom.has('leftarm') && !custom.has('rightarm'),
    lower: !custom.has('torso') && !custom.has('leftleg') && !custom.has('rightleg'),
  }
  return { root, pose, parents, anchors, waist, parts, surface, classic }
}
