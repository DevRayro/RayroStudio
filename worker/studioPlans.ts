import { JAPAN, MAX_STUDIO_MASKS, PLACE, UNIVERSE, type Job } from '../shared/model'
import { check } from './roblox'
import type { Desk } from './desktop'

// These records are private to the durable object. Never serialize the owner
// hash, sign-in state or launch authorizations into job history or push data.
export type StudioPlan = {
  ids: string[]
  session: string
  profile: string
  version: number
  due: number
  until: number
  retry?: number
}
export const planKey = (plan: StudioPlan) => 'studio-plan:' + plan.ids[0]
export const grace = 15 * 60_000
export function makePlan(
  jobs: Job[],
  session: string,
  version: number,
  expires: number,
  now: number,
): StudioPlan {
  const first = jobs[0]
  check(
    first &&
      jobs.length <= MAX_STUDIO_MASKS &&
      jobs.every(
        (j) =>
          j.step === 'scheduled' &&
          j.due === first.due &&
          j.profile === JAPAN &&
          j.group === JAPAN &&
          j.place === PLACE &&
          j.universe === UNIVERSE,
      ) &&
      new Set(jobs.map((j) => j.id)).size === jobs.length,
    'Start Studio with up to six masks prepared at the same time.',
  )
  check(expires > Math.max(first.due, now), 'Sign in again or schedule preparation without Studio.', 409)
  return {
    ids: jobs.map((j) => j.id),
    session,
    profile: first.profile,
    version,
    due: first.due,
    until: Math.min(expires, first.due + grace),
  }
}

// Never spend minutes on a partial batch, an edited schedule, a stale
// preparation, an already submitted mask or a file that failed readback.
export function planState(plan: StudioPlan, jobs: Job[], now: number) {
  if (now >= plan.until) return 'expired'
  let waiting = false
  for (const id of plan.ids) {
    const j = jobs.find((row) => row.id === id)
    if (
      !j ||
      j.profile !== plan.profile ||
      j.group !== JAPAN ||
      j.place !== PLACE ||
      j.universe !== UNIVERSE ||
      j.due !== plan.due ||
      j.editedAt ||
      j.marketId ||
      j.awaitingReview ||
      ['draft', 'error', 'withdrawing', 'archiving', 'archived', 'cancelled'].includes(j.step)
    )
      return 'changed'
    if (j.step !== 'ready') waiting = true
    else if (!j.image || !j.inspection?.bytes || !j.verifiedVersion) return 'invalid'
  }
  return waiting || now < plan.due ? 'waiting' : 'ready'
}
export function planWake(plan: StudioPlan, jobs: Job[], now: number) {
  const state = planState(plan, jobs, now)
  if (state === 'waiting') return plan.until // every progress update already runs the alarm
  if (state !== 'ready') return now
  return Math.min(plan.until, plan.retry || now)
}
export function presentStudio(jobs: Job[], plans: StudioPlan[], desk: Desk | undefined, session: string) {
  const hints = new Map<string, Job['studio']>()
  for (const plan of plans) {
    for (const id of plan.ids) hints.set(id, plan.session === session ? 'queued' : 'other')
  }
  if (desk && desk.until > Date.now() && desk.phase !== 'closing') {
    for (const id of desk.items || [desk.item]) hints.set(id, desk.session === session ? desk.phase : 'other')
  }
  return jobs.map((j) => (hints.has(j.id) ? { ...j, studio: hints.get(j.id) } : j))
}
