import { describe, expect, it } from 'vitest'
import type { Sale, Product } from '../shared/model'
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
import {
  confirmedMonths,
  launchIndex,
  launchTable,
  rankStarts,
  medianCurve,
  launchCsv,
  windows,
} from '../shared/launch'
import { statementSignature, type Statement } from '../shared/statements'
const product = (id: string, offset = 0): Product => ({
  id,
  name: 'Mask ' + id,
  price: 45,
  kind: 42,
  image: '',
  created: new Date(midnight + offset).toISOString(),
})
const mar = new Set(['2026-03'])
const index = (items: Product[], sales: Sale[], months = mar) =>
  launchIndex(items, sales, months, midnight + 180 * day)
describe('comparaisons à âge égal', () => {
  it('starts on the first non-cancelled event and keeps simultaneous orders and only the left endpoint', () => {
    const h = index(
      [product('22')],
      [
        buy('f', 2 * day, '22'),
        buy('a', day, '22', { source: 'Jeu', location: '42', status: 'held' }),
        buy('a', day, '22', { source: 'Jeu', location: '42' }),
        buy('ab', 0, '22', { status: 'cancelled' }),
        buy('b', 2 * day - 1, '22', { source: 'Marketplace' }),
      ],
    )
    const r = launchTable(h, 'first', 1).rows[0]
    expect(r.from).toBe(midnight + day)
    expect(r.stats).toMatchObject({ count: 3, net: 36, buyers: 2, held: 12, released: 24 })
    expect(r.trend[0]).toEqual({ count: 0, net: 0, buyers: 0 })
    expect(r.trend[1]).toEqual({ count: 2, net: 24, buyers: 1 })
    expect(r.trend.at(-1)).toEqual({ count: 3, net: 36, buyers: 2 })
    expect(r.games[0]).toMatchObject({ place: '42', count: 2, net: 24 })
    expect(r.sources[1].key).toBe('Marketplace')
    expect(launchTable(h, 'created', 1).rows[0].stats?.count).toBe(0)
  })
  it('keeps unsold products, delisted IDs, unknown dates and contradictions distinct', () => {
    const h = index([product('1'), product('2', 2 * day)], [buy('b', day, '2'), buy('a', day, '3')])
    const table = launchTable(h, 'created', 7)
    expect(table.rows.map((r) => r.state)).toEqual(['checked', 'mismatch', 'unknown'])
    expect(rankStarts(table, 'count', false).ranked.map((r) => r.stats?.count)).toEqual([0])
    const first = launchTable(h, 'first', 7)
    expect(first.rows.map((r) => r.state)).toEqual(['unsold', 'checked', 'checked'])
    expect(rankStarts(first, 'count', false).ranked.map((r) => r.rank)).toEqual([1, 1])
  })
  it('identifies gaps, does not extrapolate a quiet period and treats a closed month as a half-open interval', () => {
    const h = index([product('1', 30 * day), product('2', 30 * day + 1), product('3', 31 * day + 50)], [])
    const t = launchTable(h, 'created', 1)
    expect(t.rows.map((r) => r.state)).toEqual(['checked', 'partial', 'after'])
    expect(t.rows[1].trend).toHaveLength(24)
    expect(t.rows[2].stats).toBeUndefined()
    const gap = index([product('1', -1)], [buy('a', 0), buy('a', 7 * day)], new Set())
    expect(launchTable(gap, 'first', 7).rows.find((r) => r.id === '22')?.state).toBe('gap')
    expect(launchTable(gap, 'created', 1).rows[0].state).toBe('gap')
    expect(rankStarts(launchTable(gap, 'first', 7), 'net', false).typical).toBeUndefined()
  })
  it('excludes provisional and unfinished windows from strict mode, ignores future records and anonymous buyers', () => {
    const h = index([], [buy('', 0), buy('', day), buy('c', 400 * day), buy('p', 1, '24')], new Set())
    const t = launchTable(h, 'first', 1)
    expect(t.rows.map((r) => r.state)).toEqual(['observed', 'partial'])
    expect(t.rows[0].stats?.buyers).toBe(0)
    expect(rankStarts(t, 'count', true).ranked).toHaveLength(0)
    expect(rankStarts(t, 'count', false).ranked.map((r) => r.id)).toEqual(['22'])
  })
  it('computes competition ranks for ties, whole-set medians per age, game and website columns, no buyers in CSV', () => {
    const input = [
      buy('secret-id', 0, '22', { name: '=1+1', game: '=2+2', source: 'Jeu', location: '234' }),
      buy('b', 32, '22'),
      buy('a', 0, '23'),
      buy('c', 100, '23'),
      buy('c', 0, '24'),
    ]
    const t = launchTable(index([product('25')], input), 'first', 1)
    const { ranked, typical } = rankStarts(t, 'count', false)
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3])
    expect(typical).toBe(2)
    expect(medianCurve(ranked, 'net').at(-1)).toBe(24)
    expect(medianCurve(ranked.slice(1), 'net').at(-1)).toBe(18)
    const csv = launchCsv(t, 'count', false, (g) => g.title)
    expect(csv).toContain("'=1+1")
    expect(csv).toContain("'=2+2")
    expect(csv).not.toContain('secret-id')
    expect(csv).toContain('Aucune vente observée')
    expect(csv.split('\n')).toHaveLength(5)
  })
  it('matches every horizon at millisecond precision without a calendar or timezone shift', () => {
    const h = index(
      [product('22', day - 45)],
      Array.from({ length: 95 }, (_, i) => buy('a', i * day + day - 45)),
      new Set(),
    )
    for (const n of windows) {
      const t = launchTable(h, 'created', n)
      expect(t.step * t.ticks).toBe(n * day)
      expect(t.rows[0].trend.at(-1)).toEqual({ net: n * 12, buyers: 1, count: n })
      expect(t.rows[0].state).toBe('observed')
    }
  })
  it('checks monthly contents against the current visible rows before treating zero-sales days as covered', async () => {
    const rows = [buy('b', day, '23'), buy('other', 2 * day)]
    const report: Statement = {
      month: '2026-03',
      signature: await statementSignature(rows),
      checked: 0,
      count: 2,
      net: 24,
      candidates: [],
      preferred: false,
    }
    expect([...(await confirmedMonths(rows, [report], midnight + 31 * day))]).toEqual(['2026-03'])
    expect((await confirmedMonths(rows, [report], midnight + 30 * day)).size).toBe(0)
    expect(
      (await confirmedMonths([...rows, buy('b', 1, '22', { price: null })], [report], midnight + 31 * day))
        .size,
    ).toBe(0)
    rows[0].net = 10
    expect((await confirmedMonths(rows, [report], midnight + 31 * day)).size).toBe(0)
  })
})
