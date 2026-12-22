import type { Sale } from './model'
import { matches } from './reconcile'

// This wire format is a read-only view. A transient number relates purchases
// by the same person within one response. It never replaces stored identifiers.
// Only the two sides of an actual review suggestion need stable sale IDs for POST.
type Line = [
  delta: number,
  product: number,
  origin: number,
  net: number,
  price: number | null,
  state: number,
  buyer: number,
  linked?: 1,
]
type Product = [item: string, name: string, kind: string]
type Origin = [source: Sale['source'], location: string, game: string]
export type SalesView = {
  format: 1
  version: number
  products: Product[]
  origins: Origin[]
  lines: Line[]
  review: [index: number, id: string][]
}
export type SalesResult = SalesView | { format: 'unchanged' | 'pages'; version: number }
const states = ['other', 'held', 'released', 'cancelled'] as const
function dictionary<T extends unknown[]>(dest: T[]) {
  const found = new Map<string, number>()
  return (value: T) => {
    const key = JSON.stringify(value)
    const previous = found.get(key)
    if (previous !== undefined) return previous
    const index = dest.length
    found.set(key, index)
    dest.push(value)
    return index
  }
}
export function encodeSalesView(input: Sale[], version: number): SalesView {
  const products: Product[] = [],
    origins: Origin[] = []
  const product = dictionary(products),
    origin = dictionary(origins)
  const first = new Map<string, number>()
  const review: [number, string][] = []
  if (input.some((x) => x.price === null && !!x.buyer && !x.linked && x.source === 'Autre')) {
    const ids = new Set(matches(input).flatMap((x) => [x.feed.id, x.statement.id]))
    if (ids.size)
      input.forEach((s, i) => {
        if (ids.has(s.id)) review.push([i, s.id])
      })
  }
  let last = 0
  const lines = input.map((s, i) => {
    const position = first.get(s.buyer)
    // 0 is a first observation. Positive numbers are 1-based positions.
    // Missing buyer IDs remain missing and never form a shared customer.
    if (s.buyer && position === undefined) first.set(s.buyer, i + 1)
    const row: Line = [
      s.at - last,
      product([s.item, s.name, s.kind]),
      origin([s.source, s.location, s.game]),
      s.net,
      s.price,
      states.indexOf(s.status),
      s.buyer ? (position ?? 0) : -1,
    ]
    if (s.linked) row.push(1)
    last = s.at
    return row
  })
  return { format: 1, version, products, origins, lines, review }
}
export function decodeSalesView(view: SalesView): Sale[] {
  if (
    view.format !== 1 ||
    !Number.isSafeInteger(view.version) ||
    view.version < 0 ||
    !Array.isArray(view.lines) ||
    !Array.isArray(view.review) ||
    !Array.isArray(view.products) ||
    !Array.isArray(view.origins)
  )
    throw Error('Version de ventes illisible.')
  const review = new Map(view.review)
  let at = 0
  const rows = view.lines.map(([delta, p, o, net, price, state, who, linked], i): Sale => {
    at += delta
    if (
      !Number.isInteger(p) ||
      !view.products[p] ||
      !Number.isInteger(o) ||
      !view.origins[o] ||
      !Number.isInteger(state) ||
      !states[state] ||
      !Number.isFinite(net) ||
      (price !== null && !Number.isFinite(price)) ||
      (linked !== undefined && linked !== 1) ||
      !Number.isSafeInteger(delta) ||
      !Number.isSafeInteger(at) ||
      !Number.isSafeInteger(who) ||
      who < -1 ||
      who > i ||
      (who > 0 && view.lines[who - 1][6] !== 0) ||
      (i > 0 && delta > 0)
    )
      throw Error('Ordre de ventes illisible.')
    const [item, name, kind] = view.products[p]
    const [source, location, game] = view.origins[o]
    return {
      id: review.get(i) ?? '~' + i,
      buyer: who < 0 ? '' : '~' + (who || i + 1),
      at,
      item,
      name,
      kind,
      source,
      location,
      game,
      net,
      price,
      status: states[state],
      ...(linked ? { linked: true } : {}),
    }
  })
  return rows
}
