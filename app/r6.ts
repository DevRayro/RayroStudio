import * as T from 'three'
import { gunzipSync } from 'fflate'
import { fileUrl } from './state'
import { fromBinary, getBytes, makeTexture, loadImage } from './mesh'
import { bodyParts, type Clip, type Layer } from './film'
import { bakeUV } from './uv'
import { skeleton, type Rig } from './skeleton'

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
    throw Error('Le pack R6 n’est pas valide.')
  const raw = gunzipSync(bytes)
  const nl = raw.indexOf(10)
  const manifest: Record<string, number> = JSON.parse(new TextDecoder().decode(raw.slice(0, nl)))
  let offset = nl + 1
  const files: Record<string, ArrayBuffer> = {}
  for (const [name, n] of Object.entries(manifest)) {
    if (!Number.isInteger(n) || n <= 0 || offset + n > raw.byteLength) throw Error('Pack R6 incomplet.')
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
  const [pack, faceImage, images] = await Promise.all([
    ready(),
    c.face ? loadImage(fileUrl(c.face.file)) : undefined,
    Promise.all(
      layers.map((k) => {
        const ref = c.clothing?.[k]
        return ref ? loadImage(fileUrl(ref.file)) : undefined
      }),
    ),
  ])
  const { root, body, parts, joints, anchors, parents } = skeleton(pack.rig)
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
  function part(parent: T.Group, name: Part, base: string) {
    const geometry = fromBinary(
      c.classicArms && name === 'woman' ? pack.parts[name].slice(0) : pack.parts[name],
    )
    if (name === 'woman' && c.classicArms) {
      geometry.computeBoundingBox()
      const size = geometry.boundingBox!.getSize(new T.Vector3())
      geometry.center().scale(2 / size.x, 2 / size.y, 1 / size.z)
    }
    const key = name === 'head' ? 'head' : base
    let mat = mats.get(key)
    if (!mat) {
      let color = base,
        map: T.Texture | undefined
      if (name === 'head' || overlayCanvas) {
        const face = name === 'head',
          ctx = canvas(face ? 256 : 1024, face ? 256 : 512)
        ctx.fillStyle = base
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
        ctx.drawImage(
          face ? faceImage || pack.face : overlayCanvas!,
          0,
          0,
          ctx.canvas.width,
          ctx.canvas.height,
        )
        color = '#ffffff'
        map = makeTexture(ctx.canvas)
      }
      mat = new T.MeshStandardMaterial({ color, map: map || null, roughness: 0.86 })
      mats.set(key, mat)
    }
    const piece = new T.Mesh(geometry, mat)
    piece.name = name
    parent.add(piece)
    return geometry
  }
  const meshes = bodyParts(c),
    model = meshes.torso
  const chest = part(parts.torso, model, images[1] ? skin : top)
  // Mixed bundles have a different waist height. Bring their true lower edge
  // to the top of the original legs without changing the shape or the skeleton.
  chest.computeBoundingBox()
  body.position.y = Math.min(0, -1 - chest.boundingBox!.min.y)

  for (const side of ['left', 'right'] as const) {
    const arm = (side + 'arm') as 'leftarm' | 'rightarm',
      leg = (side + 'leg') as 'leftleg' | 'rightleg'
    const meshName = meshes[arm]
    part(parts[arm], meshName, images[1] ? skin : c.arms || skin)
    part(parts[leg], meshes[leg], images[0] ? skin : pants)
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
    pic.rotation.y = Math.PI
    anchors.get('FaceCenterAttachment')!.add(pic)
  } else part(parts.head, 'head', skin)
  function pose(frac: number, t: number, c: Clip, angle = c.angle) {
    const phase = t * Math.PI * 2,
      walk = c.pose === 'walk' ? Math.sin(phase * 1.35) : 0
    const breath = c.pose === 'static' ? 0 : Math.sin(phase * 0.55)
    root.rotation.y =
      (angle * Math.PI) / 180 + (c.turns + (c.pose === 'spin' ? 1 : 0)) * frac * 2 * Math.PI + breath * 0.017
    root.position.y = c.pose === 'float' ? 0.2 + 0.19 * breath : Math.abs(walk) * 0.075
    body.rotation.y = walk * 0.084
    joints.head.rotation.set(0.025 * breath, -walk * 0.085, 0.027 * breath)
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1
      legs[i].rotation.set(walk * 0.53 * sign, 0, 0)
      arms[i].rotation.set(-walk * 0.5 * sign + 0.021 * breath, 0, sign * (c.pose === 'float' ? 0.24 : 0))
    }
    if (c.pose === 'wave') arms[1].rotation.set(-0.3, 0, 2.25 + Math.sin(phase * 1.2) * 0.34)
  }
  return { root, pose, parents, anchors, waist: body.position.y }
}
