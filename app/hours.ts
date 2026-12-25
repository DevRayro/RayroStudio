import type { Sale } from '../shared/model'

export const week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export type HourSlot = { index: number; local: boolean }
export type HourMeasure = 'count' | 'net' | 'buyers'
export const zoneName = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'

export function indexOfHour(at: number, local: boolean) {
  const d = new Date(at)
  const weekday = local ? d.getDay() : d.getUTCDay()
  return ((weekday + 6) % 7) * 24 + (local ? d.getHours() : d.getUTCHours())
}

// The UTC range is applied before this grouping. DST folds contribute both
// occurrences of an hour, but a returning buyer only counts once for this slot.
export function hourly(rows: Sale[], local: boolean) {
  const cells = Array.from({ length: 168 }, (_, index) => ({
    index,
    count: 0,
    net: 0,
    people: new Set<string>(),
  }))
  for (const s of rows) {
    if (s.status === 'cancelled') continue
    const cell = cells[indexOfHour(s.at, local)]
    if (!cell) continue
    cell.count++
    cell.net += s.net
    if (s.buyer) cell.people.add(s.buyer)
  }
  return cells.map(({ people, ...cell }) => ({ ...cell, buyers: people.size }))
}
export type HourCell = ReturnType<typeof hourly>[number]

export function peakHour(cells: HourCell[], metric: HourMeasure) {
  let top: HourCell | undefined
  for (const c of cells) {
    if (!c.count || (metric === 'buyers' && !c.buyers)) continue
    if (!top || c[metric] > top[metric] || (c[metric] === top[metric] && c.count > top.count)) top = c
  }
  return top
}

export function hourTitle(index: number) {
  return week[Math.floor(index / 24)] + ' · ' + (index % 24) + ' h – ' + ((index % 24) + 1) + ' h'
}

export function slotFile(slot: HourSlot) {
  return (
    '-' +
    week[Math.floor(slot.index / 24)] +
    '-' +
    (slot.index % 24) +
    'h-' +
    (slot.local ? zoneName().replace(/[^a-zA-Z0-9_-]+/g, '-') : 'UTC')
  )
}

export function moveHour(index: number, key: string) {
  const d = Math.floor(index / 24),
    h = index % 24
  if (key === 'ArrowLeft') return d * 24 + ((h + 23) % 24)
  if (key === 'ArrowRight') return d * 24 + ((h + 1) % 24)
  if (key === 'ArrowUp') return (index + 144) % 168
  if (key === 'ArrowDown') return (index + 24) % 168
  if (key === 'Home') return d * 24
  if (key === 'End') return d * 24 + 23
  return undefined
}
