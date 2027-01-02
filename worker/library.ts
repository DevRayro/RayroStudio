import { check, cloud, Fault, images, numeric, remote } from './roblox'
import { isId, type Product } from '../shared/model'

const bytesMax = 12_000_000
export function guardCDN(s: unknown) {
  check(typeof s === 'string' && s.length < 5000, 'Media address not available.')
  const u = new URL(s)
  check(
    u.protocol === 'https:' &&
      /^([a-z0-9-]+\.)+rbxcdn\.com$/.test(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password,
    'Media address refused.',
  )
  return u.href
}
export async function collect(res: Response, max = bytesMax) {
  check(res.body && +(res.headers.get('content-length') || 0) <= max, 'File too large.', 413)
  const stream = res.body.getReader(),
    blocks: Uint8Array[] = []
  let length = 0
  while (true) {
    const chunk = await stream.read()
    if (chunk.done) break
    length += chunk.value.byteLength
    if (length > max) {
      await stream.cancel()
      throw new Fault('File too large.', 413)
    }
    blocks.push(chunk.value)
  }
  check(length > 0, 'Empty file.')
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
  if (res.status === 429) throw new Fault('Roblox limits requests, try again in a minute.', 429)
  return res
}
const redirects = [301, 302, 303, 307, 308]
// Bind to the requested Asset Delivery endpoint. When Roblox echoes the ID
// or the catalogue type, verify it before following any media location.
type Delivery = { location?: string; assetId?: string | number; assetTypeId?: string | number }
function verifyDelivery(id: string, response: Response, info?: Delivery | null, kind?: number) {
  for (const actual of [response.headers.get('roblox-assetid'), info?.assetId]) {
    if (actual != null) check(String(actual) === id, 'Roblox returned a different asset ID.', 422)
  }
  if (kind !== undefined)
    for (const actual of [response.headers.get('roblox-assettypeid'), info?.assetTypeId]) {
      if (actual != null)
        check(String(actual) === String(kind), 'Roblox returned a different catalogue type.', 422)
    }
}
// Roblox alternates between signed contentdelivery links and rbxcdn. Only
// follow addresses returned by Roblox, checking each hop independently.
async function delivered(location: unknown) {
  for (let n = 0; n < 3; n++) {
    check(
      typeof location === 'string' && location.length < 5000 && URL.canParse(location),
      'Media address not available.',
    )
    const url = new URL(location)
    if (
      url.protocol !== 'https:' ||
      url.host !== 'contentdelivery.roblox.com' ||
      url.username ||
      url.password
    )
      guardCDN(location)
    const result = await retrieve(url.href)
    if (!redirects.includes(result.status)) return result
    await result.body?.cancel()
    location = result.headers.get('Location')
  }
  throw new Fault('Too many Roblox media redirects.', 502)
}
export async function readAsset(id: string, credentials?: () => Promise<string>) {
  numeric(id)
  // Free assets may be readable without any key. Only the authenticated assets API receives credentials.
  let response = await retrieve('https://assetdelivery.roblox.com/v1/asset/?id=' + id)
  if (response.ok || redirects.includes(response.status)) verifyDelivery(id, response)
  if (redirects.includes(response.status)) {
    response = await delivered(response.headers.get('location'))
  }
  if (!credentials && response.status >= 500) throw new Fault('Roblox is unavailable. Try again later.', 502)
  if (!credentials && response.status === 404) throw new Fault('Roblox file ' + id + ' not found.', 404)
  if (!response.ok && credentials) {
    const key = await credentials()
    const info = await remote(
      cloud + 'asset-delivery-api/v1/assetId/' + id,
      { headers: { 'x-api-key': key } },
      'Roblox file',
    )
    response = await delivered(info.location)
  }
  check(response.ok, 'Roblox hasn’t made this file available to this profile.', 403)
  return assetBytes(response)
}

// Only the documented Asset Delivery endpoint receives the access token.
// The signed file is downloaded independently, with no forwarded headers.
export async function videoAsset(id: string, access: (rejected?: string) => Promise<string>, kind?: number) {
  const url = cloud + 'asset-delivery-api/v1/assetId/' + numeric(id)
  let rejected: string | undefined
  for (let i = 0; i < 2; i++) {
    const bearer = await access(rejected)
    const res = await fetch(url, {
      headers: { Authorization: 'Bearer ' + bearer },
      redirect: 'manual',
      signal: AbortSignal.timeout(18000),
    }).catch(() => {
      throw new Fault('Roblox is unavailable. Try again later.', 502)
    })
    if (res.status === 401 && !i) {
      rejected = bearer
      await res.body?.cancel()
      continue
    }
    if (res.status === 429) throw new Fault('Roblox limits requests, try again in a minute.', 429)
    if (res.status >= 500) throw new Fault('Roblox is unavailable. Try again later.', 502)
    if (res.status === 401) throw new Fault('Reconnect video items in Profiles and access → Roblox.', 403)
    const redirect = redirects.includes(res.status)
    check(res.ok || redirect, 'Roblox denied access to file ' + id + ' for this group.', 403)
    const info = redirect ? undefined : await res.json<Delivery>().catch(() => null)
    verifyDelivery(id, res, info, kind)
    const location = redirect ? res.headers.get('Location') : info?.location
    check(location, 'Roblox did not deliver file ' + id + '.', 403)
    const response = await delivered(location)
    check(response.ok, 'Roblox could not deliver file ' + id + '.', 502)
    return assetBytes(response)
  }
  throw new Fault('Reconnect video items in Profiles and access → Roblox.', 403)
}

async function assetBytes(response: Response) {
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
  check(type === 'avatar' || type === 'outfit' || type === 'bundle')
  const endpoint =
    type === 'avatar'
      ? 'avatar/users/' +
        numeric(id) +
        '?selectionTypes=0&selectionTypes=1&selectionTypes=2&selectionTypes=3&selectionTypes=4&selectionTypes=5&selectionTypes=6'
      : 'outfits/' + numeric(id) + '/details'
  const r =
    type === 'bundle'
      ? await remote('https://catalog.roblox.com/v1/bundles/' + numeric(id) + '/details', {}, 'Roblox bundle')
      : await remote('https://avatar.roblox.com/v4/' + endpoint, {}, 'Roblox outfit')
  let model = r.avatarModel || r.outfitModel
  if (type === 'bundle') {
    check(String(r.id) === id && Array.isArray(r.items), 'This bundle is not available.')
    // UserOutfit entries are previews, not additional wearable assets.
    model = {
      name: r.name,
      assets: r.items
        // A bundled facial expression isn't another item to put on an R6.
        .filter((x: any) => x.type === 'Asset' && x.assetType !== 78)
        .map((x: any) => ({ id: x.id, name: x.name, assetType: { id: x.assetType } })),
    }
  }
  check(Array.isArray(model?.assets), 'This outfit is not public.')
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
        [
          2, 8, 11, 12, 17, 18, 19, 27, 28, 29, 30, 31, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67,
          68, 69, 70, 71, 72, 76, 77, 79,
        ].includes(v.assetType?.id),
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
