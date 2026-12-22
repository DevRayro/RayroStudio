import type { Job, Step, JobMilestone, WriteStage } from '../shared/model'
import { Fault } from './roblox'

export function milestone(j: Job, at = Date.now(), edited = false) {
  const current: JobMilestone = { at, step: j.step }
  if (edited) current.edited = true
  if (j.step === 'scheduled') current.due = j.due
  if (j.step === 'verifying' && j.uncertain) current.uncertain = true
  if (j.tries && j.step !== 'error') {
    current.try = j.tries
    current.next = j.next
  }
  if (['ready', 'archived', 'cancelled'].includes(j.step) && j.verifiedVersion)
    current.version = j.verifiedVersion
  const last = j.history?.at(-1)
  if (
    !edited &&
    last?.step === current.step &&
    last.due === current.due &&
    last.uncertain === current.uncertain &&
    last.try === current.try &&
    last.version === current.version
  )
    return
  const history = j.history || []
  if (history.length >= 36) history.splice(1, history.length - 35)
  history.push(current)
  j.history = history
}
export function uncertainWrite(j: Job, stage: WriteStage, now = Date.now()) {
  j.saving = undefined
  j.task = undefined
  j.stage = undefined
  j.verifyAfter = stage
  j.uncertain = true
  j.readbacks = 0
  j.step = 'verifying'
  j.tries = 0
  j.next = now + 8000
}
export function delayForReadback(j: Job) {
  if (j.step !== 'verifying' || !j.readbacks) return 1000
  return j.uncertain ? ([10000, 24000, 50000, 105000][j.readbacks - 1] ?? 105000) : 8000
}
export function temporary(e: unknown) {
  return (
    e instanceof Fault &&
    (e.status === 429 ||
      (e.status >= 500 &&
        (e.upstreamStatus === undefined ||
          e.upstreamStatus >= 500 ||
          e.upstreamStatus === 408 ||
          e.upstreamStatus === 429)))
  )
}
export function rescheduleTransient(j: Job, error: unknown, safeRead: boolean, now = Date.now()) {
  if (!temporary(error)) return false
  const limited = error instanceof Fault && error.status === 429
  // A rejected rate-limited request is safe to repeat. A dropped response to
  // creating a texture or mesh is not, even if Roblox returns a gateway error.
  if (!limited && !safeRead) return false
  if (limited) {
    j.saving = undefined
    j.unsafeRetry = false
  }
  if ((j.tries || 0) >= 4) return false
  const delay = (limited ? 30000 : 8000) * 2 ** (j.tries || 0)
  if (j.started && now + delay >= j.started + 15 * 60_000) return false
  j.tries = (j.tries || 0) + 1
  j.next = now + delay
  return true
}
export const isSave = (stage: Step): stage is WriteStage =>
  stage === 'assemble' || stage === 'withdrawing' || stage === 'archiving'
