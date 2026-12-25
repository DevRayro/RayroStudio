import type { Sale, Product } from './model'
import { escapeCsv } from './sales'

export const costFields = ['upload', 'advance', 'repaid', 'creation', 'promotion'] as const
export type Expense = (typeof costFields)[number]
export type Costs = Record<Expense, number>
export type CostRow = { item: string; version: number; updated: number; costs: Costs | null }
export const emptyCosts = (): Costs => ({ upload: 0, advance: 0, repaid: 0, creation: 0, promotion: 0 })
export const labels: Record<Expense, string> = {
  upload: 'Shipping costs',
  advance: 'Advances paid',
  repaid: 'Refunded advance',
  creation: 'Creation and other costs',
  promotion: 'Promotion',
}
export function costProblem(amounts: Costs) {
  if (
    !amounts ||
    costFields.some((k) => !Number.isSafeInteger(amounts[k]) || amounts[k] < 0 || amounts[k] > 999999999)
  )
    return 'Enter whole numbers from 0 to 99999 999 R$.'
  if (amounts.repaid > amounts.advance) return 'The refund exceeds the advance paid.'
  return ''
}
export function sameCosts(a: Costs | null, b: Costs | null) {
  return a === b || !!(a && b && costFields.every((k) => a[k] === b[k]))
}
export type Proceeds = { released: number; held: number; other: number; count: number; unconfirmed: number }
const emptyIncome = (): Proceeds => ({ released: 0, held: 0, other: 0, count: 0, unconfirmed: 0 })
export function resultFor(s: Proceeds, b: Costs) {
  const spent = b.upload + b.advance + b.creation + b.promotion
  const exposure = spent - b.repaid
  const received = s.released + b.repaid
  const balance = received - spent
  const includingHeld = balance + s.held
  const known = s.count - s.unconfirmed
  const net = s.held + s.released
  // Multiply before dividing instead of rounding the average payout.
  const needed =
    includingHeld >= 0 ? 0 : net > 0 && known > 0 ? Math.ceil((-includingHeld * known) / net) : null
  return {
    spent,
    exposure,
    received,
    balance,
    includingHeld,
    needed,
    average: known ? net / known : null,
    rate: spent ? (balance / spent) * 100 : null,
    outstanding: b.advance - b.repaid,
  }
}
export function costTable(sales: Sale[], catalog: Product[], saved: CostRow[]) {
  const names = new Map<string, string>()
  const sums = new Map<string, Proceeds>()
  for (const p of catalog) names.set(p.id, p.name)
  for (const s of sales) {
    if (!names.has(s.item)) names.set(s.item, s.name)
    if (s.status === 'cancelled') continue
    const info = sums.get(s.item) ?? emptyIncome()
    info[s.status] += s.net
    info.count++
    if (s.status === 'other') info.unconfirmed++
    sums.set(s.item, info)
  }
  const recorded = new Map(saved.map((row) => [row.item, row]))
  for (const row of saved) if (row.costs && !names.has(row.item)) names.set(row.item, 'Item ' + row.item)
  return Array.from(names, ([id, name]) => {
    const row = recorded.get(id),
      costs = row?.costs ?? null
    const sales = sums.get(id) ?? emptyIncome()
    return {
      id,
      name,
      sales,
      version: row?.version ?? 0,
      updated: row?.updated ?? 0,
      costs,
      result: costs ? resultFor(sales, costs) : null,
    }
  }).sort(
    (a, b) =>
      b.sales.released - a.sales.released ||
      b.sales.count - a.sales.count ||
      a.name.localeCompare(b.name, 'en') ||
      a.id.localeCompare(b.id),
  )
}
export type CostEntry = ReturnType<typeof costTable>[number]
export function rollup(items: CostEntry[]) {
  const income = emptyIncome(),
    costs = emptyCosts()
  let count = 0,
    positive = 0
  for (const item of items) {
    if (!item.costs || !item.result) continue
    count++
    if (item.result.balance >= 0) positive++
    for (const k of costFields) costs[k] += item.costs[k]
    for (const k of ['released', 'held', 'other', 'unconfirmed', 'count'] as const) income[k] += item.sales[k]
  }
  return { count, positive, income, costs, totals: resultFor(income, costs) }
}
export function costCsv(list: CostEntry[], group: string) {
  const rows = [
    [
      'Group',
      'Item',
      'ID',
      'Sales',
      'Released earnings',
      'Net on hold',
      'Net without confirmed status',
      'Costs provided',
      ...costFields.map((k) => labels[k]),
      'Expenses',
      'Profit paid',
      'Result if expectations are met',
      'Estimated additional sales',
      'UTC input',
    ],
    ...list.map((i) => [
      group,
      i.name,
      i.id,
      i.sales.count,
      i.sales.released,
      i.sales.held,
      i.sales.other,
      i.costs ? 'Yes' : 'No',
      ...costFields.map((k) => i.costs?.[k]),
      i.result?.spent,
      i.result?.balance,
      i.result?.includingHeld,
      i.result?.needed,
      i.updated && i.costs ? new Date(i.updated).toISOString() : '',
    ]),
  ]
  return (
    '\ufeff' +
    rows
      .map((row) =>
        row
          .map((v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : escapeCsv(v ?? '')))
          .join(';'),
      )
      .join('\r\n')
  )
}
