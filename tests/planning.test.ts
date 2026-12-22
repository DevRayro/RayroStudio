import { test, expect } from 'vitest'
import { agenda, monthGrid, adjacentMonth, calendarDay, calendarMonth, prepareOn } from '../app/planning'
import type { Job } from '../shared/model'
const job = (id: string, due: string, index: number, step = 'scheduled') =>
  ({
    id,
    due: Date.parse(due),
    created: 1000,
    step,
    batch: { id: 'b', index, count: 3 },
  }) as Job
test('monthly view always starts on a Monday and displays each day exactly once even in a leap year', () => {
  for (let year = 2026; year <= 2034; year++)
    for (let m = 1; m <= 12; m++) {
      const month = year + '-' + String(m).padStart(2, '0')
      const rows = monthGrid(month)
      expect(rows.length % 7).toBe(0)
      expect(new Date(rows[0] + 'T00:00Z').getUTCDay()).toBe(1)
      expect(new Date(rows.at(-1) + 'T00:00Z').getUTCDay()).toBe(0)
      expect(rows.filter((d) => d.startsWith(month))).toHaveLength(
        new Date(Date.UTC(year, m, 0)).getUTCDate(),
      )
      expect(new Set(rows).size).toBe(rows.length)
    }
  expect(monthGrid('2028-02')).toContain('2028-02-29')
  expect(adjacentMonth('2027-01-31', -1)).toBe('2026-12')
  expect(adjacentMonth('2026-12-31', 1)).toBe('2027-01')
  expect(calendarDay('2027-01-01')).toBe('vendredi 1 janvier 2027')
  expect(calendarMonth('2026-12')).toBe('décembre 2026')
})
test('real instants are grouped and ordered independently of the phone time zone', () => {
  const rows = [
    job('last', '2027-01-01T14:00Z', 3),
    job('second', '2026-12-31T22:15Z', 2),
    job('first', '2026-12-31T22:15Z', 1),
    job('gone', '2027-02-03T22:15Z', 1, 'cancelled'),
  ]
  const paris = agenda(rows, 'Europe/Paris')
  expect(paris.dates).toEqual(['2026-12-31', '2027-01-01'])
  expect(paris.byMonth.get('2026-12')).toBe(2)
  expect(paris.byDay.get('2026-12-31')?.map((j) => j.id)).toEqual(['first', 'second'])
  const tokyo = agenda(rows, 'Asia/Tokyo')
  expect(tokyo.dates).toEqual(['2027-01-01'])
  expect(tokyo.byMonth.get('2027-01')).toBe(3)
  expect(tokyo.byDay.get('2027-01-01')?.map((j) => j.id)).toEqual(['first', 'second', 'last'])
  expect(rows.map((j) => j.id)).toEqual(['last', 'second', 'first', 'gone'])
  const fold = agenda([job('b', '2027-10-31T01:15Z', 2), job('a', '2027-10-31T00:15Z', 1)], 'Europe/Paris')
  expect(fold.byDay.get('2027-10-31')?.map((j) => j.id)).toEqual(['a', 'b'])
})
test('using a day in the calendar never silently changes that day', () => {
  expect(prepareOn('2026-12-27', 'Europe/Paris', Date.parse('2026-12-22T13:13Z'))).toBe('2026-12-27T15:15')
  expect(prepareOn('2026-12-22', 'Europe/Paris', Date.parse('2026-12-22T22:58Z'))).toBe('2026-12-22T23:59')
  expect(prepareOn('2026-12-23', 'Europe/Paris', Date.parse('2026-12-22T22:58Z'))).toBe('2026-12-23T01:00')
})
