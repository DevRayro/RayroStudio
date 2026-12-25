import type { Job } from '../shared/model'
import { localInput, shiftDay } from '../shared/time'

export const dayOf = (at: number, zone: string) => localInput(at, zone).slice(0, 10)
export const monthOf = (key: string) => key.slice(0, 7)
export function adjacentMonth(key: string, delta: number) {
  const at = new Date(monthOf(key) + '-01T00:00Z')
  at.setUTCMonth(at.getUTCMonth() + delta)
  return monthOf(at.toISOString())
}
export function monthGrid(key: string) {
  const first = monthOf(key) + '-01'
  const pad = (new Date(first + 'T00:00Z').getUTCDay() + 6) % 7
  const last = new Date(adjacentMonth(key, 1) + '-01T00:00Z')
  last.setUTCDate(0)
  const size = Math.ceil((pad + last.getUTCDate()) / 7) * 7
  return Array.from({ length: size }, (_, i) => shiftDay(first + 'T00:00', i - pad).slice(0, 10))
}
export function agenda(jobs: Job[], zone: string) {
  const pending = jobs
    .filter((j) => j.step === 'scheduled' && Number.isFinite(j.due))
    .sort(
      (a, b) =>
        a.due - b.due ||
        a.created - b.created ||
        (a.batch?.id || a.id).localeCompare(b.batch?.id || b.id) ||
        (a.batch?.index || 0) - (b.batch?.index || 0),
    )
  const byDay = new Map<string, Job[]>()
  const byMonth = new Map<string, number>()
  for (const j of pending) {
    const key = dayOf(j.due, zone),
      month = monthOf(key)
    const day = byDay.get(key)
    if (day) day.push(j)
    else byDay.set(key, [j])
    byMonth.set(month, (byMonth.get(month) || 0) + 1)
  }
  return { byDay, byMonth, dates: [...byDay.keys()] }
}
export function prepareOn(day: string, zone: string, now = Date.now()) {
  const suggested = localInput(Math.ceil((now + 3600000) / 900000) * 900000, zone)
  // If midnight is approaching, don't silently change the day chosen on the calendar.
  if (day === dayOf(now, zone) && day !== suggested.slice(0, 10)) return day + 'T23:59'
  return day + suggested.slice(10)
}
const fullStamp = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' })
const monthStamp = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const calendarDay = (key: string) => fullStamp.format(new Date(key + 'T00:00Z'))
export const calendarMonth = (key: string) => monthStamp.format(new Date(monthOf(key) + '-01T00:00Z'))
