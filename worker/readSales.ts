import type { Sale } from '../shared/model'
import { encodeSalesView, type SalesResult } from '../shared/salesView'

export const maxViewRows = 40_000
const maxInput = 10_800_000
type RecordRow = { v: string; linked: number }

// Both modes must use the exact same visibility rules and tie breaker.
// The only interpolated elements are fixed SQL fragments controlled here.
export function readSales(
  sql: SqlStorage,
  group: string,
  page?: { offset: number; before: number | null; after: string | null },
) {
  const values: (string | number)[] = [group]
  let boundary = ''
  if (page && page.before !== null && page.after !== null) {
    boundary = ' AND s.t<=? AND (s.t<? OR s.id>?)'
    values.push(page.before, page.before, page.after)
  }
  values.push(page ? 2000 : maxViewRows + 1, page?.offset || 0)
  return sql.exec<RecordRow>(
    'SELECT v,EXISTS(SELECT 1 FROM sale_alias sa WHERE sa.g=s.g AND sa.id=s.id) AS linked FROM sales s ' +
      'WHERE g=?' +
      boundary +
      ' AND NOT EXISTS(SELECT 1 FROM sale_alias sa WHERE sa.g=s.g AND sa.alias=s.id)' +
      ' AND NOT EXISTS(SELECT 1 FROM statement_skips skip WHERE skip.g=s.g AND skip.id=s.id)' +
      ' ORDER BY t DESC,id LIMIT ? OFFSET ?',
    ...values,
  )
}
export function unpack(row: RecordRow): Sale {
  const sale: Sale = JSON.parse(row.v)
  if (row.linked) sale.linked = true
  return sale
}
export function collectView(cursor: Iterable<RecordRow>, version: number): SalesResult {
  const list: Sale[] = []
  let length = 0
  for (const row of cursor) {
    length += row.v.length
    if (list.length >= maxViewRows || length > maxInput) return { format: 'pages', version }
    list.push(unpack(row))
  }
  return encodeSalesView(list, version)
}

// A single, private entry in one Durable Object, always behind session and
// profile checks. Never put it in a shared CDN, in IndexedDB or on disk.
export class SalesCache {
  private cached?: { group: string; version: number; text: string; until: number }
  read(group: string, version: number, known: string | null, now: number, load: () => Iterable<RecordRow>) {
    if (known === String(version)) return Response.json({ format: 'unchanged', version })
    const prior = this.cached
    let text: string
    if (prior && prior.group === group && prior.version === version && prior.until > now) text = prior.text
    else {
      this.cached = undefined
      text = JSON.stringify(collectView(load(), version))
      if (text.length <= 3_000_000) this.cached = { group, version, text, until: now + 5 * 60_000 }
    }
    return new Response(text, { headers: { 'Content-Type': 'application/json;charset=utf-8' } })
  }
}
