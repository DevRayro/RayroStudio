import { letters } from './lettering'
import { priceFor, type Clip } from './film'

type Pen = CanvasRenderingContext2D
function font(pen: Pen, size: number, string: string, limit: number, weight = 800) {
  pen.font = weight + ' ' + size + 'px Manrope, sans-serif'
  const ratio = Math.min(1, limit / Math.max(1, pen.measureText(string).width))
  if (ratio < 1) pen.font = weight + ' ' + size * ratio + 'px Manrope, sans-serif'
}
export function slate(pen: Pen, c: Clip, f: number, picture?: HTMLImageElement) {
  const w = pen.canvas.width,
    h = pen.canvas.height,
    u = Math.min(w, h)
  pen.save()
  const t = 1 - (1 - Math.min(1, (f * c.duration) / 0.52)) ** 3
  pen.translate(w / 2, h / 2 + u * (1 - t) * 0.055)
  pen.globalAlpha = t
  pen.textBaseline = 'middle'
  pen.textAlign = 'center'
  if (picture) {
    const sw = picture.naturalWidth,
      sh = picture.naturalHeight
    const ratio = Math.min((w * 0.8) / sw, (u * 0.43) / sh)
    const dw = sw * ratio,
      dh = sh * ratio
    const y = -u * 0.105
    pen.save()
    pen.shadowColor = '#08042033'
    pen.shadowBlur = 0.045 * u
    pen.fillStyle = '#fffd'
    pen.beginPath()
    pen.roundRect(-dw / 2, y - dh / 2, dw, dh, 0.05 * u)
    pen.fill()
    pen.clip()
    pen.drawImage(picture, -dw / 2, y - dh / 2, dw, dh)
    pen.restore()
  }
  pen.fillStyle = c.ink
  const y = picture ? u * 0.215 : -u * 0.055
  font(pen, 0.105 * u, c.text, w * 0.87)
  pen.fillText(c.text, 0, y, w * 0.87)
  if (c.subtitle) {
    font(pen, 0.044 * u, c.subtitle, w * 0.85, 650)
    pen.globalAlpha = t * 0.87
    pen.fillText(c.subtitle, 0, y + 0.105 * u, w * 0.85)
  }
  pen.restore()
}
// Use the measured cap height instead of the em box. The two overlays share the
// same type, outline and shadow at preview and export resolutions.
export function displayType(pen: Pen, text: string, middle: number, title = false) {
  const { width: w, height: h } = pen.canvas
  const u = Math.min(w, h)
  pen.save()
  const vector = letters(text)
  const cap = u * (title ? 0.124 : 0.0747)
  const limit = w * (title ? 0.705 : 0.84)
  pen.translate(w / 2, middle)
  pen.fillStyle = '#fff'
  pen.strokeStyle = '#000'
  pen.lineJoin = 'round'
  pen.shadowColor = '#000'
  if (vector) {
    const scale = Math.min(cap / 80, limit / vector.width)
    pen.scale(scale, scale)
    pen.translate(-vector.width / 2, -40)
    pen.shadowBlur = scale * (title ? 25 : 38)
    pen.lineWidth = 11
    pen.stroke(vector.path)
    pen.stroke(vector.path)
    pen.fill(vector.path, 'evenodd')
    pen.shadowBlur = 0
    pen.fill(vector.path, 'evenodd')
    pen.restore()
    return
  }
  pen.font = '900 ' + u * (title ? 0.177 : 0.107) + 'px OutfitDisplay, sans-serif'
  pen.textAlign = 'center'
  pen.textBaseline = 'alphabetic'
  const metrics = pen.measureText(text)
  const scale = Math.min(1, limit / Math.max(1, metrics.width))
  pen.scale(scale * (title ? 1 : 0.948), scale)
  const y = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2
  pen.shadowBlur = u * 0.036 * scale
  pen.lineWidth = u * (title ? 0.019 : 0.011)
  pen.strokeText(text, 0, y)
  pen.strokeText(text, 0, y)
  pen.fillText(text, 0, y)
  pen.shadowBlur = 0
  pen.fillText(text, 0, y)
  pen.restore()
}
export function details(pen: Pen, c: Clip, hideCode = false) {
  const price = c.showPrice ? priceFor(c) : null
  const code = hideCode ? '' : c.code?.trim()
  const label = code && /^[a-f0-9]{6}$/i.test(code) ? code.toUpperCase() : code
  if (!code && price === null) return
  const w = pen.canvas.width,
    h = pen.canvas.height,
    u = Math.min(w, h)
  pen.save()
  pen.textBaseline = 'middle'
  pen.textAlign = 'center'
  if (label) {
    const y = h * (c.text && c.textPos === 'top' ? 0.195 : 0.154)
    displayType(pen, label, y)
  }
  if (price !== null) {
    const amount = price.toLocaleString('en-US') + ' R$'
    font(pen, u * 0.048, amount, w * 0.68)
    const width = Math.max(u * 0.286, pen.measureText(amount).width + u * 0.068)
    const x = w * 0.5,
      y = c.text && c.textPos === 'bottom' ? h * 0.839 : h * 0.877
    pen.fillStyle = '#140f19ab'
    pen.beginPath()
    pen.roundRect(x - width / 2, y - 0.087 * u, width, 0.174 * u, 0.013 * u)
    pen.fill()
    pen.fillStyle = '#ffffff38'
    pen.beginPath()
    pen.roundRect(x - width / 2 + 0.011 * u, y - 0.036 * u, width - 0.022 * u, 0.074 * u, 0.008 * u)
    pen.fill()
    pen.fillStyle = '#fff'
    pen.fillText(amount, x, y)
    font(pen, u * 0.039, 'OUTFIT PRICE', width - u * 0.016)
    pen.fillText('OUTFIT PRICE', x, y - 0.061 * u)
    font(pen, u * 0.023, 'TOTAL COST', width - u * 0.036)
    pen.fillText('TOTAL COST', x, y + 0.061 * u)
  }
  pen.restore()
}
