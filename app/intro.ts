import { riseEnd, logoBox } from '../shared/renders'
import { displayType } from './captions'
import type { Clip } from './film'
import { loadImage } from './mesh'

type Pen = CanvasRenderingContext2D
// Three box passes approximate a Gaussian at a fixed relative radius. This also
// works in mobile browsers where drawing with a canvas filter does nothing.
function defocus(src: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  const s = 216 / Math.min(src.width, src.height)
  const w = (canvas.width = Math.round(src.width * s))
  const h = (canvas.height = Math.round(src.height * s))
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h)
  const a = pixels.data,
    b = new Uint8ClampedArray(a.length)
  function pass(
    input: Uint8ClampedArray,
    output: Uint8ClampedArray,
    lines: number,
    count: number,
    stride: number,
    step: number,
  ) {
    for (let i = 0; i < lines; i++)
      for (let channel = 0; channel < 3; channel++) {
        const origin = i * stride + channel
        const end = origin + (count - 1) * step
        let sum = 3 * input[origin] + input[origin + step] + input[origin + 2 * step]
        for (let j = origin; j <= end; j += step) {
          output[j] = sum / 5
          sum += input[Math.min(end, j + 3 * step)] - input[Math.max(origin, j - 2 * step)]
        }
      }
  }
  for (let n = 0; n < 3; n++) {
    pass(a, b, h, w, 4 * w, 4)
    pass(b, a, w, h, 4, 4 * w)
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

export class IntroLayer {
  private url = ''
  private image?: Promise<HTMLImageElement>
  private stamp = ''
  private blurred?: HTMLCanvasElement
  has(url = '') {
    return !url || this.url === url
  }
  load(url = '') {
    if (url !== this.url) {
      this.url = url
      this.image = url
        ? loadImage(url).catch((e) => {
            if (this.url === url) {
              this.url = ''
              this.image = undefined
            }
            throw e
          })
        : undefined
    }
    return this.image
  }
  draw(
    pen: Pen,
    card: Clip,
    progress: number,
    picture: HTMLImageElement | undefined,
    outfit: Clip,
    renderFirst: () => void,
  ) {
    const { width: w, height: h } = pen.canvas
    const key = JSON.stringify([w, h, outfit])
    if (!this.blurred || this.stamp !== key) {
      renderFirst()
      this.blurred = defocus(pen.canvas)
      this.stamp = key
    }
    pen.save()
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(this.blurred, 0, 0, w, h)
    if (picture) {
      const b = logoBox(w, h, picture.naturalWidth, picture.naturalHeight, progress)
      pen.drawImage(picture, b.x, b.y, b.width, b.height)
    }
    if ((!picture || progress >= 0.94 * riseEnd) && card.text.trim())
      displayType(pen, card.text.trim(), h * 0.502, true)
    pen.restore()
  }
}
