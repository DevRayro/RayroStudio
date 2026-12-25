import type { Job } from './model'
import type { Receipt } from './market'

export type SaleIntent = {
  start: number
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
}
export const releaseWindow = 30 * 86400000
export function saleDeadline(j: Job) {
  if (j.sale?.state !== 'waiting' || j.step === 'cancelled') return
  const stop = j.sale.start - 60000
  return j.step === 'archived' ? Math.min(stop, j.sale.next || 1) : stop
}
export function saleLabel(j: Job) {
  const s = j.sale
  if (!s) return ''
  if (s.state === 'waiting') {
    if (j.step === 'ready') return 'Waiting for Studio submission'
    if (j.step === 'archived') return 'Waiting for Roblox approval'
    return 'Waiting for the verified accessory'
  }
  return {
    review: 'Review required',
    stopped: 'Automatic sale stopped',
    accepted: 'Scheduled by Roblox',
    pending: 'Roblox is processing the request',
    sending: 'Request sent. Check Creator Hub',
    unknown: 'Unconfirmed. Check Creator Hub',
    refused: 'Declined by Roblox',
  }[s.state]
}
