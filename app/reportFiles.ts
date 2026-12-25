import type { Sale } from '../shared/model'
import { day, MAX_REPORT_BYTES, reportFiles, parseReport, summarize } from '../shared/sales'
import { monthlyStatement } from '../shared/statements'
const limit = 48_000_000
export type Preflight = {
  name: string
  fingerprint: string
  identified: boolean
  rows: Sale[]
  from: string
  until: string
  month: string
  proof?: Awaited<ReturnType<typeof monthlyStatement>>
  count: number
  net: number
  known: number
  locations: number
}
function declaredMonth(name: string) {
  return /(?:^|[\\/])Sales_Group\d+_(20\d{2}-\d{2})(?=[. (]|$)/i.exec(name)?.[1] || ''
}
export function overlapping(docs: Preflight[]) {
  const seen = new Set<string>(),
    conflicts = new Set<string>()
  for (const doc of docs) {
    if (!doc.month) continue
    if (seen.has(doc.month)) conflicts.add(doc.month)
    seen.add(doc.month)
  }
  return conflicts
}
export async function inspectReports(files: File[], group: string, tick = (n: number, total: number) => {}) {
  const fingerprints = new Set<string>(),
    docs: Preflight[] = []
  let total = 0,
    repetitions = 0
  if (!files.length) throw Error('Choose at least one sales record.')
  if (files.some((f) => f.size > MAX_REPORT_BYTES)) throw Error('File too large. Maximum 40 MB.')
  if (files.reduce((n, f) => n + f.size, 0) > limit)
    throw Error('More than 48 MB in the selection. Imports the readings in several times.')
  for (const [index, f] of files.entries()) {
    tick(index + 1, files.length)
    try {
      if (!/\.(?:json|csv|zip)$/i.test(f.name))
        throw Error('Unrecognized format. Use a CSV, ZIP or JSON Roblox file.')
      const parts = reportFiles(f.name, new Uint8Array(await f.arrayBuffer()), group)
      for (const doc of parts) {
        total += doc.bytes.byteLength
        if (total > limit) throw Error('More than 48 MB decompressed. Imports the readings in several times.')
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(doc.bytes)))
        const fingerprint = Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')
        if (fingerprints.has(fingerprint)) {
          repetitions++
          continue
        }
        fingerprints.add(fingerprint)
        const rows = parseReport(doc, group)
        if (!rows.length) throw Error('No legible sales.')
        let first = Infinity,
          last = -Infinity,
          locations = 0
        for (const row of rows) {
          first = Math.min(first, row.at)
          last = Math.max(last, row.at)
          if (row.source !== 'Autre' && row.status !== 'cancelled') locations++
        }
        const from = day(first),
          until = day(last)
        const name = doc.name
        const outer = parts.length === 1 ? declaredMonth(f.name) : ''
        const month = declaredMonth(name) || outer
        if (
          (outer && month !== outer) ||
          (month && (from.slice(0, 7) !== month || until.slice(0, 7) !== month))
        )
          throw Error('The dates in this report do not match the month in the file name.')
        const proof = await monthlyStatement(declaredMonth(name) ? name : f.name, group, rows)
        const { net, count, known } = summarize(rows)
        docs.push({
          name,
          rows,
          from,
          until,
          count,
          known,
          locations,
          net,
          proof,
          month,
          fingerprint,
          identified: doc.identified,
        })
      }
    } catch (e) {
      const reason = e instanceof Error ? e.message : ''
      // Avoid echoing raw JSON fragments or binary data in the diagnostic.
      const msg = /^(?:The |This |No |File |Invalid |Archive |Row |Truncated |Transaction |Format )/.test(
        reason,
      )
        ? reason
        : 'Archive or encoding error. Download the report from Roblox again.'
      throw Error('File ' + (index + 1) + ' of ' + files.length + ' · ' + msg)
    }
  }
  return { docs, repetitions }
}
// Keep each request below both the client batch size and the Worker body limit.
// Slice by encoded size too. Names and identifiers can contain multibyte characters.
export function nextRows(rows: Sale[], offset: number) {
  const proposed = rows.slice(offset, offset + 400)
  const encoder = new TextEncoder()
  if (encoder.encode(JSON.stringify(proposed)).byteLength <= 880000) return proposed
  let size = 2
  for (let i = 0; i < proposed.length; i++) {
    size += encoder.encode(JSON.stringify(proposed[i])).byteLength + 1
    if (size > 880000) return proposed.slice(0, i)
  }
  return proposed
}
