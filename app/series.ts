import type { Sale } from '../shared/model'

export type Grouping = 'auto' | 'hour' | 'day' | 'week' | 'month'
export type Measure = 'net' | 'count' | 'buyers' | 'average'
export type Span = { start: number; end: number; partial: boolean; missing: boolean }
export const dayMs = 86400_000
const hour = dayMs / 24

export function granularity(days: number, requested: Grouping = 'auto'): Exclude<Grouping, 'auto'> {
  if (requested === 'hour' && days <= 7) return 'hour'
  if (requested === 'day' && days <= 500) return 'day'
  if (requested === 'week' && days >= 7) return 'week'
  if (requested === 'month' && days >= 28) return 'month'
  return days <= 1 ? 'hour' : days <= 93 ? 'day' : days <= 490 ? 'week' : 'month'
}

// All statement timestamps are UTC. A month follows the calendar and a week starts Monday.
function bounds(timestamp: number, kind: Exclude<Grouping, 'auto'>) {
  const d = new Date(timestamp)
  if (kind === 'month')
    return [
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1),
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1),
    ]
  const midnight = Math.floor(timestamp / dayMs) * dayMs
  if (kind === 'week') {
    const monday = midnight - ((d.getUTCDay() + 6) % 7) * dayMs
    return [monday, monday + 7 * dayMs]
  }
  const unit = kind === 'hour' ? hour : dayMs
  const aligned = Math.floor(timestamp / unit) * unit
  return [aligned, aligned + unit]
}

export function periods(start: number, end: number, requested: Grouping, through = end) {
  const days = (end - start) / dayMs
  if (!(days > 0 && days <= 3651 && Number.isFinite(start) && Number.isFinite(end))) return []
  const kind = granularity(days, requested)
  const out: Span[] = []
  let t = start
  while (t < end) {
    const [left, right] = bounds(t, kind)
    const stop = Math.min(end, right)
    const observed = Math.min(stop, through)
    out.push({
      start: t,
      end: Math.max(t, observed),
      partial: t > left || observed < right,
      missing: observed <= t,
    })
    t = stop
  }
  return out
}

export function series(rows: Sale[], spans: Span[], shift = 0) {
  const bins = spans.map((s) => ({ ...s, net: 0, held: 0, count: 0, people: new Set<string>() }))
  for (const row of rows) {
    if (row.status === 'cancelled') continue
    // Irregular month lengths and partial weeks preclude dividing by a fixed duration.
    const when = row.at + shift
    let l = 0,
      r = bins.length
    while (l < r) {
      const m = (l + r) >>> 1
      if (bins[m].start <= when) l = m + 1
      else r = m
    }
    const b = bins[l - 1]
    if (!b || when >= b.end) continue
    b.count++
    b.net += row.net
    if (row.status === 'held') b.held += row.net
    if (row.buyer) b.people.add(row.buyer)
  }
  return bins.map(({ people, ...s }) => ({ ...s, buyers: people.size, average: s.net / (s.count || 1) }))
}
export type Bin = ReturnType<typeof series>[number]
