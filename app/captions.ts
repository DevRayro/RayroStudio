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
export function details(pen: Pen, c: Clip) {
  const price = c.showPrice ? priceFor(c) : null
  const code = c.code?.trim()
  if (!code && price === null) return
  const w = pen.canvas.width,
    h = pen.canvas.height,
    u = Math.min(w, h)
  const y = c.text && c.textPos === 'top' ? h * 0.85 : h * 0.1
  pen.save()
  pen.textBaseline = 'middle'
  pen.textAlign = 'center'
  const parts = [
    code ? 'CAC  ' + code : '',
    price === null ? '' : price.toLocaleString('fr-FR') + ' R$',
  ].filter(Boolean)
  const caption = parts.join('   ·   ')
  font(pen, 0.052 * u, caption, w * 0.81, 800)
  const width = pen.measureText(caption).width + 0.099 * u
  pen.fillStyle = '#161425e0'
  pen.beginPath()
  pen.roundRect((w - width) / 2, y - 0.054 * u, width, 0.108 * u, 0.054 * u)
  pen.fill()
  pen.fillStyle = '#fff'
  pen.fillText(caption, w / 2, y + 0.001 * u)
  pen.restore()
}
