import type { Job } from './model'
import type { Receipt } from './market'

export type SaleIntent = {
  // null means as soon as the verified item clears moderation. An omitted
  // date must never turn a failed scheduled request into an immediate sale.
  start: number | null
  price: number
  regional: boolean
  authorization?: { payer: string; fee: number }
}
export type SalePlan = SaleIntent & {
  state: 'review' | 'waiting' | 'stopped' | Receipt['state']
  username?: string
  profileVersion?: number
  next?: number
  note?: string
  rule?: string
  until?: number
  allowLate?: true
  chargedFee?: number
  confirmedAt?: number
  checkAt?: number
  checkUntil?: number
}
export type AutoSale = {
  id: string
  profileVersion: number
  group: string
  payer: string
  username: string
  price: number
  maxFee: number
  regional: boolean
  count: number
  remaining: number
  until: number
}
export type UseAutoSale = { id: string; start: number | null; starts?: number[]; allowLate?: true }
export const releaseWindow = 30 * 86400000
export function allowDelay(s: SalePlan) {
  return !!(s.rule && s.allowLate === true && s.until && s.start !== null && s.start < s.until)
}
// No early publication. A missed sale can switch to immediate only if the
// owner authorized this exact fallback and the scheduled time has passed.
export function releaseStart(s: SalePlan, now: number) {
  return allowDelay(s) && s.start! <= now ? null : s.start
}
export function saleCutoff(s: SalePlan) {
  if (allowDelay(s)) return s.until!
  return Math.min(s.until ?? Infinity, s.start === null ? s.until || 0 : s.start - 60000)
}
export function saleDeadline(j: Job) {
  if (!j.sale || j.step === 'cancelled') return
  if (j.sale.state === 'pending' || j.sale.state === 'accepted') return j.sale.checkAt
  if (j.sale.state !== 'waiting') return
  const stop = saleCutoff(j.sale)
  return j.step === 'archived' ? Math.min(stop, j.sale.next || 1) : stop
}
export function saleLabel(j: Job) {
  const s = j.sale
  if (!s) return ''
  if (s.confirmedAt) return 'On sale · verified on Roblox'
  if (s.state === 'waiting') {
    if (j.step === 'ready')
      return j.awaitingReview ? 'Possible match in moderation' : 'Waiting for Studio submission'
    if (j.step === 'archived') return 'Waiting for Roblox approval'
    return 'Waiting for the verified accessory'
  }
  return {
    review: 'Review required',
    stopped: 'Automatic sale stopped',
    accepted: s.start === null ? 'Publication accepted by Roblox' : 'Scheduled by Roblox',
    pending: 'Roblox is processing the request',
    sending: 'Request sent. Check Creator Hub',
    unknown: 'Unconfirmed. Check Creator Hub',
    refused: 'Declined by Roblox',
  }[s.state]
}
