// Match the rendered 8-bit texture, not the file, date, name, or PNG compression.
// The dimensions are included. RGB hidden behind fully transparent pixels
// cannot change what the wearer sees. Quantize like a premultiplied canvas.
export async function visibleKey(width: number, height: number, rgba: Uint8Array | Uint8ClampedArray) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 1024 ||
    height > 1024 ||
    rgba.length !== width * height * 4
  )
    throw Error('Dimensions de texture invalides.')
  const data = new Uint8Array(rgba.length + 4)
  const header = new DataView(data.buffer)
  header.setUint16(0, width)
  header.setUint16(2, height)
  data.set(rgba, 4)
  for (let i = 4; i < data.length; i += 4) {
    const alpha = data[i + 3]
    if (alpha === 255) continue
    for (let j = i; j < i + 3; j++) data[j] = Math.round((data[j] * alpha) / 255)
  }
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', data))))
}

export type KnownImage = {
  image: string
  name: string
  file: string
  key: string
  source: 'collection' | 'template' | 'created'
  asset?: string
}
export type TextureIndex = { images: KnownImage[]; remaining: number }
