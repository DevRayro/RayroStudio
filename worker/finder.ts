import { finderOrder, finderTypes, validUsername, type ResultPage } from '../shared/finder'
import { isId, type Product } from '../shared/model'
import { check, limited, images, remote } from './roblox'
import { wardrobe } from './library'

// Public Roblox catalog references only. The client checks the actual files
// and all texture dependencies at selection time, even for these suggestions.
const basics: [string, number, string][] = [
  ['48474294', 41, 'ROBLOX Girl - Hair'],
  ['63690008', 41, 'Pal Hair'],
  ['144076358', 11, 'Blue and Black Motorcycle Shirt'],
  ['301811432', 12, 'Oakley Pants'],
  ['144076436', 11, 'Grey Striped Shirt with Denim Jacket'],
  ['398633812', 12, 'Black Jeans with White Shoes'],
  ['855766176', 11, 'Roblox Green Shirt'],
  ['144076760', 12, 'Dark Green Jeans'],
  ['382537702', 11, 'Teal Shirt'],
  ['382537950', 12, 'Jean Shorts with White Shoes'],
  ['607785314', 11, 'ROBLOX Jacket'],
  ['144076512', 12, 'Pink Jeans'],
  ['102611803', 8, 'Verified, Bonafide, Plaidafied'],
  ['855780360', 12, 'Roblox Blue Shorts'],
]

async function essentials(): Promise<ResultPage> {
  const thumbs = await images(basics.map(([id]) => id)).catch(() => ({}) as Record<string, string>)
  return {
    results: basics.map(([id, kind, name]) => ({
      id,
      kind,
      name,
      creator: 'Roblox',
      price: null,
      image: thumbs[id] || '',
    })),
    cursor: '',
    filtered: 0,
  }
}

// No profile secret or session token is attached to these public searches.
export async function searchItems(input: unknown): Promise<ResultPage> {
  check(input && typeof input === 'object')
  const { keyword, category, sort, cursor } = input as Record<string, unknown>
  if (category === 'essentials') return essentials()
  const group = finderTypes.find((c) => c.id === category)
  check(group && finderOrder.some((o) => o.value === sort), 'Choisis une catégorie et un tri.')
  const term = limited(keyword, 80, 2)
  check(
    !/[:@/\\\x00-\x1f]|ROBLOSECURITY|WARNING:-DO|[A-Za-z0-9_-]{33}/i.test(term),
    'Recherche un nom d’objet. Utilise le champ principal pour les liens et les profils.',
  )
  check(typeof cursor === 'string' && /^[a-z0-9+/_=-]{0,512}$/i.test(cursor), 'Page de résultats invalide.')
  const q = new URLSearchParams({
    Category: String(group.category),
    Keyword: term,
    SortType: String(sort),
    Limit: '30',
  })
  if (group.sub) q.set('Subcategory', String(group.sub))
  if (cursor) q.set('Cursor', cursor)
  const data = await remote('https://catalog.roblox.com/v1/search/items/details?' + q, {}, 'Catalogue Roblox')
  check(Array.isArray(data.data), 'Résultats Roblox indisponibles.', 502)
  const results: Product[] = []
  for (const x of data.data.slice(0, 30)) {
    const id = String(x?.id)
    if (
      !isId(id) ||
      x.itemType !== 'Asset' ||
      !group.kinds.includes(x.assetType) ||
      results.some((p) => p.id === id)
    )
      continue
    if (typeof x.name !== 'string' || !x.name.trim()) continue
    const creator = String(x.creatorTargetId)
    results.push({
      id,
      kind: x.assetType,
      name: x.name.trim().slice(0, 100),
      group: x.creatorType === 'Group' && isId(creator) ? creator : undefined,
      creator: typeof x.creatorName === 'string' ? x.creatorName.slice(0, 100) : '',
      price: Number.isSafeInteger(x.price) && x.price >= 0 ? x.price : null,
      favorites: Number.isSafeInteger(x.favoriteCount) && x.favoriteCount >= 0 ? x.favoriteCount : 0,
      image: '',
    })
  }
  const thumbs = await images(results.map((x) => x.id)).catch(() => ({}) as Record<string, string>)
  for (const x of results) x.image = thumbs[x.id] || ''
  const next =
    typeof data.nextPageCursor === 'string' &&
    /^[a-z0-9+/_=-]{1,512}$/i.test(data.nextPageCursor) &&
    data.nextPageCursor !== cursor
      ? data.nextPageCursor
      : ''
  return { results, cursor: next, filtered: Math.max(0, data.data.length - results.length) }
}

export async function namedAvatar(username: string) {
  check(validUsername(username), 'Indique le nom d’utilisateur Roblox après @.')
  const r = await remote(
    'https://users.roblox.com/v1/usernames/users',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
    },
    'Recherche du profil',
  )
  const user =
    Array.isArray(r?.data) &&
    r.data.find((x: any) => typeof x?.name === 'string' && x.name.toLowerCase() === username.toLowerCase())
  check(
    user && isId(String(user.id)),
    'Nom d’utilisateur Roblox introuvable. Utilise le @pseudo du profil.',
    404,
  )
  const outfit = await wardrobe('avatar', String(user.id))
  return { ...outfit, name: '@' + user.name }
}
