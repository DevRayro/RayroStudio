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
  pen.save()
  pen.textBaseline = 'middle'
  pen.textAlign = 'center'
  if (code) {
    const y = h * (c.text && c.textPos === 'top' ? 0.195 : 0.154)
    font(pen, u * 0.103, code, w * 0.84, 800)
    pen.fillStyle = '#fff'
    pen.shadowColor = '#030108'
    pen.shadowBlur = u * 0.035
    pen.strokeStyle = '#06030cee'
    pen.lineWidth = u * 0.012
    pen.lineJoin = 'round'
    pen.strokeText(code, w / 2, y)
    pen.fillText(code, w / 2, y)
    pen.shadowBlur = 0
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
    font(pen, u * 0.032, 'OUTFIT PRICE', width - u * 0.016)
    pen.fillText('OUTFIT PRICE', x, y - 0.061 * u)
    font(pen, u * 0.021, 'TOTAL COST', width - u * 0.036)
    pen.fillText('TOTAL COST', x, y + 0.061 * u)
  }
  pen.restore()
}
