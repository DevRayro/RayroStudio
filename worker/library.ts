import { check, cloud, Fault, images, numeric, remote } from './roblox'
import { isId, type Product } from '../shared/model'

const bytesMax = 12_000_000
export function guardCDN(s: unknown) {
  check(typeof s === 'string' && s.length < 5000, 'Adresse de média absente.')
  const u = new URL(s)
  check(
    u.protocol === 'https:' &&
      /^([a-z0-9-]+\.)+rbxcdn\.com$/.test(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password,
    'Adresse de média refusée.',
  )
  return u.href
}
export async function collect(res: Response, max = bytesMax) {
  check(res.body && +(res.headers.get('content-length') || 0) <= max, 'Fichier trop volumineux.', 413)
  const stream = res.body.getReader(),
    blocks: Uint8Array[] = []
  let length = 0
  while (true) {
    const chunk = await stream.read()
    if (chunk.done) break
    length += chunk.value.byteLength
    if (length > max) {
      await stream.cancel()
      throw new Fault('Fichier trop volumineux.', 413)
    }
    blocks.push(chunk.value)
  }
  check(length > 0, 'Fichier vide.')
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const block of blocks) {
    bytes.set(block, offset)
    offset += block.byteLength
  }
  return bytes.buffer
}
async function retrieve(url: string) {
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(18000) })
  if (res.status === 429) throw new Fault('Roblox limite les requêtes. Réessaie dans une minute.', 429)
  return res
}
export async function readAsset(id: string, credentials?: () => Promise<string>) {
  numeric(id)
  // Free assets may be readable without any key. Only the authenticated assets API receives credentials.
  let response = await retrieve('https://assetdelivery.roblox.com/v1/asset/?id=' + id)
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    response = await retrieve(guardCDN(response.headers.get('location')))
  }
  if (!response.ok && credentials) {
    const key = await credentials()
    const info = await remote(
      cloud + 'asset-delivery-api/v1/assetId/' + id,
      { headers: { 'x-api-key': key } },
      'Fichier Roblox',
    )
    response = await retrieve(guardCDN(info.location))
  }
  check(response.ok, 'Accès au fichier refusé par Roblox. Vérifie la clé et les droits de lecture.', 403)
  const bytes = await collect(response)
  const sample = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  if (sample[0] === 31 && sample[1] === 139) {
    const decoded = new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip'))
    return collect(new Response(decoded))
  }
  return bytes
}

export type Wardrobe = {
  name: string
  colors: Partial<Record<'skin' | 'arms' | 'pants' | 'top', string>>
  assets: Product[]
  skipped: number
}
export async function wardrobe(type: string, id: string): Promise<Wardrobe> {
  check(type === 'avatar' || type === 'outfit')
  const endpoint =
    type === 'avatar'
      ? 'avatar/users/' +
        numeric(id) +
        '?selectionTypes=0&selectionTypes=1&selectionTypes=2&selectionTypes=3&selectionTypes=4&selectionTypes=5&selectionTypes=6'
      : 'outfits/' + numeric(id) + '/details'
  const r = await remote('https://avatar.roblox.com/v4/' + endpoint, {}, 'Tenue Roblox')
  const model = r.avatarModel || r.outfitModel
  check(Array.isArray(model?.assets), 'Cette tenue n’est pas publique.')
  const colors: Wardrobe['colors'] = {}
  for (const [k, origin] of [
    ['skin', 'headColor'],
    ['arms', 'rightArmColor'],
    ['pants', 'rightLegColor'],
    ['top', 'torsoColor'],
  ] as const) {
    const color = model.bodyColors?.[origin]
    if (typeof color === 'string' && /^[a-f0-9]{6}$/i.test(color)) colors[k] = '#' + color
  }
  const picked = model.assets
    .filter(
      (v: any) =>
        isId(String(v.id)) &&
        [2, 8, 11, 12, 17, 18, 19, 27, 41, 42, 43, 44, 45, 46, 47].includes(v.assetType?.id),
    )
    .slice(0, 24)
  const thumbs = await images(picked.map((x: any) => String(x.id))).catch(
    () => ({}) as Record<string, string>,
  )
  return {
    name: String(model.name || 'Avatar ' + id).slice(0, 44),
    colors,
    assets: picked.map((x: any) => ({
      id: String(x.id),
      kind: Number(x.assetType.id),
      name: String(x.name || x.id).slice(0, 100),
      price: null,
      image: thumbs[x.id] || '',
    })),
    skipped: model.assets.length - picked.length,
  }
}
