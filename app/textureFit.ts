export type Fit = {
  x: number
  y: number
  scale: number
  angle: number
  shape: 'stretch' | 'cover' | 'contain'
  flip: boolean
  extend: boolean
}
export const size = 1024
export const originalFit = (): Fit => ({
  x: 0,
  y: 0,
  scale: 1,
  angle: 0,
  shape: 'stretch',
  flip: false,
  extend: true,
})
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const move = (fit: Fit, x: number, y: number) => {
  fit.x = clamp(x, -size, size)
  fit.y = clamp(y, -size, size)
}
export type Touch = { x: number; y: number }
export const distance = (a: Touch, b: Touch) => Math.hypot(a.x - b.x, a.y - b.y)
export const center = (a: Touch, b: Touch) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export function pinch(fit: Fit, before: Touch, after: Touch, anchor: Touch) {
  const initial = distance(before, anchor)
  const updated = distance(after, anchor)
  if (initial < 8 || updated < 8) return
  const factor = clamp((fit.scale * updated) / initial, 0.25, 3) / fit.scale
  const first = center(before, anchor),
    next = center(after, anchor)
  // All coordinates are in output pixels relative to the centre. Preserve
  // the texel under the two fingertips when moving them together.
  move(fit, next.x + (fit.x - first.x) * factor, next.y + (fit.y - first.y) * factor)
  fit.scale *= factor
}
export function dimensions(source: { width: number; height: number }, fit: Fit) {
  const ratio = source.width / source.height
  if (!Number.isFinite(ratio) || ratio <= 0) throw Error('Dimensions de texture invalides.')
  const side = size * fit.scale
  if (fit.shape === 'stretch') return { width: side, height: side }
  const landscape = ratio >= 1
  const wide = (fit.shape === 'cover') === landscape
  return wide ? { width: side * ratio, height: side } : { width: side, height: side / ratio }
}

type Raster = { width: number; height: number; data: Uint8ClampedArray }
// Draw one continuous surface. Compositing nine separately antialiased pieces
// leaves translucent seams when they meet at a fractional pixel or an angle.
export function extendPixels(source: Raster, target: Raster, fit: Fit, width: number, height: number) {
  const theta = (fit.angle * Math.PI) / 180
  const cos = Math.cos(theta),
    sin = Math.sin(theta)
  const c = size / target.width
  const u = (source.width / width) * (fit.flip ? -1 : 1),
    v = source.height / height
  const du = c * cos * u,
    dv = -c * sin * v
  const left = c * 0.5 - size * 0.5 - fit.x,
    top = c * 0.5 - size * 0.5 - fit.y
  const lastX = source.width - 1,
    lastY = source.height - 1
  const a = source.data,
    b = target.data
  const src = new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4),
    dst = new Uint32Array(b.buffer, b.byteOffset, b.byteLength / 4)
  let i = 0
  for (let row = 0; row < target.height; row++) {
    const y = top + c * row
    let sx = (cos * left + sin * y) * u + lastX / 2,
      sy = (cos * y - sin * left) * v + lastY / 2
    for (let col = 0; col < target.width; col++, i++, sx += du, sy += dv) {
      const x0 = clamp(sx, 0, lastX),
        y0 = clamp(sy, 0, lastY)
      const x1 = Math.floor(x0),
        y1 = Math.floor(y0)
      const p = x1 + y1 * source.width,
        q = x1 === lastX ? p : p + 1,
        r = y1 === lastY ? p : p + source.width,
        s = r + (q - p)
      if (src[p] === src[q] && src[p] === src[r] && src[p] === src[s]) {
        dst[i] = src[p]
        continue
      }
      const dx = x0 - x1,
        dy = y0 - y1
      // Interpolate premultiplied colours. Invisible RGB must never darken a
      // soft edge, and extending semi-transparent pixels must not stack alpha.
      const wa = (1 - dx) * (1 - dy) * a[4 * p + 3],
        wb = dx * (1 - dy) * a[4 * q + 3],
        wc = (1 - dx) * dy * a[4 * r + 3],
        wd = dx * dy * a[4 * s + 3]
      const alpha = wa + wb + wc + wd
      if (alpha < 0.5) {
        dst[i] = 0
        continue
      }
      for (let channel = 0; channel < 3; channel++)
        b[4 * i + channel] =
          (wa * a[4 * p + channel] +
            wb * a[4 * q + channel] +
            wc * a[4 * r + channel] +
            wd * a[4 * s + channel]) /
          alpha
      b[4 * i + 3] = alpha
    }
  }
}
const samples = new WeakMap<HTMLImageElement, ImageData>()
function sample(image: HTMLImageElement, width: number, height: number) {
  // Let the browser prefilter sharp reductions. Use the same UV extent no
  // matter which source resolution is used for preview or download.
  const mip = (pixels: number, out: number) => {
    let length = Math.min(pixels, 1024)
    while (length > Math.max(1, out * 2)) length = Math.ceil(length / 2)
    return length
  }
  const w = mip(image.naturalWidth, width),
    h = mip(image.naturalHeight, height)
  const existing = samples.get(image)
  if (existing?.width === w && existing.height === h) return existing
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, w, h)
  const result = c.getImageData(0, 0, w, h)
  samples.set(image, result)
  canvas.width = canvas.height = 1
  return result
}

export function paint(target: HTMLCanvasElement, image: HTMLImageElement, fit: Fit) {
  const c = target.getContext('2d')!
  c.clearRect(0, 0, target.width, target.height)
  c.save()
  const ratio = target.width / size
  const { width: w, height: h } = dimensions(image, fit)
  if (fit.extend && (fit.x !== 0 || fit.y !== 0 || fit.angle % 90 !== 0 || w < size || h < size)) {
    c.restore()
    const result = c.createImageData(target.width, target.height)
    extendPixels(sample(image, w * ratio, h * ratio), result, fit, w, h)
    c.putImageData(result, 0, 0)
    return
  }
  c.scale(ratio, ratio)
  c.translate(size / 2 + fit.x, size / 2 + fit.y)
  c.rotate((fit.angle * Math.PI) / 180)
  if (fit.flip) c.scale(-1, 1)
  c.translate(-w / 2, -h / 2)
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, w, h)
  c.restore()
}

type Triangle = [number, number, number, number, number, number]
export function unwrap(buffer: ArrayBuffer) {
  const f = new Float32Array(buffer)
  if (!f.length || f.length % 24 || f.length > 12000 * 8) throw Error('Maillage UV illisible.')
  const triangles: Triangle[] = []
  let outside = false
  for (let i = 0; i < f.length; i += 24) {
    const t: Triangle = [f[i + 3], f[i + 4], f[i + 11], f[i + 12], f[i + 19], f[i + 20]]
    if (!t.every(Number.isFinite)) throw Error('Repères UV non valides.')
    if (t.some((x) => x < -0.00001 || x > 1.00001)) outside = true
    const [a, b, c, d, e, h] = t
    // Ignore faces that project to less than a hundredth of a pixel.
    if (Math.abs((c - a) * (h - b) - (d - b) * (e - a)) > 2e-8) triangles.push(t)
  }
  if (!triangles.length) throw Error('Aucune surface UV utilisable sur ce modèle.')
  return { triangles, outside }
}
export function drawGuide(canvas: HTMLCanvasElement, triangles: Triangle[], coverage = false, stroke = 1.6) {
  const side = canvas.width,
    c = canvas.getContext('2d')!
  c.clearRect(0, 0, side, side)
  c.beginPath()
  for (const [a, b, d, e, f, g] of triangles) {
    c.moveTo(a * side, b * side)
    c.lineTo(d * side, e * side)
    c.lineTo(f * side, g * side)
    c.closePath()
  }
  if (coverage) {
    c.fillStyle = '#fff'
    c.fill()
  } else {
    c.strokeStyle = '#ffffffaa'
    c.lineWidth = stroke * 2.06
    c.stroke()
    c.strokeStyle = '#5131D5'
    c.lineWidth = stroke
    c.stroke()
  }
}
// Inspect the visible UV islands only. Empty margins have no impact on the
// accessory. The 3D preview uses the same 0.1 alpha threshold.
export function transparency(coverage: Uint8ClampedArray, rgba: Uint8ClampedArray) {
  let visible = 0,
    hidden = 0,
    soft = 0
  for (let i = 3; i < coverage.length; i += 4) {
    if (coverage[i] < 128) continue
    visible++
    if (rgba[i] < 26) hidden++
    else if (rgba[i] < 250) soft++
  }
  return { hidden: visible ? hidden / visible : 0, soft: visible ? soft / visible : 0 }
}
export function asPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Échec de création du PNG.'))), 'image/png'),
  )
}
