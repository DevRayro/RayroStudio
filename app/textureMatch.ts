import { type KnownImage, type TextureIndex, visibleKey } from '../shared/textureKey'
import { api, fileUrl } from './state'
import { loadImage } from './mesh'

// This comparison runs locally before any user's new PNG is sent to Rayro.
// Never make editing or submission depend on the availability of the index.
async function lookup(profile: string, stop: () => boolean) {
  let last = Infinity
  let found: KnownImage[] = []
  try {
    while (!stop()) {
      const index = await api<TextureIndex>('known-textures', undefined, profile)
      found = index.images
      if (!index.remaining || index.remaining >= last) return found
      last = index.remaining
    }
  } catch {
    /* Suggestions are optional. */
  }
  return found
}
export function knownImages(profile: string, timeout = 3300) {
  let finished = false
  let timer: number
  const limit = new Promise<KnownImage[]>((ok) => {
    timer = window.setTimeout(() => ok([]), timeout)
  })
  return Promise.race([lookup(profile, () => finished), limit]).finally(() => {
    finished = true
    clearTimeout(timer)
  })
}
async function pixels(src: string) {
  const img = await loadImage(src)
  const { naturalWidth: w, naturalHeight: h } = img
  if (!w || !h || w > 1024 || h > 1024) throw Error('Dimensions non prises en charge')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, w, h).data
  canvas.width = 0
  return { w, h, data }
}
export async function identity(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const { w, h, data } = await pixels(url)
    return await visibleKey(w, h, data)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function equivalents(blob: Blob, key: string, images: KnownImage[]) {
  const matching = images.filter((i) => i.key === key)
  if (!matching.length) return []
  // Independently confirm the decoded pixels on this device. A matching
  // fingerprint is only a hint, never a reason to switch the image silently.
  const src = URL.createObjectURL(blob)
  try {
    const reference = await pixels(src)
    const result: KnownImage[] = []
    const checked = new Map<string, boolean>()
    for (const candidate of matching.slice(0, 6)) {
      const id = candidate.file
      if (!/^(?:texture-[1-9]\d{0,15}|[a-f0-9-]{36})$/.test(id)) continue
      if (!checked.has(id)) {
        try {
          const original = await pixels(fileUrl(id))
          checked.set(
            id,
            original.w === reference.w && original.h === reference.h && same(reference.data, original.data),
          )
        } catch {
          checked.set(id, false)
        }
      }
      if (checked.get(id)) result.push(candidate)
    }
    return result
  } finally {
    URL.revokeObjectURL(src)
  }
}
function same(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
