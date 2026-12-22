import { it, expect } from 'vitest'
import type { Job } from '../shared/model'
import { Fault } from '../worker/roblox'
import { delayForReadback, isSave, milestone, rescheduleTransient, uncertainWrite } from '../worker/recovery'

const now = Date.now()
const sample = () => ({ step: 'scheduled', next: now, due: now, started: now }) as Job
it('records schedule edits and verified archive versions without a timeline entry on every poll', () => {
  const j = sample()
  milestone(j, now)
  milestone(j, now + 1000)
  expect(j.history).toHaveLength(1)
  for (let i = 1; i <= 55; i++) {
    j.due = now + 100 * i
    milestone(j, now + i)
  }
  j.step = 'archived'
  j.verifiedVersion = '777'
  milestone(j, now + 2000)
  expect(j.history).toHaveLength(36)
  expect(j.history![0]).toMatchObject({ at: now, step: 'scheduled', due: now })
  expect(j.history!.at(-1)).toEqual({ at: now + 2000, step: 'archived', version: '777' })
})
it('can retry a query but never a creation with an ambiguous result', () => {
  for (const e of [
    new Fault('gateway', 502, 502),
    new Fault('offline', 502),
    new Fault('timeout', 502, 408),
  ]) {
    const write = { ...sample(), unsafeRetry: true }
    expect(rescheduleTransient(write, e, false, now)).toBe(false)
    expect(write.unsafeRetry).toBe(true)
    const read = sample()
    for (const ms of [8000, 16000, 32000, 64000]) {
      expect(rescheduleTransient(read, e, true, now)).toBe(true)
      expect(read.next).toBe(now + ms)
    }
    expect(rescheduleTransient(read, e, true, now)).toBe(false)
  }
  for (const status of [401, 403, 404]) {
    expect(rescheduleTransient(sample(), new Fault('access', 502, status), true, now)).toBe(false)
  }
  expect(rescheduleTransient(sample(), new Fault('bad input'), true, now)).toBe(false)
  expect(rescheduleTransient(sample(), new Fault('offline', 502), true, now + 899000)).toBe(false)
})
it('handles throttling for an explicitly rejected request with a bounded delay', () => {
  const write = sample()
  write.unsafeRetry = true
  write.saving = 'assemble'
  expect(rescheduleTransient(write, new Fault('rate limited', 429, 429), false, now)).toBe(true)
  expect(write).toMatchObject({ unsafeRetry: false, tries: 1, next: now + 30000 })
  expect(write.saving).toBeUndefined()
})
it('does not reapply a dispatched change if the task result is lost during restart', () => {
  for (const phase of ['assemble', 'withdrawing', 'archiving'] as const) {
    expect(isSave(phase)).toBe(true)
    const job = { ...sample(), step: phase, saving: phase }
    uncertainWrite(job, phase, now)
    expect(job).toMatchObject({ step: 'verifying', verifyAfter: phase, uncertain: true, next: now + 8000 })
    expect(job.saving).toBeUndefined()
    let span = job.next - now
    for (let i = 1; i <= 4; i++) span += delayForReadback({ ...job, readbacks: i })
    expect(span).toBeGreaterThan(180000)
  }
  expect(isSave('checking')).toBe(false)
  expect(isSave('verifying')).toBe(false)
})
