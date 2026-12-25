import { costFields, costProblem, sameCosts, type Costs, type CostRow } from '../shared/costs'
import { isId } from '../shared/model'
import { check } from './roblox'

export function costLedger(store: DurableObjectStorage, group: string, body?: unknown) {
  const sql = store.sql
  sql.exec(
    'CREATE TABLE IF NOT EXISTS item_costs(g TEXT NOT NULL,item TEXT NOT NULL,v TEXT NOT NULL,PRIMARY KEY(g,item))',
  )
  const rows = sql.exec<{ v: string }>('SELECT v FROM item_costs WHERE g=? ORDER BY item', group).toArray()
  const saved = new Map(
    rows.map(({ v }) => {
      const row = JSON.parse(v) as CostRow
      return [row.item, row] as const
    }),
  )
  if (body === undefined) return [...saved.values()]
  const entries = (body as { changes?: unknown })?.changes
  check(
    Array.isArray(entries) && entries.length >= 1 && entries.length <= 100,
    'Choose from 1 to 100 objects to change.',
  )
  const ids = new Set<string>()
  const updates: CostRow[] = []
  const updated = Date.now()
  for (const proposal of entries) {
    const item = proposal?.item,
      version = proposal?.version
    check(
      isId(item) && !ids.has(item) && Number.isSafeInteger(version) && version >= 0,
      'Check the selection of objects.',
    )
    ids.add(item)
    let costs: Costs | null = null
    if (proposal.costs !== null) {
      const issue = costProblem(proposal.costs)
      check(!issue, issue)
      costs = Object.fromEntries(costFields.map((k) => [k, proposal.costs[k]])) as Costs
    }
    const previous = saved.get(item)
    if (previous && sameCosts(previous.costs, costs) && [version, version + 1].includes(previous.version))
      continue
    check(
      version === (previous?.version ?? 0),
      'Charges have changed since another device. Recharge the amounts of the group.',
      409,
    )
    if (!previous && !costs) continue
    updates.push({ item, version: version + 1, updated, costs })
  }
  if (updates.length) {
    // Validation and writes run in one synchronous turn. Tombstones retain
    // versions so a stale edit cannot resurrect cleared costs.
    store.transactionSync(() => {
      for (const row of updates) {
        sql.exec(
          'INSERT OR REPLACE INTO item_costs(g,item,v) VALUES(?,?,?)',
          group,
          row.item,
          JSON.stringify(row),
        )
        saved.set(row.item, row)
      }
    })
  }
  return [...saved.values()]
}
