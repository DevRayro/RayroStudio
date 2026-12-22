import { robloxId, isId } from '../shared/model'
import { validUsername } from '../shared/finder'
export type Source = { type: 'avatar' | 'outfit' | 'item' | 'username'; id: string }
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
    const shortcut = s.match(/^(avatar|outfit):(\d+)$/i)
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
    const id = user || outfit || robloxId(s, 'catalog|library|asset|store/asset|marketplace/asset')
    if (!isId(id))
      throw Error('Indique des ID, des liens du catalogue ou un profil Roblox. Sépare-les par des espaces.')
    const type = user ? 'avatar' : outfit ? 'outfit' : 'item'
    if (!results.some((x) => x.type === type && x.id === id)) results.push({ type, id })
  }
  if (!results.length || results.length > 40) throw Error('Ajoute entre 1 et 40 liens ou ID à la fois.')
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
export const rigidKinds = new Set([8, 19, 41, 42, 43, 44, 45, 46, 47])
