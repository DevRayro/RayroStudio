import type { Body } from './skeleton'
import { bakeUV } from './uv'
import { atlasSizes, readAtlas } from '../shared/atlas'

// R15 segments share one template for a limb, with a different layout on
// each side. The torso uses the top part of both classic clothing images.
const maps = new Map<number, Int32Array>()
function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')!
}
export function classicLayers(data: ArrayBuffer, images: (HTMLImageElement | undefined)[]) {
  const tables = readAtlas(data)
  if (!tables) throw Error('Missing Studio clothing maps.')
  const [pants, shirt, graphic] = images
  return (slot: Body) => {
    if (slot === 'head') return
    const index = slot === 'torso' ? 0 : slot.startsWith('left') ? 1 : 2
    const layers = index === 0 ? [pants, shirt] : [slot.endsWith('leg') ? pants : shirt]
    if (!layers.some(Boolean) && !(index === 0 && graphic)) return
    const [w, h] = atlasSizes[index]
    const sw = 585,
      sh = 559
    let map = maps.get(index)
    if (!map) {
      map = bakeUV(tables[index], w, h, sw, sh)
      maps.set(index, map)
    }
    const source = canvas(sw, sh)
    for (const layer of layers) if (layer) source.drawImage(layer, 0, 0, sw, sh)
    const rgba = new Uint32Array(source.getImageData(0, 0, sw, sh).data.buffer)
    const out = canvas(w, h)
    const pixels = out.createImageData(w, h)
    const dest = new Uint32Array(pixels.data.buffer)
    for (let i = 0; i < map.length; i++) if (map[i] >= 0) dest[i] = rgba[map[i]]
    out.putImageData(pixels, 0, 0)
    if (index === 0 && graphic) out.drawImage(graphic, 2, 70, 128, 128)
    return out.canvas
  }
}
