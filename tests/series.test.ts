import { describe, it, expect } from 'vitest'
import type { Sale } from '../shared/model'
import { dayMs, granularity, periods, series } from '../app/series'

const stamp = (s: string) => Date.parse(s)
const row = (at: string, buyer = 'A', net = 26, status: Sale['status'] = 'released') =>
  ({ at: stamp(at), buyer, net, status }) as Sale
describe('calendar periods for sales', () => {
  it('starts on UTC Mondays, clips both edges and never treats the rest of the current week as zero sales', () => {
    const bins = periods(stamp('2026-12-10'), stamp('2026-12-23'), 'week', stamp('2026-12-22T05:55:00Z'))
    expect(bins.map((b) => [b.start, b.end, b.partial])).toEqual([
      [stamp('2026-12-10'), stamp('2026-12-14'), true],
      [stamp('2026-12-14'), stamp('2026-12-21'), false],
      [stamp('2026-12-21'), stamp('2026-12-22T05:55:00Z'), true],
    ])
  })
  it('changes month lengths, handles leap years and crosses years without drifting', () => {
    const bins = periods(stamp('2023-12-01'), stamp('2024-04-01'), 'month')
    expect(bins.map((b) => (b.end - b.start) / dayMs)).toEqual([31, 31, 29, 31])
    expect(bins.every((b) => !b.partial)).toBe(true)
    const result = series([row('2024-02-29T23:59:59.999Z'), row('2024-03-01'), row('2024-04-01')], bins)
    expect(result.map((b) => b.count)).toEqual([0, 0, 1, 1])
  })
  it('counts unique buyers once per interval, respects the partial cutoff and skips cancelled payments', () => {
    const bins = periods(stamp('2026-12-21'), stamp('2026-12-23'), 'day', stamp('2026-12-22T05:55:00Z'))
    const result = series(
      [
        row('2026-12-21T02:00:00Z'),
        row('2026-12-21T05:00:00Z', 'A', 12, 'held'),
        row('2026-12-21T03:00:00Z', 'B', 900, 'cancelled'),
        row('2026-12-22T03:00:00Z', 'A'),
        row('2026-12-22T05:55:00Z', 'B'),
      ],
      bins,
    )
    expect(result[0]).toMatchObject({ average: 19, net: 38, count: 2, buyers: 1, held: 12 })
    expect(result[1]).toMatchObject({ count: 1, buyers: 1, held: 0, partial: true })
  })
  it('compares the same elapsed hours on an unfinished day, including shifted intervals', () => {
    const bins = periods(stamp('2026-12-22'), stamp('2026-12-23'), 'auto', stamp('2026-12-22T05:55:00Z'))
    const previous = series([row('2026-12-21T05:54:50Z'), row('2026-12-21T05:59:00Z')], bins, dayMs)
    expect(previous[5]).toMatchObject({ count: 1, partial: true, missing: false })
    expect(previous[6]).toMatchObject({ count: 0, partial: true, missing: true })
    expect(previous.filter((b) => !b.missing)).toHaveLength(6)
  })
  it('bounds overly dense or invalid time series', () => {
    expect(granularity(365, 'hour')).toBe('week')
    expect(granularity(31, 'month')).toBe('month')
    expect(granularity(5, 'week')).toBe('day')
    expect(periods(0, Number.POSITIVE_INFINITY, 'hour')).toEqual([])
    expect(periods(0, 0, 'auto')).toEqual([])
  })
})
