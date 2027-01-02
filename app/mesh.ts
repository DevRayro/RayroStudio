import * as T from 'three'
import { fileUrl } from './state'
import { maxSurfaceBytes, maxSurfaceSize } from '../shared/space'
import { plainPng } from './videoSource'
export async function getBytes(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw Error('Inaccessible 3D file. Check your connection.')
  return res.arrayBuffer()
}
export function disposeTree(root: T.Object3D) {
  const seen = new Set<T.Material>()
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      if (o instanceof T.SkinnedMesh) o.skeleton?.dispose()
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!seen.has(m)) {
          seen.add(m)
          m.map?.dispose()
          m.normalMap?.dispose()
          m.metalnessMap?.dispose()
          m.roughnessMap?.dispose()
          m.emissiveMap?.dispose()
          m.dispose()
        }
      }
    }
  })
}
export function makeTexture(image: HTMLImageElement | HTMLCanvasElement, flipY = false) {
  const t = new T.Texture(image)
  t.colorSpace = T.SRGBColorSpace
  t.flipY = flipY
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
export async function loadImage(src: string) {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'sync'
  img.src = src
  try {
    await img.decode()
    // On WebKit, reading an image during decode's own task can still yield
    // a transparent raster. Let the browser hand off a frame before using
    // it in a canvas or GPU texture. Background exports may not get RAF.
    await new Promise<void>((ready) => {
      const done = () => {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        ready()
      }
      const timer = window.setTimeout(done, 60)
      const frame = requestAnimationFrame(done)
    })
  } catch {
    throw Error('Could not load this image. Check its format or access.')
  }
  return img
}
export function fromBinary(buffer: ArrayBuffer) {
  const data = new T.InterleavedBuffer(new Float32Array(buffer), 8)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0))
  geo.setAttribute('uv', new T.InterleavedBufferAttribute(data, 2, 3))
  geo.setAttribute('normal', new T.InterleavedBufferAttribute(data, 3, 5))
  return geo
}
let base: Promise<ArrayBuffer> | undefined
export async function baseModel() {
  if (!base)
    base = getBytes(fileUrl('template-mesh')).catch((e) => {
      base = undefined
      throw e
    })
  return base
}
export async function masked(texture: string, model?: ArrayBuffer) {
  const [buf, img] = await Promise.all([model || baseModel(), loadImage(texture)])
  const geometry = fromBinary(buf)
  return new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      map: makeTexture(img),
      roughness: 0.82,
      metalness: 0,
      alphaTest: 0.1,
      side: T.DoubleSide,
    }),
  )
}
export function lights(scene: T.Object3D) {
  scene.add(new T.HemisphereLight(0xfffbff, 0xd1cbe7, 1.85))
  const key = new T.DirectionalLight(0xfff8f2, 1.85)
  key.position.set(3, 5, 5)
  const fill = new T.DirectionalLight(0xf1f1ff, 0.75)
  fill.position.set(-5, 1, 4)
  const rim = new T.DirectionalLight(0xfff6f7, 2.1)
  rim.position.set(-3, 4, -4)
  scene.add(key, fill, rim)
}
export async function parseModel(f: File) {
  if (f.size > 8000000) throw Error('Maximum 8 MB model.')
  let obj: T.Object3D
  const glb = f.name.toLowerCase().endsWith('.glb')
  if (glb) {
    const data = await f.arrayBuffer()
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
    const manager = new T.LoadingManager()
    manager.setURLModifier((url) => {
      if (!url.startsWith('blob:') && !url.startsWith('data:'))
        throw Error('External references are prohibited.')
      return url
    })
    obj = (await new GLTFLoader(manager).parseAsync(data, '')).scene
  } else if (f.name.toLowerCase().endsWith('.obj')) {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    obj = new OBJLoader().parse(await f.text())
  } else throw Error('Choose an OBJ or GLB file.')
  obj.updateMatrixWorld(true)
  const box = new T.Box3().setFromObject(obj)
  const size = box.getSize(new T.Vector3())
  const center = box.getCenter(new T.Vector3())
  const scale = 1.21037 / Math.max(size.x, size.y, size.z)
  const data: number[] = []
  try {
    obj.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      if (o instanceof T.SkinnedMesh) throw Error('Use only one rigid mesh.')
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
      g.applyMatrix4(o.matrixWorld)
      if (!g.attributes.normal) g.computeVertexNormals()
      const { position, uv, normal } = g.attributes
      if (!uv || !position) throw Error('The mesh shall contain UV coordinates.')
      if (data.length / 8 + position.count > 12000) throw Error('The mesh exceeds 4,000 triangles.')
      for (let i = 0; i < position.count; i++) {
        data.push(
          (position.getX(i) - center.x) * scale,
          (position.getY(i) - center.y) * scale,
          (position.getZ(i) - center.z) * scale,
          uv.getX(i),
          glb ? uv.getY(i) : 1 - uv.getY(i),
          normal.getX(i),
          normal.getY(i),
          normal.getZ(i),
        )
      }
      g.dispose()
    })
    if (!data.length || data.length % 24 || !data.every(Number.isFinite)) throw Error('Invalid geometry.')
    return new Float32Array(data).buffer
  } finally {
    disposeTree(obj)
  }
}
export async function png(f: File) {
  return raster(f, false)
}
export async function backdropPng(f: File) {
  return raster(f, true)
}
export async function surfacePng(f: File) {
  return raster(f, false, true)
}
async function raster(f: File, backdrop: boolean, surface = false) {
  if (f.size > 16000000) throw Error('Maximum 16MB image.')
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) throw Error('Choose a PNG, JPG or WebP image.')
  const src = URL.createObjectURL(f)
  const canvas = document.createElement('canvas')
  try {
    const img = await loadImage(src)
    if (img.width * img.height > 22000000) throw Error('Choose a smaller image.')
    if (surface && Math.max(img.width, img.height) > maxSurfaceSize)
      throw Error('Maximum accessory texture size is 2048 × 2048.')
    if (surface && f.type === 'image/png' && f.size <= maxSurfaceBytes && plainPng(await f.arrayBuffer()))
      return f
    let s = backdrop
      ? Math.min(
          1,
          1920 / Math.max(img.width, img.height),
          Math.sqrt((1920 * 1080) / (img.width * img.height)),
        )
      : surface
        ? 1
        : Math.min(1, 1024 / Math.max(img.width, img.height))
    for (let i = 0; i < 3; i++) {
      const dimension = backdrop ? Math.floor : Math.round
      canvas.width = Math.max(1, dimension(img.width * s))
      canvas.height = Math.max(1, dimension(img.height * s))
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error('PNG conversion failed.'))), 'image/png'),
      )
      if (surface && blob.size > maxSurfaceBytes) throw Error('Maximum accessory texture size is 12 MB.')
      if (!backdrop || blob.size <= 6000000) return blob
      s *= Math.sqrt(5250000 / blob.size)
    }
    throw Error('Image of background too heavy. Choose a smaller image.')
  } finally {
    canvas.width = 0
    URL.revokeObjectURL(src)
  }
}
