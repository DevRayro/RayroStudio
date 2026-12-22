import type { Sale } from './model'

export type NoteRow = Pick<Sale, 'at' | 'name' | 'net' | 'item'>
export type Statement = {
  month: string
  checked: number
  count: number
  net: number
  candidates: NoteRow[]
  preferred: boolean
  signature: string
}

export function monthBounds(month: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return
  const from = Date.parse(month + '-01T00:00:00Z')
  const until = new Date(from)
  until.setUTCMonth(until.getUTCMonth() + 1)
  return { from, until: until.getTime() }
}

// Exclude names, buyer identifiers and mutable payment status from this comparison.
// The client and the server compare the same accounting rows without copying the raw file.
export async function statementSignature(rows: Sale[]) {
  const values = rows
    .map((r) => [r.at, r.item, r.price, r.net, r.source, r.location].join('|'))
    .sort()
    .join('\n')
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(values))
  return Array.from(new Uint8Array(sum), (v) => v.toString(16).padStart(2, '0')).join('')
}
export async function monthlyStatement(filename: string, group: string, rows: Sale[]) {
  const m = /^Sales_Group(\d+)_(20\d{2}-\d{2})(?: \(\d+\))?\.csv(?: \(\d+\))?(?:\.zip)?$/i.exec(filename)
  if (!m || m[1] !== group || !rows.length) return
  const range = monthBounds(m[2])
  if (
    !range ||
    range.until > Date.now() ||
    rows.some((s) => s.at < range.from || s.at >= range.until || s.price === null)
  )
    return
  return { month: m[2], signature: await statementSignature(rows) }
}

// A prior import may use a different buyer ID than a statement. Never merge those identities.
// Only offer the option to set aside an unpriced record if it has exactly one plausible
// unlinked equivalent in the whole statement. Do not hide competing purchases.
export function priorRows(rows: Sale[]) {
  const byItem = new Map<string, Sale[]>()
  for (const row of rows) {
    if (row.price === null || row.linked || row.status === 'cancelled') continue
    const bucket = byItem.get(row.item) || []
    bucket.push(row)
    byItem.set(row.item, bucket)
  }
  const eligible = new Map<string, Sale | null>()
  for (const s of rows) {
    if (s.price !== null || !s.buyer || s.linked || s.source !== 'Autre' || s.status !== 'other') continue
    const options = (byItem.get(s.item) || []).filter((r) => {
      const delta = r.at - s.at
      return !!r.buyer && r.net === s.net && delta >= 0 && delta <= (r.buyer === s.buyer ? 900000 : 3000)
    })
    if (options.length !== 1) continue
    const key = options[0].id
    eligible.set(key, eligible.has(key) ? null : s)
  }
  return [...eligible.values()].filter((row): row is Sale => !!row)
}
