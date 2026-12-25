import type { Sale } from './model'
import { day, escapeCsv } from './sales'

export const windows = [1, 7, 30, 90] as const
export type Horizon = (typeof windows)[number]
const ms = 86400000
type Buyer = { at: number; first: Sale[]; next: Sale[] }
type Hop = { item: string; name: string; buyers: number; count: number; net: number }
export type Slice = {
  buyers: number
  mature: number
  again: number
  afterDay: number
  count: number
  net: number
  ratio?: number
  median?: number
}
type Period = { month: string; points: Map<Horizon, Slice> }
export function indexBuyers(selection: Sale[], history: Sale[], through: number) {
  const filter = new Set(selection.map((s) => s.id))
  const groups = new Map<string, Sale[]>()
  let excluded = 0
  for (const s of history) {
    if (
      s.status === 'cancelled' ||
      !Number.isSafeInteger(s.at) ||
      s.at < 0 ||
      s.at > through ||
      s.at > 8640000000000000
    )
      continue
    if (!s.buyer) {
      if (filter.has(s.id)) excluded++
      continue
    }
    const previous = groups.get(s.buyer)
    if (previous) previous.push(s)
    else groups.set(s.buyer, [s])
  }
  const buyers: Buyer[] = []
  const months = new Map<string, Buyer[]>()
  for (const purchases of groups.values()) {
    if (purchases.length > 1) purchases.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    const at = purchases[0].at
    let end = 1
    while (end < purchases.length && purchases[end].at === at) end++
    const first = purchases.slice(0, end)
    if (!first.some((x) => filter.has(x.id))) continue
    // Purchases at exactly the first timestamp are a single initial event.
    // Their order in a file is not proof that the buyer came back.
    const buyer = { at, first, next: purchases.slice(end) }
    buyers.push(buyer)
    const month = day(at).slice(0, 7)
    const group = months.get(month)
    if (group) group.push(buyer)
    else months.set(month, [buyer])
  }
  const periods: Period[] = [...months]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, rows]) => ({
      month,
      points: new Map(windows.map((n) => [n, analyze(rows, through, n).stats])),
    }))
  return { buyers, months, periods, through, excluded }
}
// The first purchase in the entire history must match the current filters.
// The follow-up always includes all items and channels in the group. A window
// that hasn't elapsed contributes to neither the numerator nor the denominator.
export function analyze(buyers: Buyer[], through: number, horizon: Horizon, detail = false) {
  const stats: Slice = { buyers: buyers.length, mature: 0, again: 0, afterDay: 0, count: 0, net: 0 }
  const delay: number[] = []
  const follow = new Map<string, Hop>()
  const origins = new Map<string, Hop>()
  const channels = new Map<string, Hop>()
  function push(store: Map<string, Hop>, id: string, name: string, s: Sale, unique: boolean) {
    const row = store.get(id) || { item: id, name, buyers: 0, count: 0, net: 0 }
    if (unique) row.buyers++
    row.count++
    row.net += s.net
    store.set(id, row)
  }
  for (const buyer of buyers) {
    const cutoff = buyer.at + ms * horizon
    if (cutoff > through) continue
    stats.mature++
    const seen = new Set<string>(),
      vias = new Set<string>()
    let returned = false,
      later = false
    for (const s of buyer.next) {
      if (s.at > cutoff) break
      if (!returned) {
        stats.again++
        returned = true
        delay.push(s.at - buyer.at)
      }
      if (!later && s.at - buyer.at >= ms) {
        stats.afterDay++
        later = true
      }
      stats.net += s.net
      stats.count++
      if (!detail) continue
      push(follow, s.item, s.name, s, !seen.has(s.item))
      seen.add(s.item)
      const source = s.source === 'Jeu' ? s.location || 'Jeu' : s.source
      push(channels, source, s.game || s.source, s, !vias.has(source))
      vias.add(source)
    }
    if (detail && returned) {
      const initial = new Set(buyer.first.map((s) => s.item))
      if (initial.size === 1) push(origins, buyer.first[0].item, buyer.first[0].name, buyer.first[0], true)
    }
  }
  if (stats.mature) stats.ratio = (100 * stats.again) / stats.mature
  if (delay.length) {
    delay.sort((a, b) => a - b)
    const half = Math.floor(delay.length / 2)
    stats.median = delay.length % 2 ? delay[half] : (delay[half] + delay[half - 1]) / 2
  }
  const ranked = (store: Map<string, Hop>) =>
    [...store.values()].sort((a, b) => b.buyers - a.buyers || b.net - a.net || a.name.localeCompare(b.name))
  return { stats, follow: ranked(follow), origins: ranked(origins), channels: ranked(channels) }
}
export function delayLabel(val?: number) {
  if (val === undefined) return '—'
  if (val < 60000) return '< 1 min'
  const minutes = Math.round(val / 60000)
  if (minutes < 60) return minutes + ' min'
  if (minutes < 1440)
    return Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + (minutes % 60) + ' min' : '')
  return (
    Math.floor(minutes / 1440) +
    ' j' +
    (Math.floor((minutes % 1440) / 60) ? ' ' + Math.floor((minutes % 1440) / 60) + ' h' : '')
  )
}
export function loyaltyCsv(periods: Period[], through: number) {
  const lines = [
    [
      'First observed purchase UTC',
      'Window (days)',
      'Buyers',
      'Full monitoring',
      'Incomplete monitoring',
      'Repeat buyers',
      'Repeat rate (%)',
      'Repurchasers after at least 24 hours',
      'Repeat purchases',
      'Repeat revenue (R$)',
      'Median time (ms)',
      'Last Imported UTC',
    ],
  ]
  for (const p of periods)
    for (const horizon of windows) {
      const s = p.points.get(horizon)!
      lines.push(
        [
          p.month,
          horizon,
          s.buyers,
          s.mature,
          s.buyers - s.mature,
          s.again,
          s.ratio === undefined ? '' : s.ratio.toFixed(5),
          s.afterDay,
          s.count,
          s.net,
          s.median ?? '',
          new Date(through).toISOString(),
        ].map(String),
      )
    }
  return '\ufeff' + lines.map((arr) => arr.map(escapeCsv).join(';')).join('\r\n')
}
