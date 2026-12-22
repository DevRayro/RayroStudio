import { visibleKey } from '../shared/textureKey'

// Read only the bounded scanlines that have passed texturePng's CRC, format,
// dimension, decompression size and filter checks. Optional indexing never
// changes a byte of the image that will be sent to Roblox.
function paeth(a: number, b: number, c: number) {
  const da = Math.abs(b - c),
    db = Math.abs(a - c),
    dc = Math.abs(a + b - 2 * c)
  return da <= db && da <= dc ? a : db <= dc ? b : c
}
export function unpackRgba(
  bytes: Uint8Array,
  width: number,
  height: number,
  mode: number,
  palette?: Uint8Array,
  transparency?: Uint8Array,
) {
  const n = [1, 0, 3, 1, 2, 0, 4][mode]
  if (
    !n ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 1024 ||
    height > 1024 ||
    bytes.length !== (width * n + 1) * height
  )
    return
  if (
    (mode === 3 && !palette) ||
    (transparency &&
      (mode === 4 ||
        mode === 6 ||
        (mode === 0 && transparency.length !== 2) ||
        (mode === 2 && transparency.length !== 6)))
  )
    return
  const rowSize = width * n,
    rgba = new Uint8Array(width * height * 4)
  let from = 0,
    to = 0
  let row = new Uint8Array(rowSize),
    previous = new Uint8Array(rowSize)
  for (let y = 0; y < height; y++) {
    const filter = bytes[from++]
    if (filter > 4) return
    for (let i = 0; i < rowSize; i++) {
      const a = i < n ? 0 : row[i - n],
        b = previous[i],
        c = i < n ? 0 : previous[i - n]
      const extra =
        filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >>> 1 : paeth(a, b, c)
      row[i] = bytes[from++] + extra
    }
    if (mode === 6) {
      rgba.set(row, to)
      to += rowSize
    } else
      for (let i = 0; i < rowSize; i += n) {
        const x = row[i]
        if (mode === 3 && palette) {
          if (x * 3 + 2 >= palette.length) return
          rgba[to++] = palette[x * 3]
          rgba[to++] = palette[x * 3 + 1]
          rgba[to++] = palette[x * 3 + 2]
          rgba[to++] = transparency?.[x] ?? 255
        } else if (mode === 2) {
          const g = row[i + 1],
            b = row[i + 2]
          rgba[to++] = x
          rgba[to++] = g
          rgba[to++] = b
          rgba[to++] =
            transparency &&
            !transparency[0] &&
            !transparency[2] &&
            !transparency[4] &&
            x === transparency[1] &&
            g === transparency[3] &&
            b === transparency[5]
              ? 0
              : 255
        } else {
          rgba[to++] = x
          rgba[to++] = x
          rgba[to++] = x
          rgba[to++] =
            mode === 4 ? row[i + 1] : transparency && !transparency[0] && x === transparency[1] ? 0 : 255
        }
      }
    const tmp = previous
    previous = row
    row = tmp
  }
  return rgba
}
export async function scanlineKey(
  bytes: Uint8Array,
  width: number,
  height: number,
  mode: number,
  palette?: Uint8Array,
  transparency?: Uint8Array,
) {
  const rgba = unpackRgba(bytes, width, height, mode, palette, transparency)
  if (rgba) return visibleKey(width, height, rgba)
}
