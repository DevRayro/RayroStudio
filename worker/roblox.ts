import { isId, type Profile, type Product, type Sale, type Game } from '../shared/model'
import { mapTransaction } from '../shared/sales'

export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
    public upstreamStatus?: number,
  ) {
    super(message)
  }
}
export function check(value: unknown, reason = 'Demande invalide.', status = 400): asserts value {
  if (!value) throw new Fault(reason, status)
}
export function numeric(s: string) {
  check(isId(s), 'Identifiant Roblox invalide.')
  return s
}
export function limited(value: unknown, max: number, min = 0) {
  check(
    typeof value === 'string' && value.trim().length >= min && value.trim().length <= max,
    'Longueur de texte invalide.',
  )
  return value.trim()
}
export async function remote(url: string, opts: RequestInit = {}, purpose = 'Roblox'): Promise<any> {
  let response: Response
  try {
    response = await fetch(url, { ...opts, redirect: 'manual', signal: AbortSignal.timeout(20000) })
  } catch {
    throw new Fault(purpose + ' ne répond pas. Vérifie la dernière opération avant de réessayer.', 502)
  }
  if (!response.ok) {
    const reason =
      response.status === 429
        ? 'Limite de requêtes. Réessaie dans une minute.'
        : response.status === 401 || response.status === 403
          ? 'Accès refusé. Vérifie la clé et ses autorisations.'
          : response.status === 404
            ? 'Introuvable ou privé.'
            : 'Opération refusée.'
    throw new Fault(
      purpose + ' (' + response.status + '). ' + reason,
      response.status === 429 ? 429 : 502,
      response.status,
    )
  }
  if (response.status === 204) return {}
  const text = await response.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new Fault('Réponse Roblox illisible.', 502)
  }
}
export async function images(ids: string[], type = 'assets'): Promise<Record<string, string>> {
  if (!ids.length) return {}
  const data = await remote(
    'https://thumbnails.roblox.com/v1/' +
      (type === 'games'
        ? 'games/icons?universeIds='
        : type === 'groups'
          ? 'groups/icons?groupIds='
          : 'assets?assetIds=') +
      ids.map(numeric).join(',') +
      '&size=' +
      (type === 'assets' ? '420x420' : '150x150') +
      '&format=Png&isCircular=false',
  )
  return Object.fromEntries(
    data.data
      .filter((x: any) => x.state === 'Completed' && /^https:\/\/[^/]+\.rbxcdn\.com\//.test(x.imageUrl))
      .map((x: any) => [String(x.targetId), x.imageUrl]),
  )
}
export async function groupInfo(id: string) {
  numeric(id)
  // The detailed legacy card may be unavailable on shared cloud hosts.
  // The public Groups by ID response confirms identity without a member count.
  const identity = async () => {
    let result
    try {
      result = await remote('https://groups.roblox.com/v1/groups/' + id, {}, 'Groupe Roblox')
    } catch (e) {
      if (!(e instanceof Fault) || [401, 403, 404].includes(e.upstreamStatus || 0)) throw e
      const basic = await remote('https://groups.roblox.com/v2/groups?groupIds=' + id, {}, 'Groupe Roblox')
      result = Array.isArray(basic?.data) ? basic.data.find((x: any) => String(x?.id) === id) : null
    }
    check(
      String(result?.id) === id && typeof result.name === 'string' && result.name.trim(),
      'Ce groupe est introuvable.',
    )
    return result
  }
  const [g, m] = await Promise.all([
    identity(),
    images([id], 'groups').catch(() => ({}) as Record<string, string>),
  ])
  return {
    groupName: String(g.name),
    icon: m[id] || '',
    members: Number.isSafeInteger(g.memberCount) && g.memberCount > 0 ? Number(g.memberCount) : 0,
  }
}
export async function catalogue(group: string) {
  const items: Product[] = []
  let cursor = ''
  for (let page = 0; page < 12; page++) {
    const data = await remote(
      'https://catalog.roblox.com/v1/search/items/details?Category=11&CreatorType=Group&CreatorTargetId=' +
        numeric(group) +
        '&limit=30&IncludeNotForSale=true&cursor=' +
        encodeURIComponent(cursor),
      {},
      'Catalogue',
    )
    const products = data.data.filter(
      (x: any) => String(x.creatorTargetId) === group && x.itemType === 'Asset',
    )
    const thumbs = await images(products.map((x: any) => String(x.id))).catch(
      () => ({}) as Record<string, string>,
    )
    for (const x of products) {
      if (items.some((p) => p.id === String(x.id))) continue
      items.push({
        id: String(x.id),
        kind: x.assetType,
        name: x.name,
        creator: x.creatorName,
        group,
        price: x.price ?? null,
        favorites: x.favoriteCount,
        created: x.itemCreatedUtc,
        collectible: x.collectibleItemId,
        image: thumbs[x.id] || '',
      })
    }
    cursor = data.nextPageCursor
    if (!cursor) break
  }
  return items
}
export async function product(id: string): Promise<Product> {
  const [x, m] = await Promise.all([
    remote('https://economy.roblox.com/v2/assets/' + numeric(id) + '/details', {}, 'Objet du catalogue'),
    images([id]).catch(() => ({}) as Record<string, string>),
  ])
  check(String(x.AssetId) === id && x.Name, 'Objet indisponible.')
  return {
    id,
    name: x.Name,
    creator: x.Creator?.Name,
    group: x.Creator?.CreatorType === 'Group' ? String(x.Creator.CreatorTargetId ?? x.Creator.Id) : undefined,
    kind: Number(x.AssetTypeId),
    price: x.PriceInRobux ?? null,
    image: m[id] || '',
    collectible: x.CollectibleItemId,
    created: x.Created,
    onSale: typeof x.IsForSale === 'boolean' ? x.IsForSale : undefined,
  }
}
export async function games(places: string[]): Promise<Game[]> {
  const result: Game[] = []
  const ids: string[] = []
  for (let j = 0; j < places.length; j += 4) {
    await Promise.all(
      places.slice(j, j + 4).map(async (place) => {
        try {
          const { universeId } = await remote(
            'https://apis.roblox.com/universes/v1/places/' + numeric(place) + '/universe',
          )
          if (!isId(String(universeId))) {
            if (universeId === null)
              result.push({ place, universe: '', name: '', image: '', unavailable: 'place' })
            return
          }
          ids.push(String(universeId))
          result.push({ place, universe: String(universeId), name: '', image: '' })
        } catch (e) {
          if (e instanceof Fault && e.upstreamStatus === 404)
            result.push({ place, universe: '', name: '', image: '', unavailable: 'place' })
        }
      }),
    )
  }
  if (!ids.length) return result
  const unique = [...new Set(ids)]
  const [titles, icons] = await Promise.all([
    remote('https://games.roblox.com/v1/games?universeIds=' + unique.join(',')),
    images(unique, 'games').catch(() => ({}) as Record<string, string>),
  ])
  for (const entry of result) {
    if (!entry.universe) continue
    const info = titles.data.find((x: any) => String(x.id) === entry.universe)
    if (!info?.name || info.isContentRestricted || info.name === '[TITLE UNAVAILABLE]') {
      entry.unavailable = 'title'
      continue
    }
    entry.name = info.name
    entry.image = icons[entry.universe] || ''
  }
  return result
}
export const cloud = 'https://apis.roblox.com/'
export async function latest(p: Pick<Profile, 'place' | 'universe'>, key: string) {
  const info = await remote(
    cloud + 'place-version-history-api/v1/' + numeric(p.place) + '/history?pageSize=10',
    { headers: { 'x-api-key': key } },
    'Historique de la place',
  )
  const versions = (info.placeVersions || []).map((v: any) => Number(v.version)).filter(Number.isSafeInteger)
  check(versions.length, 'Impossible de déterminer la dernière sauvegarde de la place.')
  return String(Math.max(...versions))
}
export async function salePage(group: string, sales: string, cursor = '') {
  // One optional owner-provisioned binding. Never accept session cookies from the site.
  check(sales, 'Accès aux transactions absent. Importe un relevé Roblox ou configure le secret du groupe.')
  const r = await remote(
    'https://economy.roblox.com/v2/groups/' +
      numeric(group) +
      '/transactions?transactionType=Sale&limit=100&cursor=' +
      encodeURIComponent(cursor),
    { headers: { Cookie: '.ROBLOSECURITY=' + sales } },
    'Ventes Roblox',
  )
  check(Array.isArray(r.data), 'Format des transactions inconnu.')
  const rows: Sale[] = r.data.map(mapTransaction)
  return { rows, cursor: r.nextPageCursor || '' }
}
export async function saleSchedule(id: string, p: Pick<Profile, 'group'>, key: string, start: number) {
  check(
    start > Date.now() + 60000 && start < Date.now() + 30 * 86400000,
    'Choisis une date dans les 30 prochains jours.',
  )
  const x = await product(id)
  check(
    x.group === p.group && x.kind === 42 && x.collectible && /^[a-f0-9-]{36}$/i.test(x.collectible),
    'Vérifie le groupe et le type. Il faut un accessoire de visage déjà publié.',
  )
  check(x.onSale === false, 'L’objet est déjà en vente ou son état de vente ne peut pas être vérifié.')
  await remote(
    'https://itemconfiguration.roblox.com/v1/collectibles/' + x.collectible,
    {
      method: 'PATCH',
      headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ onSaleTime: new Date(start).toISOString() }),
    },
    'Programmation Marketplace',
  )
  return { name: x.name, start }
}
function cdnUrl(url: string) {
  const u = new URL(url)
  check(
    u.protocol === 'https:' &&
      /^([a-z0-9-]+\.)+rbxcdn\.com$/.test(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password,
    'Adresse 3D invalide.',
  )
  return u.href
}
export async function thumbnail3d(id: string, key: string) {
  check(key, 'Ajoute une clé Open Cloud avec thumbnail:read pour les objets 3D hors bibliothèque.')
  const data = await remote(
    'https://thumbnails.roblox.com/v1/assets-thumbnail-3d?assetId=' + numeric(id) + '&useGltf=false',
    { headers: { 'x-api-key': key } },
    'Aperçu 3D',
  )
  check(
    data.imageUrl && data.state === 'Completed',
    data.state === 'Pending'
      ? 'Roblox prépare la vue 3D. Réessaie dans quelques instants.'
      : 'Roblox ne propose pas de vue 3D pour cet objet.',
  )
  const info = await remote(cdnUrl(data.imageUrl))
  const hash = (s: string) => {
    check(typeof s === 'string' && /^[\w-]{10,150}$/.test(s), 'Format de vue 3D inconnu.')
    return s
  }
  return { obj: hash(info.obj), mtl: hash(info.mtl), textures: (info.textures || []).slice(0, 12).map(hash) }
}
export async function blob3d(hash: string) {
  check(/^[\w-]{10,150}$/.test(hash))
  let shard = 31
  for (const c of hash) shard ^= c.charCodeAt(0)
  const r = await fetch('https://t' + (shard % 8) + '.rbxcdn.com/' + hash, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  })
  check(r.ok && +(r.headers.get('content-length') || 0) < 12_000_000, 'Ressource 3D indisponible.')
  const data = await r.arrayBuffer()
  check(data.byteLength < 12_000_000)
  return data
}
