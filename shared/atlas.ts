// Private Studio templates for the R15 torso and the two limb sides.
// Each triangle has three (pixel X, pixel Y, source U, source V) vertices.
export const atlasSizes = [
  [388, 268],
  [264, 284],
  [264, 284],
] as const
export const atlasMagic = 0x56353152
export function readAtlas(data: ArrayBuffer) {
  if (data.byteLength < 16 || data.byteLength > 150_000 || data.byteLength % 4) return
  const [signature, ...sizes] = new Uint32Array(data, 0, 4)
  if (
    signature !== atlasMagic ||
    sizes.some((n) => n < 12 || n % 12 !== 0) ||
    16 + 4 * sizes.reduce((a, b) => a + b, 0) !== data.byteLength
  )
    return
  let offset = 16
  const layouts: Float32Array[] = []
  for (const [i, n] of sizes.entries()) {
    const points = new Float32Array(data, offset, n)
    const [w, h] = atlasSizes[i]
    for (let k = 0; k < n; k += 4) {
      if (!(
        points[k] >= -0.1 &&
        points[k] <= w + 0.1 &&
        points[k + 1] >= -0.1 &&
        points[k + 1] <= h + 0.1 &&
        points[k + 2] >= 0 &&
        points[k + 2] <= 1 &&
        points[k + 3] >= 0 &&
        points[k + 3] <= 1
      ))
        return
    }
    layouts.push(points)
    offset += n * 4
  }
  return layouts
}
