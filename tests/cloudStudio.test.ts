import { describe, expect, it } from 'vitest'
import { makePlan, planState, planWake, presentStudio, grace } from '../worker/studioPlans'
import { allocateSales, canSend } from '../worker/release'
import { saleCutoff, releaseStart, type AutoSale } from '../shared/release'
import { JAPAN, PLACE, UNIVERSE, type Job } from '../shared/model'
const now = Date.now(),
  due = now + 120000,
  until = now + 86400000
const pair = () =>
  ['a', 'b'].map(
    (id) =>
      ({
        profile: JAPAN,
        group: JAPAN,
        place: PLACE,
        universe: UNIVERSE,
        autoArchive: true,
        id,
        due,
        step: 'scheduled',
      }) as Job,
  )
const plan = makePlan(pair(), 'phone', 3, until, now)
describe('private Studio scheduling', () => {
  it('only wakes after the whole batch has verified files', () => {
    const jobs = pair()
    expect(planWake(plan, jobs, now)).toBe(due + grace)
    Object.assign(jobs[0], { step: 'ready', inspection: { bytes: 64 }, verifiedVersion: '8', image: '1' })
    expect(planState(plan, jobs, due)).toBe('waiting')
    Object.assign(jobs[1], { step: 'ready', verifiedVersion: '9', image: '2' })
    expect(planState(plan, jobs, due)).toBe('invalid')
    Object.assign(jobs[1], { inspection: { bytes: 72 } })
    expect(planState(plan, jobs, due)).toBe('ready')
    expect(planWake({ ...plan, retry: due + 200 }, jobs, due)).toBe(due + 200)
    expect(planState(plan, jobs, due + grace)).toBe('expired')
    for (const delta of [
      { step: 'cancelled' },
      { step: 'error' },
      { awaitingReview: true },
      { marketId: '127' },
      { editedAt: now },
      { due: due + 1 },
      { place: '123' },
    ]) {
      expect(planState(plan, [jobs[0], { ...jobs[1], ...delta } as Job], due)).toBe('changed')
    }
  })
  it('never sends the session owner, rejects split schedules and expired grants', () => {
    const jobs = pair()
    const out = presentStudio(jobs, [plan], undefined, 'other')
    expect(out.every((j) => j.studio === 'other')).toBe(true)
    expect(JSON.stringify(out)).not.toContain('phone')
    expect(jobs[0].studio).toBeUndefined()
    expect(() => makePlan(jobs, 'phone', 3, due, now)).toThrow()
    jobs[1].due++
    expect(() => makePlan(jobs, 'phone', 3, until, now)).toThrow()
  })
})
const rule: AutoSale = {
  id: 'approved',
  group: JAPAN,
  payer: '12',
  username: 'Example',
  price: 85,
  maxFee: 160,
  regional: true,
  profileVersion: 3,
  until,
  count: 3,
  remaining: 3,
}
describe('prepare together and sell separately', () => {
  const start = due + 3600000,
    second = start + 3600000
  it('reserves one slot per mask and keeps the selected release time and ceiling', () => {
    const jobs = pair()
    expect(allocateSales(rule, { id: rule.id, start, starts: [start, second] }, jobs).remaining).toBe(1)
    expect(jobs.map((j) => j.sale!.start)).toEqual([start, second])
    expect(jobs[1].sale!.authorization?.fee).toBe(160)
    expect(saleCutoff(jobs[1].sale!)).toBe(second - 60000)
    expect(releaseStart(jobs[0].sale!, second)).toBe(start)
  })
  it('never turns a missing or invalid schedule into an immediate sale', () => {
    for (const starts of [
      [start],
      [start, NaN],
      [second, second],
      [start, start - 1000],
      [start, until],
      [start, null],
    ]) {
      expect(() => allocateSales(rule, { id: rule.id, start, starts: starts as number[] }, pair())).toThrow()
    }
    expect(() => allocateSales(rule, { id: rule.id, start: null, allowLate: true }, pair())).toThrow()
  })
  it('only allows opted-in late sales after the chosen time and while the grant is live', () => {
    const jobs = pair()
    allocateSales(rule, { id: rule.id, start, starts: [start, second], allowLate: true }, jobs)
    const j = jobs[0]
    Object.assign(j, {
      automatic: true,
      marketId: '12',
      verifiedVersion: '16',
      readyAt: due,
      image: '15',
      archiveZ: 3,
      step: 'archived',
    })
    expect(releaseStart(j.sale!, start - 1)).toBe(start)
    expect(releaseStart(j.sale!, start)).toBeNull()
    expect(releaseStart(jobs[1].sale!, start)).toBe(second)
    expect(saleCutoff(j.sale!)).toBe(until)
    expect(canSend(j, 3, start + 1)).toBe(true)
    expect(canSend(j, 3, until)).toBe(false)
    expect(canSend(j, 4, start)).toBe(false)
  })
})
