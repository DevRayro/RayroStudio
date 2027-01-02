import { robloxId, isId } from '../shared/model'
import { validUsername } from '../shared/finder'
export type Source = { type: 'avatar' | 'outfit' | 'bundle' | 'item' | 'username'; id: string }
export function sources(input: string): Source[] {
  const results: Source[] = []
  for (const s of input
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)) {
    if (s.startsWith('@') && validUsername(s.slice(1))) {
      if (!results.some((x) => x.type === 'username' && x.id.toLowerCase() === s.slice(1).toLowerCase()))
        results.push({ type: 'username', id: s.slice(1) })
      continue
    }
    if (/^https:\/\/(?:www\.)?roblox\.com\/(?:[a-z-]+\/)?share(?:-links)?\/?\?/i.test(s))
      throw Error(
        'Open the shared link in Roblox, then paste the catalogue or bundle URL with the numeric ID.',
      )
    const shortcut = s.match(/^(avatar|outfit|bundle):(\d+)$/i)
    const bundle =
      shortcut?.[1].toLowerCase() === 'bundle'
        ? shortcut[2]
        : /^https:\/\//i.test(s)
          ? robloxId(s, 'bundles')
          : ''
    const user =
      shortcut?.[1].toLowerCase() === 'avatar'
        ? shortcut[2]
        : /^https:\/\//i.test(s) && /\/users\/[0-9]+(?:\/|$)/i.test(s)
          ? robloxId(s, 'users')
          : ''
    const outfit =
      shortcut?.[1].toLowerCase() === 'outfit'
        ? shortcut[2]
        : /^https:\/\//i.test(s) && /\/outfits\/[0-9]+(?:\/|$)/i.test(s)
          ? robloxId(s, 'outfits')
          : ''
    const id = user || outfit || bundle || robloxId(s, 'catalog|library|asset|store/asset|marketplace/asset')
    if (!isId(id)) throw Error('Paste an item ID or link. Separate multiple items with spaces.')
    const type = user ? 'avatar' : outfit ? 'outfit' : bundle ? 'bundle' : 'item'
    if (!results.some((x) => x.type === type && x.id === id)) results.push({ type, id })
  }
  if (!results.length || results.length > 40) throw Error('Adds between 1 and 40 links or ID at once.')
  return results
}
export const torsoById = new Map<string, 'girl' | 'woman' | 'robloxGirl'>([
  ['86499666', 'woman'],
  ['376547767', 'robloxGirl'],
  ['48474356', 'girl'],
])
export const r6Layer: Record<number, 'shirt' | 'pants' | 'graphic' | 'face'> = {
  2: 'graphic',
  11: 'shirt',
  12: 'pants',
  18: 'face',
}
export const rigidKinds = new Set([8, 10, 19, 41, 42, 43, 44, 45, 46, 47, 57, 58, 76, 77])
export const layeredKinds = new Set([64, 65, 66, 67, 68, 69, 70, 71, 72])
