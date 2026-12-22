// Rasterize Studio's compositing templates once per layer. Integer lookups avoid seams
// at triangle edges and allow the same classic clothing to fit each R6 torso.
export function bakeUV(tris: Float32Array, w: number, h: number, sw: number, sh: number) {
  if (tris.length % 12) throw Error('Modèle de vêtement invalide.')
  const map = new Int32Array(w * h).fill(-1)
  for (let i = 0; i < tris.length; i += 12) {
    const [x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2] = tris.subarray(i, i + 12)
    const det = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
    if (Math.abs(det) < 0.00001) continue
    const left = Math.max(0, Math.floor(Math.min(x0, x1, x2))),
      right = Math.min(w, Math.ceil(Math.max(x0, x1, x2)))
    const top = Math.max(0, Math.floor(Math.min(y0, y1, y2))),
      bottom = Math.min(h, Math.ceil(Math.max(y0, y1, y2)))
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const dx = x + 0.5 - x2,
          dy = y + 0.5 - y2
        const a = ((y1 - y2) * dx + (x2 - x1) * dy) / det
        const b = ((y2 - y0) * dx + (x0 - x2) * dy) / det
        const c = 1 - a - b
        if (a < -0.00001 || b < -0.00001 || c < -0.00001) continue
        const col = Math.min(sw - 1, Math.max(0, Math.floor((a * u0 + b * u1 + c * u2) * sw)))
        const row = Math.min(sh - 1, Math.max(0, Math.floor((a * v0 + b * v1 + c * v2) * sh)))
        map[y * w + x] = col + row * sw
      }
  }
  return map
}
