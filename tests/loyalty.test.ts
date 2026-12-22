import { describe, expect, it } from 'vitest'
import type { Sale } from '../shared/model'
import { analyze, indexBuyers, loyaltyCsv, delayLabel } from '../shared/loyalty'
const midnight = Date.parse('2026-03-01T00:00:00Z')
const day = 86400000
let row = 0
function buy(who: string, when: number, item = '22', props: Partial<Sale> = {}): Sale {
  return {
    id: String(++row),
    at: midnight + when,
    item,
    buyer: who,
    name: 'Mask ' + item,
    kind: 'Asset',
    source: 'Site Roblox',
    location: '',
    game: '',
    net: 12,
    price: 45,
    status: 'released',
    ...props,
  }
}
describe('first observed purchase and follow-up', () => {
  it('excludes incomplete buyers even when they have already returned, and includes the exact right boundary', () => {
    const sales = [
      buy('a', day),
      buy('a', day + 1),
      buy('a', 8 * day),
      buy('a', 8 * day + 1),
      buy('b', day + 1),
      buy('b', day + 2),
      buy('c', 0),
    ]
    const { buyers, periods } = indexBuyers(sales, sales.slice().reverse(), midnight + day * 8)
    const p = periods[0].points
    expect(p.get(7)).toEqual({
      buyers: 3,
      mature: 2,
      again: 1,
      afterDay: 1,
      count: 2,
      net: 24,
      ratio: 50,
      median: 1,
    })
    expect(p.get(30)).toMatchObject({ buyers: 3, mature: 0, again: 0, net: 0 })
    expect(p.get(90)?.ratio).toBeUndefined()
    expect(analyze(buyers, midnight + day * 8, 1, true).stats).toMatchObject({
      mature: 3,
      again: 2,
      count: 2,
      afterDay: 0,
    })
  })
  it('applies filters to the original purchase while following later items from the entire group', () => {
    const first = buy('a', 0, '111')
    const history = [
      first,
      buy('a', day, '222', { status: 'held', source: 'Jeu', location: '2345', net: 19 }),
      buy('b', -day, '999'),
      buy('b', 0, '111'),
      buy('a', day + 2, '222', { source: 'Jeu', location: '2345' }),
      buy('a', day + 3, '333'),
      buy('a', day + 4, '444', { status: 'cancelled' }),
    ]
    const last = midnight + 30 * day
    const t = indexBuyers(
      history.filter((s) => s.item === '111'),
      history,
      last,
    )
    const d = analyze(t.buyers, last, 30, true)
    expect(d.stats).toEqual({
      buyers: 1,
      mature: 1,
      again: 1,
      afterDay: 1,
      count: 3,
      net: 43,
      ratio: 100,
      median: day,
    })
    expect(d.follow).toHaveLength(2)
    expect(d.follow[0]).toMatchObject({ buyers: 1, count: 2, item: '222', net: 31 })
    expect(d.origins[0]).toMatchObject({ buyers: 1, count: 1, item: '111' })
    expect(d.channels[0]).toMatchObject({ buyers: 1, count: 2, item: '2345', net: 31 })
    expect(indexBuyers([history[1]], history, last).buyers).toHaveLength(0)
  })
  it('never counts a simultaneous initial basket as a return or guesses its first product', () => {
    const history = [buy('a', 0, '111'), buy('a', 0, '222'), buy('a', 90000, '333'), buy('b', 0), buy('b', 0)]
    const last = midnight + 30 * day
    const t = indexBuyers(history, history, last)
    const d = analyze(t.buyers, last, 7, true)
    expect(d.stats).toMatchObject({ buyers: 2, again: 1, median: 90000, net: 12 })
    expect(d.origins).toEqual([])
    expect(d.follow.map((x) => x.item)).toEqual(['333'])
  })
  it('uses UTC months, excludes cancelled, invalid and anonymous purchases, and exports totals only', () => {
    const sales = [
      buy('first-private', -1),
      buy('first-private', 59999),
      buy('first-private', day, 'any', { status: 'cancelled' }),
      buy('b', 0),
      buy('b', 3 * 60000),
      buy('c', NaN),
      buy('', 10),
      buy('end', 91 * day),
    ]
    const last = midnight + day * 90
    const t = indexBuyers(sales, sales, last)
    expect(t.excluded).toBe(1)
    expect(t.periods.map((p) => p.month)).toEqual(['2026-03', '2026-02'])
    expect(analyze(t.buyers, last, 1).stats).toMatchObject({ buyers: 2, net: 24, median: 120000 })
    const csv = loyaltyCsv(t.periods, last)
    expect(csv.split('\r\n')).toHaveLength(9)
    expect(csv).not.toContain('first-private')
    expect(csv).not.toContain('Mask')
    expect(csv).toContain('"2026-03";"90";"1";"1";"0";"1";"100.00000"')
    expect(delayLabel(30000)).toBe('< 1 min')
    expect(delayLabel(120000)).toBe('2 min')
    expect(delayLabel(3600000 + 120000)).toBe('1 h 2 min')
    expect(delayLabel(2 * day + 3600000)).toBe('2 j 1 h')
    expect(delayLabel()).toBe('—')
  })
})
