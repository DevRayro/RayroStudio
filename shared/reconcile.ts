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
    // Narrow the time range before comparing a large buyer history. Preserve
    // file order for the 50 displayed suggestions, including timestamp ties.
    const statements = group
      .map((row, i) => ({ row, i }))
      .filter(({ row }) => row.price !== null && row.status !== 'cancelled')
      .sort((a, b) => a.row.at - b.row.at)
    if (!statements.length) continue
    // More than one possible match is a reason to require individual review.
    for (const feed of group) {
      if (feed.price !== null || feed.source !== 'Autre' || feed.status === 'cancelled') continue
      let start = 0,
        end = statements.length
      while (start < end) {
        const mid = Math.floor((start + end) / 2)
        if (statements[mid].row.at < feed.at - accountingWindow) start = mid + 1
        else end = mid
      }
      const candidates = []
      for (let i = start; i < statements.length && statements[i].row.at <= feed.at + accountingWindow; i++) {
        if (compatible(statements[i].row, feed)) candidates.push(statements[i])
      }
      for (const { row: statement } of candidates.sort((a, b) => a.i - b.i)) {
        pairs.push({ statement, feed })
        if (pairs.length === 50) return pairs
      }
    }
  }
  return pairs
}
