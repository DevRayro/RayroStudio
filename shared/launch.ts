import type { Product, Sale } from './model'
import { day, by, escapeCsv, summarize } from './sales'
import { monthBounds, statementSignature, type Statement } from './statements'

const MS = 86_400_000
export const windows = [1, 7, 30, 90] as const
export type Horizon = (typeof windows)[number]
export type Start = 'first' | 'created'
export type Metric = 'count' | 'net' | 'buyers'
export const coverageLabels = {
  checked: 'Mois vérifiés',
  observed: 'Provisoire',
  partial: 'En cours',
  gap: 'Relevés incomplets',
  unknown: 'Date de création inconnue',
  unsold: 'Aucune vente observée',
  mismatch: 'Création après la première vente',
  after: 'Hors historique',
} as const
type Coverage = keyof typeof coverageLabels
type Point = { count: number; net: number; buyers: number }
type Group = {
  id: string
  name: string
  created?: number
  first?: number
  rows: Sale[]
}
export type StartRow = Group & {
  from?: number
  until?: number
  state: Coverage
  stats?: ReturnType<typeof summarize>
  trend: Point[]
  sources: { key: Sale['source']; count: number; net: number }[]
  games: { place: string; title: string; count: number; net: number }[]
  rank?: number
}
function valid(at: number, now: number) {
  return Number.isSafeInteger(at) && at >= 0 && at <= Math.min(now, 8.64e15 - 95 * MS)
}

// A statement describes the import at the time it was checked. Additional
// purchases, even unpriced ones, mean the visible month must be rechecked.
export async function confirmedMonths(rows: Sale[], reports: Statement[], now = Date.now()) {
  const validRows = rows.filter((s) => valid(s.at, now))
  const monthData = by(validRows, (s) => day(s.at).slice(0, 7))
  const checked = new Set<string>()
  for (const report of reports) {
    const bounds = monthBounds(report.month),
      list = monthData.get(report.month)
    if (
      !bounds ||
      bounds.until > now ||
      !list?.length ||
      list.length !== report.count ||
      list.some((s) => s.price === null)
    )
      continue
    if ((await statementSignature(list)) === report.signature) checked.add(report.month)
  }
  return checked
}
export function launchIndex(
  products: Product[],
  sales: Sale[],
  checked: ReadonlySet<string>,
  now = Date.now(),
) {
  const months = new Set<string>()
  let earliest = Infinity,
    through = -Infinity
  for (const month of checked) {
    const m = monthBounds(month)
    if (!m || m.until > now) continue
    earliest = Math.min(earliest, m.from)
    through = Math.max(through, m.until)
    months.add(month)
  }
  const days = new Set<number>()
  const groups = new Map<string, Group>()
  for (const p of products) {
    const at = Date.parse(p.created || '')
    groups.set(p.id, { id: p.id, name: p.name, created: valid(at, now) ? at : undefined, rows: [] })
  }
  for (const s of sales) {
    if (!valid(s.at, now)) continue
    earliest = Math.min(s.at, earliest)
    through = Math.max(s.at, through)
    days.add(Math.floor(s.at / MS))
    if (s.status === 'cancelled') continue
    const g = groups.get(s.item) || { id: s.item, name: s.name, rows: [] as Sale[], first: undefined }
    g.rows.push(s)
    g.first = Math.min(g.first ?? s.at, s.at)
    groups.set(g.id, g)
  }
  for (const g of groups.values()) g.rows.sort((a, b) => a.at - b.at)
  function coverage(from: number, until: number): Coverage {
    if (from > through) return 'after'
    if (from < earliest) return 'gap'
    let verified = true
    const last = Math.min(through, until) - 1
    for (let i = Math.floor(from / MS); i <= Math.floor(last / MS); i++) {
      if (months.has(day(i * MS).slice(0, 7))) continue
      if (!days.has(i)) return 'gap'
      verified = false
    }
    if (until > through) return 'partial'
    return verified ? 'checked' : 'observed'
  }
  return { groups: [...groups.values()], earliest, through, coverage }
}
type Index = ReturnType<typeof launchIndex>
function series(rows: Sale[], from: number, through: number, step: number, n: number) {
  let j = 0,
    net = 0
  const buyers = new Set<string>()
  const points: Point[] = [{ count: 0, buyers: 0, net: 0 }]
  for (let i = 1; i <= n; i++) {
    const end = from + step * i
    if (end > through) break
    while (j < rows.length && rows[j].at < end) {
      const s = rows[j++]
      if (s.buyer) buyers.add(s.buyer)
      net += s.net
    }
    points.push({ count: j, net, buyers: buyers.size })
  }
  return points
}
export function launchTable(index: Index, anchor: Start, horizon: Horizon) {
  const duration = horizon * MS
  const ticks = ({ 1: 24, 7: 28, 30: 30, 90: 45 } as const)[horizon]
  const step = duration / ticks
  const rows = index.groups.map((g): StartRow => {
    const from = g[anchor]
    const blank = { ...g, from, trend: [], sources: [], games: [] }
    if (from === undefined) return { ...blank, state: anchor === 'first' ? 'unsold' : 'unknown' }
    if (anchor === 'created' && g.first !== undefined && g.first < from)
      return { ...blank, state: 'mismatch' }
    const until = from + duration
    const state = index.coverage(from, until)
    if (state === 'gap' || state === 'after') return { ...blank, until, state }
    const selected = g.rows.filter((s) => s.at >= from && s.at < until)
    const sources = [...by(selected, (s) => s.source)]
      .map(([, sales]) => ({
        key: sales[0].source,
        ...summarize(sales),
      }))
      .sort((a, b) => b.count - a.count || b.net - a.net)
    const games = [
      ...by(
        selected.filter((s) => s.source === 'Jeu'),
        (s) => s.location,
      ),
    ]
      .map(([place, sales]) => ({
        place,
        title: sales[0].game,
        ...summarize(sales),
      }))
      .sort((a, b) => b.count - a.count || b.net - a.net)
    return {
      ...g,
      from,
      until,
      state,
      stats: summarize(selected),
      sources,
      games,
      trend: series(selected, from, index.through, step, ticks),
    }
  })
  return { anchor, horizon, duration, step, ticks, through: index.through, rows }
}
export function median(values: number[]) {
  const n = values.length
  if (!n) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2
}
export function rankStarts(table: ReturnType<typeof launchTable>, metric: Metric, strict: boolean) {
  const eligible = (r: StartRow) => r.state === 'checked' || (!strict && r.state === 'observed')
  const complete = table.rows
    .filter(eligible)
    .sort(
      (a, b) =>
        b.stats![metric] - a.stats![metric] || (b.from ?? 0) - (a.from ?? 0) || a.id.localeCompare(b.id),
    )
  let rank = 0
  const ranked = complete.map((r, i) => {
    if (!i || complete[i - 1].stats![metric] !== r.stats![metric]) rank = i + 1
    return { ...r, rank }
  })
  const rest = table.rows
    .filter((r) => !eligible(r))
    .sort(
      (a, b) =>
        Number(!!b.stats) - Number(!!a.stats) ||
        (b.from ?? b.created ?? 0) - (a.from ?? a.created ?? 0) ||
        a.id.localeCompare(b.id),
    )
  const all: StartRow[] = [...ranked, ...rest]
  return {
    ranked,
    all,
    typical: median(complete.map((r) => r.stats![metric])),
    provisional: complete.filter((r) => r.state === 'observed').length,
  }
}
export function medianCurve(ranked: StartRow[], metric: Metric) {
  if (!ranked.length) return []
  return ranked[0].trend.map((_, i) => median(ranked.map((r) => r.trend[i][metric]))!)
}
export function launchCsv(
  table: ReturnType<typeof launchTable>,
  metric: Metric,
  strict: boolean,
  game: (g: StartRow['games'][number]) => string,
) {
  const iso = (v?: number) => (v === undefined || !Number.isFinite(v) ? '' : new Date(v).toISOString())
  const { all, ranked, typical } = rankStarts(table, metric, strict)
  const header = [
    'ID',
    'Objet',
    'Création UTC',
    'Première vente observée UTC',
    'Départ',
    'Jours',
    'Début inclus UTC',
    'Fin théorique exclue UTC',
    'Données au UTC',
    'Couverture',
    'Mois vérifiés exigés',
    'Indicateur',
    'Rang',
    'Objets classés',
    'Médiane du classement',
    'Ventes observées',
    'Net R$',
    'Versé R$',
    'En attente R$',
    'Acheteurs identifiés',
    'Jeu',
    'Site Roblox',
    'Marketplace',
    'Autre',
    'Lieu principal',
    'Jeu principal',
    'Ventes du jeu principal',
  ]
  const lines: (string | number | undefined)[][] = [header]
  for (const row of all) {
    const count = (key: Sale['source']) =>
      row.stats ? row.sources.find((s) => s.key === key)?.count || 0 : undefined
    const firstGame = row.games[0]
    lines.push([
      row.id,
      row.name,
      iso(row.created),
      iso(row.first),
      table.anchor === 'first' ? 'Première vente observée' : 'Création Roblox',
      table.horizon,
      iso(row.from),
      iso(row.until),
      iso(table.through),
      coverageLabels[row.state],
      strict ? 'Oui' : 'Non',
      ({ count: 'Ventes', net: 'Net R$', buyers: 'Acheteurs identifiés' } as const)[metric],
      row.rank,
      ranked.length,
      typical,
      row.stats?.count,
      row.stats?.net,
      row.stats?.released,
      row.stats?.held,
      row.stats?.buyers,
      count('Jeu'),
      count('Site Roblox'),
      count('Marketplace'),
      count('Autre'),
      firstGame?.place,
      firstGame ? game(firstGame) : '',
      firstGame?.count,
    ])
  }
  return '\ufeff' + lines.map((arr) => arr.map(escapeCsv).join(';')).join('\r\n')
}
