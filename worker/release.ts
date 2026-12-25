import type { Job } from '../shared/model'
import type { Order } from '../shared/market'
import {
  releaseWindow,
  releaseStart,
  saleCutoff,
  type AutoSale,
  type UseAutoSale,
  type SalePlan,
} from '../shared/release'
import { numeric, remote, check } from './roblox'
import { readListing, quote, fresh } from './market'
import { matchingName } from './queue'

const safeAmount = (n: unknown, min: number) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= 1e9
const day = 86400000
function checkTime(start: number | null, due: number, until: number) {
  const earliest = Math.max(Date.now(), due) + 60000
  check(
    earliest < until &&
      (start === null || (Number.isSafeInteger(start) && start > earliest && start < until)),
    'Choose a preparation and sale within the authorization period. Allow at least a minute for approval.',
  )
}
async function payingUser(payer: string) {
  const user = await remote('https://users.roblox.com/v1/users/' + numeric(payer), {}, 'Publisher account')
  check(
    String(user.id) === payer &&
      user.isBanned === false &&
      typeof user.name === 'string' &&
      user.name.length > 0,
    'Invalid paying account.',
  )
  return user.name as string
}

export async function makeAutoSale(
  input: any,
  group: string,
  version: number,
  expires: number,
): Promise<AutoSale> {
  const { price, maxFee, regional, count, payer } = input
  check(
    safeAmount(price, 1) && safeAmount(maxFee, 0) && typeof regional === 'boolean',
    'Enter a whole sale price and fee limit in Robux.',
  )
  check(safeAmount(count, 1) && count <= 30, 'Choose between 1 and 30 masks.')
  const username = await payingUser(numeric(payer))
  const until = Math.min(expires, Date.now() + releaseWindow)
  check(until > Date.now() + 60000, 'Sign in again before enabling auto-sale.', 409)
  return {
    id: crypto.randomUUID(),
    profileVersion: version,
    group,
    payer,
    username,
    price,
    maxFee,
    regional,
    count,
    remaining: count,
    until,
  }
}

// Called inside the same transaction that inserts the jobs. The client can
// choose only a time and the id of this device's current approval.
export function allocateSales(rule: AutoSale, use: UseAutoSale, jobs: Job[]) {
  check(
    rule.id === use?.id && rule.remaining >= jobs.length && jobs.length > 0,
    'Auto-sale changed or has too few masks left. Check your limits.',
    409,
  )
  check(
    use.starts === undefined ||
      (Array.isArray(use.starts) &&
        jobs.length > 1 &&
        use.starts.length === jobs.length &&
        use.starts[0] === use.start &&
        use.starts.every((v, i, a) => Number.isSafeInteger(v) && (!i || v >= a[i - 1]))),
    'Check the sale time for each mask.',
  )
  check(
    use.allowLate === undefined || (use.allowLate === true && use.start !== null),
    'Late release requires a scheduled sale.',
  )
  for (const [i, job] of jobs.entries()) {
    check(
      job.profile === rule.group &&
        job.group === rule.group &&
        job.step === 'scheduled' &&
        !job.geometry &&
        !job.mesh &&
        job.autoArchive &&
        !job.sale,
      'Auto-sale requires a new template mask and automatic matching.',
    )
    const start = use.starts === undefined ? use.start : use.starts[i]
    checkTime(start, job.due, rule.until)
    job.sale = {
      start,
      allowLate: use.allowLate,
      state: 'waiting',
      price: rule.price,
      regional: rule.regional,
      authorization: { payer: rule.payer, fee: rule.maxFee },
      username: rule.username,
      profileVersion: rule.profileVersion,
      rule: rule.id,
      until: rule.until,
    }
  }
  return { ...rule, remaining: rule.remaining - jobs.length }
}
export function authorizedFee(s: SalePlan, fee: number) {
  return (
    !!s.authorization &&
    safeAmount(fee, 0) &&
    (s.rule ? fee <= s.authorization.fee : fee === s.authorization.fee)
  )
}
// Single-item authorizations always require the exact amount.
// Never deserialize a state, account name, token or retry policy from a client.
export async function planSale(
  input: any,
  due: number,
  profileVersion: number,
  authorized: boolean,
): Promise<SalePlan> {
  const { start, price, regional, authorization } = input
  const until = Date.now() + releaseWindow
  checkTime(start, due, until)
  check(safeAmount(price, 1) && typeof regional === 'boolean', 'Enter a whole sale price in Robux.')
  if (!authorization) return { start, price, regional, state: 'review' }
  check(authorized, 'The owner must authorize this publishing fee.', 403)
  const payer = numeric(authorization.payer),
    fee = authorization.fee
  check(safeAmount(fee, 0), 'Specify the exact publishing fee in Robux.')
  const username = await payingUser(payer)
  return {
    start,
    price,
    regional,
    authorization: { payer, fee },
    username,
    until: start === null ? Math.min(until, due + 7 * day) : undefined,
    profileVersion,
    state: 'waiting',
  }
}
export function canSend(j: Job, version: number, now: number) {
  const plan = j.sale
  return !!(
    plan?.state === 'waiting' &&
    plan.authorization &&
    j.automatic &&
    j.marketId &&
    j.step === 'archived' &&
    j.verifiedVersion &&
    j.readyAt &&
    j.image &&
    Number.isFinite(j.archiveZ) &&
    plan.profileVersion === version &&
    saleCutoff(plan) > now
  )
}
// All calls here are read-only. An approved result is consumed under the durable
// object's single-use receipt lock, shared with the manual publication flow.
export async function checkRelease(j: Job, key: string): Promise<Order | undefined> {
  const s = j.sale!
  const id = numeric(j.marketId!)
  const item = await readListing(j.group, id, key)
  check(
    matchingName(item.name, j.name) && Date.parse(item.created) >= j.readyAt!,
    'Listing name or creation date changed.',
  )
  if (item.status === 'In moderation' || item.status === 'Updating') return
  check(item.canRelease, 'Roblox has not cleared this item for publication. Check Creator Hub.')
  const { payer } = s.authorization!
  const order = await quote(
    j.group,
    {
      id,
      payer,
      price: s.price,
      start: releaseStart(s, Date.now()),
      regional: s.regional,
      name: j.name,
      description: j.description,
    },
    key,
  )
  check(
    authorizedFee(s, order.fee),
    s.rule
      ? 'The publishing fee is above your limit. No charge was requested.'
      : 'The publishing fee differs from your authorization. No charge was requested.',
  )
  check(order.username === s.username, 'The paying account changed. Review it again.')
  await fresh(order, key, item)
  return order
}
