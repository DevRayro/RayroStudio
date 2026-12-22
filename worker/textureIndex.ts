import { type Job, type Mask, JAPAN, isId, acceptedPNG } from '../shared/model'
import type { KnownImage, TextureIndex } from '../shared/textureKey'
import { texturePng } from './texture'

type Reference = Omit<KnownImage, 'key'>

// Reuse is always explicit. Only a PNG acknowledged by Roblox, the creator's
// original library, or the real template can be suggested. A manually entered
// replacement ID is not proof of what image a previous job actually created.
export function references(profile: string, jobs: Job[], masks: Mask[], template?: string) {
  const map = new Map<string, Reference>()
  function add(item: Reference) {
    if (isId(item.image) && !map.has(item.image)) map.set(item.image, item)
  }
  if (profile === JAPAN) {
    for (const mask of masks)
      add({
        image: mask.texture,
        file: 'texture-' + mask.texture,
        name: mask.name,
        source: 'collection',
        asset: mask.id || undefined,
      })
    if (template)
      add({
        image: template,
        file: 'texture-' + template,
        name: 'Modèle de la place UGC',
        source: 'template',
      })
  }
  for (const job of jobs) {
    if (!job.image || !job.texture || map.has(job.image) || !acceptedPNG(job, profile)) continue
    add({ image: job.image, file: job.texture, name: job.name, source: 'created', asset: job.marketId })
  }
  return map
}

export type TextureCache = { key?: string; revision?: string }
export async function collectKnown(
  refs: Map<string, Reference>,
  read: (file: string) => ArrayBuffer,
  cached: (file: string) => TextureCache | undefined,
  write: (file: string, item: TextureCache) => void,
  limit = 6,
): Promise<TextureIndex> {
  const images: KnownImage[] = []
  let remaining = 0
  for (const item of refs.values()) {
    const file = item.file
    const record = cached(file)
    let key = record?.key
    if (key === undefined) {
      if (limit <= 0) {
        remaining++
        continue
      }
      limit--
      const info: { key?: string } = {}
      try {
        await texturePng(read(file), info)
      } catch {
        // An older library can contain missing images or larger PNGs.
        // Such files remain usable through the normal picker.
      }
      if (cached(file)?.revision !== record?.revision) {
        remaining++
        continue
      }
      key = info.key || ''
      write(file, { ...record, key })
    }
    if (key) images.push({ ...item, key })
  }
  return { images, remaining }
}
