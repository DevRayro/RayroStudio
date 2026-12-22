import { test, expect } from 'vitest'
import type { Sale, Product } from '../shared/model'
import { costProblem, resultFor, emptyCosts, costTable, rollup, costCsv } from '../shared/costs'
const sale = (net: number, status: Sale['status'], item = '23'): Sale => ({
  at: 1234,
  id: 'notExported',
  item,
  buyer: 'notExported',
  name: 'Asset',
  kind: 'Asset',
  source: 'Autre',
  location: '',
  game: '',
  net,
  price: 160,
  status,
})
const costs = { upload: 80, advance: 1000, repaid: 320, promotion: 300, creation: 20 }
const stored = { item: '23', version: 8, updated: Date.UTC(2026, 1, 1), costs }
const input = [sale(90, 'released'), sale(30, 'held'), sale(80, 'other'), sale(888, 'cancelled')]
test('only paid sales and actual rebates count toward proceeds, no extrapolated rebate or gross sale price', () => {
  const i = costTable(input, [], [stored])[0]
  expect(i.sales).toEqual({ count: 3, unconfirmed: 1, released: 90, held: 30, other: 80 })
  expect(i.result).toMatchObject({
    spent: 1400,
    received: 410,
    balance: -990,
    includingHeld: -960,
    average: 60,
    needed: 16,
    outstanding: 680,
  })
  expect(i.result?.rate).toBeCloseTo((-990 / 1400) * 100)
  expect(resultFor(i.sales, { ...emptyCosts(), upload: 110 })).toMatchObject({
    balance: -20,
    includingHeld: 10,
    needed: 0,
  })
  expect(resultFor(i.sales, { ...emptyCosts(), upload: 121 })).toMatchObject({
    balance: -31,
    includingHeld: -1,
    needed: 1,
  })
  expect(resultFor(i.sales, emptyCosts())).toMatchObject({ balance: 90, rate: null })
})
test('unfilled items stay visible without inventing costs, costs remain even with no sales', () => {
  const products: Product[] = [{ id: '66', kind: 42, image: '', name: 'Zero', price: 100 }]
  const rows = costTable([...input, sale(8400, 'released', '88')], products, [
    stored,
    { ...stored, item: '33' },
    { ...stored, item: '66', costs: null },
    { ...stored, item: '44', costs: null },
  ])
  expect(rows.map((r) => r.id).sort()).toEqual(['23', '33', '66', '88'])
  expect(rows.find((r) => r.id === '33')?.result).toMatchObject({
    balance: -1080,
    average: null,
    needed: null,
  })
  expect(rows.find((r) => r.id === '66')?.version).toBe(8)
  expect(rows.find((r) => r.id === '88')?.result).toBeNull()
  expect(rollup(rows)).toMatchObject({
    count: 2,
    positive: 0,
    totals: { spent: 2800, balance: -2070, includingHeld: -2040 },
  })
  const blank = costTable([sale(0, 'released')], [], [stored])[0]
  expect(blank.result).toMatchObject({ average: 0, needed: null })
  const negative = costTable([sale(-14, 'released'), sale(3, 'held')], [], [stored])[0]
  expect(negative.result).toMatchObject({ balance: -1094, needed: null })
})
test('validation includes rebate ceilings and CSV stays numeric with no clients or spreadsheet formulas', () => {
  for (const n of [NaN, -1, 1.5, 1_000_000_000, Infinity])
    expect(costProblem({ ...costs, creation: n })).toBeTruthy()
  expect(costProblem({ ...costs, repaid: 1001 })).toBeTruthy()
  expect(costProblem({ ...costs, repaid: 1000 })).toBe('')
  const row = costTable(input, [], [stored])[0]
  row.name = '=2+2'
  const csv = costCsv([row], '5')
  expect(csv).toContain("'=2+2")
  expect(csv).not.toContain('notExported')
  expect(csv).toContain(';1400;-990;-960;16;')
})
