import type { Product } from './model'
export const finderTypes = [
  {
    id: 'all',
    label: 'Tous les objets R6',
    category: 1,
    sub: 0,
    kinds: [2, 8, 11, 12, 18, 19, 41, 42, 43, 44, 45, 46, 47],
  },
  { id: 'hair', label: 'Cheveux', category: 1, sub: 0, kinds: [41] },
  { id: 'face', label: 'Accessoires de visage', category: 11, sub: 21, kinds: [42] },
  { id: 'hat', label: 'Chapeaux', category: 11, sub: 54, kinds: [8] },
  { id: 'shirt', label: 'Chemises classiques', category: 3, sub: 56, kinds: [11] },
  { id: 'pants', label: 'Pantalons classiques', category: 3, sub: 57, kinds: [12] },
  { id: 'graphic', label: 'T-shirts classiques', category: 3, sub: 55, kinds: [2] },
  { id: 'extras', label: 'Autres accessoires', category: 11, sub: 0, kinds: [43, 44, 45, 46, 47] },
]
export const finderOrder = [
  { label: 'Pertinence', value: 0 },
  { label: 'Favoris', value: 1 },
  { label: 'Prix croissant', value: 4 },
  { label: 'Prix décroissant', value: 5 },
]
export type ResultPage = { results: Product[]; cursor: string; filtered: number }
export const validUsername = (s: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_]{0,18}[a-zA-Z0-9]$/.test(s) && !s.includes('__')
export function chooseAsset(list: Product[], item: Product) {
  if (list.some((x) => x.id === item.id)) return list.filter((x) => x.id !== item.id)
  const next = [2, 11, 12, 18].includes(item.kind) ? list.filter((x) => x.kind !== item.kind) : list.slice()
  if (next.length >= 12) throw Error('Ajoute jusqu’à 12 objets à la fois.')
  next.push(item)
  return next
}
