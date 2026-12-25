import type { Product } from './model'
export const finderTypes = [
  {
    id: 'all',
    label: 'All R6 objects',
    category: 1,
    sub: 0,
    kinds: [2, 8, 11, 12, 18, 19, 41, 42, 43, 44, 45, 46, 47],
  },
  { id: 'hair', label: 'Hair', category: 1, sub: 0, kinds: [41] },
  { id: 'face', label: 'Face accessories', category: 11, sub: 21, kinds: [42] },
  { id: 'hat', label: 'Hats', category: 11, sub: 54, kinds: [8] },
  { id: 'shirt', label: 'Classic shirts', category: 3, sub: 56, kinds: [11] },
  { id: 'pants', label: 'Classic pants', category: 3, sub: 57, kinds: [12] },
  { id: 'graphic', label: 'Classic T-shirts', category: 3, sub: 55, kinds: [2] },
  { id: 'extras', label: 'Other accessories', category: 11, sub: 0, kinds: [43, 44, 45, 46, 47] },
]
export const finderOrder = [
  { label: 'Relevance', value: 0 },
  { label: 'Favorites', value: 1 },
  { label: 'Growing price', value: 4 },
  { label: 'High price', value: 5 },
]
export type ResultPage = { results: Product[]; cursor: string; filtered: number }
export const validUsername = (s: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_]{0,18}[a-zA-Z0-9]$/.test(s) && !s.includes('__')
export function chooseAsset(list: Product[], item: Product) {
  if (list.some((x) => x.id === item.id)) return list.filter((x) => x.id !== item.id)
  const next = [2, 11, 12, 18].includes(item.kind) ? list.filter((x) => x.kind !== item.kind) : list.slice()
  if (next.length >= 12) throw Error('Adds up to 12 objects at a time.')
  next.push(item)
  return next
}
