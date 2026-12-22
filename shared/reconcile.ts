import type { Sale } from './model'

// A timestamp in a statement may follow the transaction timestamp by several minutes.
export const accountingWindow = 10 * 60_000
export type SaleMatch = { statement: Sale; feed: Sale }
export function compatible(statement: Sale, feed: Sale) {
  return (
    !!statement.buyer &&
    feed.id !== statement.id &&
    statement.price !== null &&
    feed.price === null &&
    feed.source === 'Autre' &&
    statement.item === feed.item &&
    statement.buyer === feed.buyer &&
    statement.net === feed.net &&
    Math.abs(statement.at - feed.at) <= accountingWindow &&
    statement.status !== 'cancelled' &&
    feed.status !== 'cancelled'
  )
}
export function matches(rows: Sale[]) {
  const buckets = new Map<string, Sale[]>()
  for (const s of rows) {
    if (!s.buyer || s.linked) continue
    const key = [s.buyer, s.item, s.net].join(':')
    const group = buckets.get(key)
    if (group) group.push(s)
    else buckets.set(key, [s])
  }
  const pairs: SaleMatch[] = []
  for (const group of buckets.values()) {
    if (group.length < 2) continue
    // More than one possible match is a reason to require individual review.
    for (const feed of group) {
      if (feed.price !== null || feed.source !== 'Autre') continue
      for (const statement of group) {
        if (compatible(statement, feed)) pairs.push({ statement, feed })
        if (pairs.length === 50) return pairs
      }
    }
  }
  return pairs
}
