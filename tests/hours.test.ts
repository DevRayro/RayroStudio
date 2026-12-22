import { describe, expect, it } from 'vitest'
import type { Sale } from '../shared/model'
import { hourly, peakHour, indexOfHour, hourTitle, slotFile, moveHour } from '../app/hours'

const row = (date: string, buyer = 'A', net = 27, status: Sale['status'] = 'released') =>
  ({ at: Date.parse(date), buyer, net, status }) as Sale
describe('recurring hourly sales', () => {
  it('uses Monday first and exact UTC hour boundaries', () => {
    expect(indexOfHour(Date.parse('2026-12-20T23:59:59.999Z'), false)).toBe(167)
    expect(indexOfHour(Date.parse('2026-12-21T00:00:00.000Z'), false)).toBe(0)
    expect(hourTitle(167)).toBe('Dimanche · 23 h – 24 h')
    expect(slotFile({ index: 167, local: false })).toBe('-Dimanche-23h-UTC')
  })
  it('deduplicates buyers over all weeks, includes held revenue and omits cancellations', () => {
    const cells = hourly(
      [
        row('2026-12-21T00:01:00Z'),
        row('2026-12-14T00:02:00Z', 'A', 12, 'held'),
        row('2026-12-14T00:03:00Z', '', 2),
        row('2026-12-14T00:04:00Z', 'B', 900, 'cancelled'),
        row('2026-12-14T01:00:00Z', 'A', 90),
        row('2026-12-14T01:04:00Z', 'B', 9),
        row('2026-12-14T13:04:00Z', 'C', 130),
      ],
      false,
    )
    expect(cells).toHaveLength(168)
    expect(cells[0]).toEqual({ index: 0, buyers: 1, net: 41, count: 3 })
    expect(peakHour(cells, 'count')?.index).toBe(0)
    expect(peakHour(cells, 'net')?.index).toBe(13)
    expect(peakHour(cells, 'buyers')?.index).toBe(1)
  })
  it('never promotes an empty cell or counts missing buyers', () => {
    expect(peakHour(hourly([], false), 'net')).toBeUndefined()
    const cells = hourly([row('2026-12-20T23:30:00Z', '', -100)], false)
    expect(peakHour(cells, 'buyers')).toBeUndefined()
    expect(peakHour(cells, 'net')?.index).toEqual(167)
  })
  it('follows device time at the sale date, not the current UTC offset', () => {
    const dates = [
      '2026-03-29T00:58:00Z',
      '2026-03-29T01:02:00Z',
      '2026-10-25T00:30:00Z',
      '2026-10-25T01:30:00Z',
    ]
    const parsed = dates.map((iso) => new Date(iso))
    for (const d of parsed) {
      const currentDeviceTime = d.getTime() - d.getTimezoneOffset() * 60000
      expect(indexOfHour(d.getTime(), true)).toBe(indexOfHour(currentDeviceTime, false))
    }
    const cells = hourly(
      dates.map((s) => row(s)),
      true,
    )
    expect(cells.reduce((sum, c) => sum + c.count, 0)).toEqual(4)
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Paris') {
      expect(cells[146]).toMatchObject({ count: 2, buyers: 1 })
      expect(cells[147].count).toBe(1)
      expect(cells[145].count).toBe(1)
    }
  })
  it('keeps focus within 168 cells across touch pages and day edges', () => {
    expect(moveHour(7, 'ArrowRight')).toBe(8)
    expect(moveHour(167, 'ArrowRight')).toBe(144)
    expect(moveHour(0, 'ArrowLeft')).toBe(23)
    expect(moveHour(0, 'ArrowUp')).toBe(144)
    expect(moveHour(167, 'ArrowDown')).toBe(23)
    expect(moveHour(37, 'End')).toBe(47)
    expect(moveHour(37, 'Home')).toBe(24)
    expect(moveHour(37, 'Enter')).toBeUndefined()
  })
})
