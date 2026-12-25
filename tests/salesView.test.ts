import { expect, it } from 'vitest'
import type { Sale } from '../shared/model'
import { decodeSalesView, encodeSalesView } from '../shared/salesView'
import { compatible, matches } from '../shared/reconcile'
import { summarize } from '../shared/sales'
import { hourly } from '../app/hours'
import { indexBuyers, loyaltyCsv } from '../shared/loyalty'
import { collectView, maxViewRows, SalesCache } from '../worker/readSales'
import { readDashboard } from '../app/readDashboard'

const start = Date.UTC(2026, 1, 1)
const sale = (i: number, extra: Partial<Sale> = {}): Sale => ({
  id: 'opaque-sale-' + i,
  buyer: 'opaque-buyer-' + (i % 4),
  item: '910',
  name: '白 · masque [à, "🔴"]',
  price: 55,
  at: start - i * 61000,
  kind: 'FaceAccessory',
  net: 25,
  status: 'released',
  location: '9',
  source: 'Jeu',
  game: 'I·II',
  ...extra,
})
const wire = (arr: Sale[]) => JSON.parse(JSON.stringify(encodeSalesView(arr, 37)))

it('preserves sale order, blanks, repeat buyers, equal dates, labels and all metrics without persistent identifiers', () => {
  const input = [
    sale(0, { price: 0, net: 0 }),
    sale(1, { source: 'Marketplace', at: start, location: '', game: '', status: 'held' }),
    sale(2, { buyer: '', status: 'other', source: 'Autre', price: null, location: '', game: '' }),
    sale(3, { buyer: '', net: -0.75, status: 'cancelled', source: 'Site Roblox', location: '', game: '' }),
    sale(4, { name: 'Nom initial', linked: true }),
    sale(5, { game: 'I', location: '3' }),
    sale(6, { buyer: 'opaque-buyer-0', at: start - 7 * 86400000 }),
    sale(7, { at: start - 31 * 86400000 }),
  ]
  const view = wire(input)
  expect(JSON.stringify(view)).not.toContain('opaque-')
  expect(view.products).toHaveLength(2)
  expect(view.origins).toHaveLength(5)
  const copy = decodeSalesView(view)
  const data = ({ id, buyer, ...row }: Sale) => row
  expect(copy.map(data)).toEqual(input.map(data))
  expect(new Set(copy.map((x) => x.id)).size).toBe(input.length)
  expect(copy[0].buyer).toBe(copy[6].buyer)
  expect(copy[0].buyer).not.toBe(copy[1].buyer)
  expect(copy[2].buyer).toBe('')
  expect(summarize(copy)).toEqual(summarize(input))
  expect(hourly(copy, false)).toEqual(hourly(input, false))
  const cohorts = (x: Sale[]) => loyaltyCsv(indexBuyers(x, x, start).periods, start)
  expect(cohorts(copy)).toEqual(cohorts(input))
  expect(decodeSalesView(wire([]))).toEqual([])
})

it('only releases stable IDs for the exact ambiguous pairs available for review', () => {
  const records = [
    sale(0),
    sale(1, { buyer: 'opaque-buyer-0', price: null, source: 'Autre' }),
    sale(2, { buyer: 'opaque-buyer-0', price: null, source: 'Autre' }),
    sale(3, { buyer: 'opaque-buyer-0', price: null, source: 'Autre', linked: true }),
    sale(4, { status: 'cancelled' }),
    sale(5),
    sale(6, { buyer: 'opaque-buyer-0', price: null, source: 'Autre', at: start - 600001 }),
  ]
  const view = wire(records)
  const copy = decodeSalesView(view)
  expect(view.review).toEqual(records.slice(0, 3).map((s, i) => [i, s.id]))
  expect(JSON.stringify(view)).not.toContain('opaque-buyer')
  const ids = (rows: Sale[]) => matches(rows).map(({ feed, statement }) => [feed.id, statement.id])
  expect(ids(copy)).toEqual(ids(records))
  expect(ids(copy)).toHaveLength(2)
})
it('reviews long and unsorted histories in exactly the original order up to the 50th pair', () => {
  const rows = Array.from({ length: 400 }, (_, i) =>
    sale(i, {
      at: start - ((i * 73511) % 3300000),
      buyer: 'same',
      price: i % 3 === 0 ? null : 7,
      source: i % 3 === 0 ? 'Autre' : 'Marketplace',
    }),
  )
  const expected = rows
    .slice(0, 15)
    .flatMap((feed) => rows.filter((s) => compatible(s, feed)).map((statement) => ({ statement, feed })))
  expect(matches(rows)).toEqual(expected.slice(0, 50))
  expect(
    matches(
      Array.from({ length: 5000 }, (_, i) => sale(i, { buyer: 'repeat', price: null, source: 'Autre' })),
    ),
  ).toEqual([])
})
it('rejects invalid dictionaries, times and anonymous buyer references', () => {
  for (const [column, bad] of [
    [0, 1],
    [1, 1],
    [2, 1],
    [3, NaN],
    [4, Infinity],
    [5, 7],
    [6, 2],
    [6, -2],
    [6, 0.5],
    [7, 2],
  ]) {
    const view = wire([sale(0), sale(1)])
    view.lines[1][column] = bad
    expect(() => decodeSalesView(view)).toThrow()
  }
  const orphan = wire([sale(0, { buyer: '' }), sale(1)])
  orphan.lines[1][6] = 1
  expect(() => decodeSalesView(orphan)).toThrow()
})

it('caches one private group and revision and stops at both memory limits', async () => {
  let reads = 0
  const load = () => [{ v: JSON.stringify(sale(++reads)), linked: 1 }]
  const cache = new SalesCache()
  const read = (group: string, revision: number, known: string | null, time = start) =>
    cache.read(group, revision, known, time, load).json()
  const a = await read('89', 1, null)
  expect(await read('89', 1, null)).toEqual(a)
  expect(await read('89', 1, '1')).toEqual({ format: 'unchanged', version: 1 })
  expect(reads).toBe(1)
  expect(await read('90', 1, null)).not.toEqual(a)
  await read('90', 2, '1')
  await read('90', 2, null, start + 300001)
  expect(reads).toBe(4)
  const row = load()[0]
  expect(collectView(Array(maxViewRows + 1).fill(row), 5)).toEqual({ format: 'pages', version: 5 })
  const huge = JSON.stringify(sale(0, { name: 'h'.repeat(8000) }))
  expect(collectView(Array(1400).fill({ v: huge, linked: 0 }), 5)).toEqual({ format: 'pages', version: 5 })
})

const fixture = (replies: unknown[]) => {
  const paths: string[] = []
  return {
    paths,
    read: async <T>(path: string): Promise<T> => {
      paths.push(path)
      const result = replies.shift()
      if (result instanceof Error) throw result
      return result as T
    },
  }
}
it('reloads a paginated snapshot if a second device imported new sales and never publishes mixed versions', async () => {
  const paged = (version: number) => ({ format: 'pages', version })
  const firstPage = Array.from({ length: 2000 }, (_, i) => sale(i))
  firstPage[1999].id = 'a+b/c'
  const { read, paths } = fixture([
    paged(7),
    firstPage,
    [sale(2000)],
    paged(8),
    [sale(2)],
    { format: 'unchanged', version: 8 },
  ])
  expect(await readDashboard(read, 6)).toEqual({ rows: [sale(2)], version: 8 })
  expect(paths).toEqual([
    'sales/view?version=6',
    'sales',
    'sales?before=' + firstPage[1999].at + '&after=a%2Bb%2Fc',
    'sales/view?version=7',
    'sales',
    'sales/view?version=8',
  ])
  const lost = fixture([paged(1), [sale(1)], paged(2), [sale(2)], paged(3)])
  await expect(readDashboard(lost.read)).rejects.toThrow('changed')
  const duplicates = fixture([paged(1), firstPage, [sale(0)]])
  await expect(readDashboard(duplicates.read)).rejects.toThrow('changed')
})
it('tolerates older servers, conserves unchanged rows and does not retry missing authentication', async () => {
  const rollback = fixture([Object.assign(Error('old'), { status: 404 }), [sale(1)]])
  expect(await readDashboard(rollback.read)).toEqual({ rows: [sale(1)] })
  const known = fixture([{ format: 'unchanged', version: 3 }])
  expect(await readDashboard(known.read, 3)).toEqual({ version: 3 })
  expect(known.paths).toEqual(['sales/view?version=3'])
  const blocked = fixture([Object.assign(Error('sign in'), { status: 401 })])
  await expect(readDashboard(blocked.read)).rejects.toThrow('sign in')
  expect(blocked.paths).toHaveLength(1)
})
