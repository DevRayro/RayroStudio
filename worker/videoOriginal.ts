import { originalItem, type Original } from '../app/originals'
import { bodyIndex, bodyMatches } from '../app/film'
import { rigidKinds, r6Layer, layeredKinds } from '../app/imports'
import type { Product } from '../shared/model'
import { check, Fault, numeric } from './roblox'
import { videoAsset } from './library'
import type { VideoLogin } from './videoLogin'

const restricted = 'Connect video items in Profiles and access → Roblox.'
type Entry = { until: number; item: Promise<Original> }

// Only authorize dependencies discovered by parsing the actual catalogue
// model on the server. No caller-supplied list of file IDs, URLs or models.
export class VideoOriginals {
  private cache = new Map<string, Entry>()
  constructor(
    private login: VideoLogin,
    private card: (id: string) => Promise<Product>,
  ) {}
  private async lookup(id: string, download: (id: string, kind?: number) => Promise<ArrayBuffer>) {
    const card = await this.card(id)
    const rigid = card.kind !== 10 && rigidKinds.has(card.kind)
    const layered = layeredKinds.has(card.kind)
    check(
      card.id === id && (rigid || layered || bodyIndex(card.kind) >= 0 || r6Layer[card.kind]),
      'Choose a wearable catalogue item.',
    )
    const raw = await download(id, card.kind)
    let item: Original
    try {
      item = originalItem(id, raw)
    } catch (e) {
      throw new Fault(e instanceof Error ? e.message : 'Invalid Roblox model.', 422)
    }
    check(
      item.mount
        ? rigid || (layered && !!item.mount.wrap)
        : item.part
          ? bodyMatches(card.kind, item.kind)
          : card.kind === item.kind,
      'The model and the catalogue entry do not match.',
      422,
    )
    return { ...item, ...card }
  }
  async read(
    group: string,
    input: { item: string; id: string; type: string; wrap?: number; segments?: number },
  ) {
    const item = numeric(input.item),
      id = numeric(input.id)
    const type = input.type
    check(
      (type === 'rbxm' && item === id) || type === 'mesh' || type === 'png',
      'Invalid file type or model ID.',
    )
    const revision = this.login.revision(group)
    check(revision, restricted, 403)
    const active = () => check(revision === this.login.revision(group), restricted, 403)
    const download = async (id: string, kind?: number) => {
      active()
      const data = await videoAsset(
        id,
        async (rejected) => {
          active()
          const token = await this.login.access(group, rejected)
          active()
          return token
        },
        kind,
      )
      active()
      return data
    }
    const key = group + ':' + revision + ':' + item
    let entry = this.cache.get(key)
    if (!entry || entry.until < Date.now()) {
      if (this.cache.size >= 64) this.cache.delete(this.cache.keys().next().value!)
      entry = { until: Date.now() + 10 * 60 * 1000, item: this.lookup(item, download) }
      this.cache.set(key, entry)
      entry.item.catch(() => {
        if (this.cache.get(key) === entry) this.cache.delete(key)
      })
    }
    const model = await entry.item
    active()
    if (type === 'rbxm') {
      // Older open editors cannot deform a cage and would treat the raw
      // handle as a rigid item. Only return it to a compatible player.
      check(!model.mount?.wrap || input.wrap === 1, 'Update the video editor to fit layered clothing.', 422)
      check(!model.part?.assembly || input.segments === 1, 'Update the video editor to fit this body.', 422)
      return Response.json(model)
    }
    const body = model.part?.assembly?.pieces || []
    const pieces = model.mount ? [model.mount, ...(model.mount.pieces || [])] : body
    const allowed =
      type === 'mesh'
        ? [
            model.part?.mesh,
            model.mount?.wrap?.inner,
            model.mount?.wrap?.outer,
            ...body.map((p) => p.target?.mesh),
            ...pieces.map((m) => m.mesh),
          ]
        : [
            model.layerId,
            model.part?.base,
            model.part?.overlay,
            ...pieces.flatMap((m) => [m.texture, ...Object.values(m.maps || {}).map((map) => map.id)]),
          ]
    check(allowed.includes(id), 'This file is not part of this item.', 403)
    const data = await download(id)
    const view = new DataView(data)
    check(
      data.byteLength >= 12 &&
        (type === 'mesh'
          ? /^version \d\./.test(new TextDecoder().decode(data.slice(0, 12)))
          : view.getUint32(0) === 0x89504e47 ||
            view.getUint16(0) === 0xffd8 ||
            (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250)),
      'Roblox returned an unexpected file type for ' + id + '.',
      422,
    )
    return new Response(data, { headers: { 'Content-Type': 'application/octet-stream' } })
  }
}
