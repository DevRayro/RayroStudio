import type { Job } from '../shared/model'
import type { Order } from '../shared/market'
import { releaseWindow, type SalePlan } from '../shared/release'
import { numeric, remote, check } from './roblox'
import { readListing, quote, fresh } from './market'
import { matchingName } from './queue'

const safeAmount = (n: unknown, min: number) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= 1e9
// Only the explicit owner-authorized single mask flow reaches this function.
// Never deserialize a state, account name, token or retry policy from a client.
export async function planSale(
  input: any,
  due: number,
  profileVersion: number,
  authorized: boolean,
): Promise<SalePlan> {
  const { start, price, regional, authorization } = input
  check(
    Number.isSafeInteger(start) &&
      start > Math.max(Date.now(), due) + 60000 &&
      start < Date.now() + releaseWindow,
    'Choose a sale time at least a minute after preparation and within 30 days.',
  )
  check(safeAmount(price, 1) && typeof regional === 'boolean', 'Enter a whole sale price in Robux.')
  if (!authorization) return { start, price, regional, state: 'review' }
  check(authorized, 'The owner must authorize this publishing fee.', 403)
  const payer = numeric(authorization.payer),
    fee = authorization.fee
  check(safeAmount(fee, 0), 'Specify the exact publishing fee in Robux.')
  const user = await remote('https://users.roblox.com/v1/users/' + payer, {}, 'Publisher account')
  check(
    String(user.id) === payer &&
      user.isBanned === false &&
      typeof user.name === 'string' &&
      user.name.length > 0,
    'Invalid paying account.',
  )
  return {
    start,
    price,
    regional,
    authorization: { payer, fee },
    username: user.name,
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
    plan.start > now + 60000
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
  const { payer, fee } = s.authorization!
  const order = await quote(
    j.group,
    {
      id,
      payer,
      price: s.price,
      start: s.start,
      regional: s.regional,
      name: j.name,
      description: j.description,
    },
    key,
  )
  check(order.fee === fee, 'The publishing fee differs from your authorization. No charge was requested.')
  check(order.username === s.username, 'The paying account changed. Review it again.')
  await fresh(order, key, item)
  return order
}
