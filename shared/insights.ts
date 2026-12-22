import type { Sale } from './model'
import { by, day, summarize } from './sales'

export function pricing(rows: Sale[]) {
  const valid = rows.filter((s) => s.status !== 'cancelled')
  const known = valid.filter((s) => s.price !== null).sort((a, b) => a.price! - b.price!)
  const stats = summarize(known)
  const middle = Math.floor(known.length / 2)
  const median =
    !middle && known.length === 0
      ? null
      : known.length % 2
        ? known[middle].price!
        : (known[middle - 1].price! + known[middle].price!) / 2
  const bands = [...by(known, (s) => String(s.price))]
    .map(([value, list]) => ({ price: Number(value), ...summarize(list) }))
    .sort((a, b) => b.count - a.count || a.price - b.price)
  return {
    known: known.length,
    missing: valid.length - known.length,
    median,
    min: known[0]?.price ?? null,
    max: known.at(-1)?.price ?? null,
    gross: stats.gross,
    net: stats.net,
    ratio: stats.gross ? (100 * stats.net) / stats.gross : null,
    bands,
  }
}
export function audience(item: string, rows: Sale[], history: Sale[], start: number, end: number) {
  const people = new Set(rows.filter((s) => s.buyer && s.status !== 'cancelled').map((s) => s.buyer))
  const prior = new Set<string>(),
    cross = new Set<string>(),
    others = new Map<string, { name: string; people: Set<string> }>()
  let missing = 0
  for (const s of rows) if (!s.buyer && s.status !== 'cancelled') missing++
  for (const s of history) {
    if (s.status === 'cancelled' || !people.has(s.buyer) || s.at >= end) continue
    if (s.at < start) {
      prior.add(s.buyer)
      continue
    }
    if (s.item === item) continue
    cross.add(s.buyer)
    const group = others.get(s.item) || { name: s.name, people: new Set<string>() }
    group.people.add(s.buyer)
    others.set(s.item, group)
  }
  const also = [...others]
    .map(([id, x]) => ({ id, name: x.name, buyers: x.people.size }))
    .sort((a, b) => b.buyers - a.buyers || a.name.localeCompare(b.name))
  return {
    people: people.size,
    prior: prior.size,
    first: people.size - prior.size,
    missing,
    cross: cross.size,
    also,
  }
}
export function performanceOf(rows: Sale[]) {
  const valid = rows.filter((s) => s.status !== 'cancelled')
  const stats = summarize(valid)
  const days = [...by(valid, (s) => day(s.at))]
    .map(([date, d]) => ({ date, ...summarize(d) }))
    .sort((a, b) => b.net - a.net || a.date.localeCompare(b.date))
  const inGame = valid.filter((s) => s.source === 'Jeu').length
  const known = valid.filter((s) => s.source !== 'Autre').length
  const hours = new Array<number>(24).fill(0)
  for (const row of valid) hours[new Date(row.at).getUTCHours()]++
  return {
    ...stats,
    best: days[0],
    gameShare: known ? (100 * inGame) / known : null,
    unknownOrigin: valid.length - known,
    median: pricing(valid).median,
    peak: valid.length ? hours.indexOf(Math.max(...hours)) : null,
    netPerBuyer: stats.buyers
      ? valid.reduce((sum, r) => sum + (r.buyer ? r.net : 0), 0) / stats.buyers
      : null,
  }
}
