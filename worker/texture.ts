import { scanlineKey } from './rgba'
import { check } from './roblox'
import { maxSurfaceBytes, maxSurfaceSize } from '../shared/space'

// Canvas exports non-interlaced, 8-bit PNGs. Keep pixel data and colour information only.
// Do this again at dispatch for old drafts saved before the strict checks were introduced.
const invalid = 'Invalid texture. Choose a PNG, JPG or WebP in the workshop.'
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
function crc32(bytes: Uint8Array) {
  let n = 0xffffffff
  for (const byte of bytes) n = (n >>> 8) ^ crcTable[(n ^ byte) & 255]
  return (n ^ 0xffffffff) >>> 0
}

export async function texturePng(
  data: ArrayBuffer,
  index?: { key?: string },
  purpose: 'texture' | 'backdrop' | 'surface' = 'texture',
) {
  const view = new DataView(data)
  const surface = purpose === 'surface'
  check(
    data.byteLength >= 57 &&
      data.byteLength <= (surface ? maxSurfaceBytes : 6_000_000) &&
      view.getUint32(0) === 0x89504e47 &&
      view.getUint32(4) === 0x0d0a1a0a &&
      view.getUint32(8) === 13 &&
      view.getUint32(12) === 0x49484452,
    invalid,
  )
  const width = view.getUint32(16),
    height = view.getUint32(20)
  const mode = view.getUint8(25)
  const channels = [1, 0, 3, 1, 2, 0, 4][mode]
  if (purpose === 'backdrop')
    check(
      width && width <= 1920 && height && height <= 1920 && width * height <= 1920 * 1080,
      'The background image is too big.',
    )
  else if (surface)
    check(
      width && width <= maxSurfaceSize && height && height <= maxSurfaceSize,
      'Accessory texture too large.',
    )
  else
    check(
      width && width <= 1024 && height && height <= 1024,
      'Texture from 1 to 1,024 pixels per expected side.',
    )
  check(channels && view.getUint8(24) === 8 && view.getUint16(26) === 0 && view.getUint8(28) === 0, invalid)
  const encoded = new Uint8Array(data),
    out = new Uint8Array(data.byteLength)
  out.set(encoded.subarray(0, 8))
  const pixels: ArrayBuffer[] = []
  let table: Uint8Array | undefined, alpha: Uint8Array | undefined
  let written = 8,
    palette = false,
    end = false,
    count = 0
  for (let pos = 8; pos < data.byteLength;) {
    check(++count <= 8192 && pos + 12 <= data.byteLength, invalid)
    const n = view.getUint32(pos),
      next = pos + n + 12
    check(next <= data.byteLength, invalid)
    const tag = String.fromCharCode(...encoded.subarray(pos + 4, pos + 8))
    check(
      /^[A-Za-z]{4}$/.test(tag) && crc32(encoded.subarray(pos + 4, next - 4)) === view.getUint32(next - 4),
      invalid,
    )
    if (tag === 'IHDR') check(pos === 8, invalid)
    else if (tag === 'PLTE') {
      check(!palette && !pixels.length && n > 0 && n <= 768 && n % 3 === 0, invalid)
      palette = true
      table = encoded.subarray(pos + 8, next - 4)
    } else if (tag === 'IDAT') {
      check(mode !== 3 || palette, invalid)
      if (n) pixels.push(data.slice(pos + 8, next - 4))
    } else if (tag === 'IEND') {
      check(n === 0 && pixels.length && next === data.byteLength, invalid)
      end = true
    } else if (!['sRGB', 'gAMA', 'cHRM', 'tRNS'].includes(tag)) {
      check(/^[a-z]/.test(tag) && !['acTL', 'fcTL', 'fdAT'].includes(tag), invalid)
      pos = next
      continue
    }
    if (tag === 'tRNS') alpha = encoded.subarray(pos + 8, next - 4)
    out.set(encoded.subarray(pos, next), written)
    written += next - pos
    pos = next
  }
  check(end, invalid)
  // Limit decompression to one filter byte and the pixels of each scanline.
  const row = 1 + width * channels,
    expected = row * height
  const stream = new Blob(pixels).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const rows = index ? new Uint8Array(expected) : undefined
  let offset = 0
  try {
    for (;;) {
      const chunk = await stream.read()
      if (chunk.done) break
      check(offset + chunk.value.length <= expected, invalid)
      for (let i = (row - (offset % row)) % row; i < chunk.value.length; i += row)
        check(chunk.value[i] <= 4, invalid)
      rows?.set(chunk.value, offset)
      offset += chunk.value.length
    }
    check(offset === expected, invalid)
  } catch {
    void stream.cancel().catch(() => {})
    check(false, invalid)
  }
  if (index && rows) index.key = await scanlineKey(rows, width, height, mode, table, alpha)
  return out.buffer.slice(0, written)
}
