import { test, expect } from 'vitest'
import { releaseCheckAt } from '../worker/desktop'
import { JAPAN, UNIVERSE, PLACE, type Job } from '../shared/model'
const minute = 60000,
  due = Date.UTC(2026, 11, 30, 18)
const mask = (extra: Partial<Job> = {}): Job => ({
  id: crypto.randomUUID(),
  profile: JAPAN,
  group: JAPAN,
  place: PLACE,
  universe: UNIVERSE,
  step: 'scheduled',
  name: 'Nuit',
  description: '',
  created: due - 24 * 60 * minute,
  due,
  next: due,
  image: '4',
  ...extra,
})
test('Studio preflight is tied to actual scheduled jobs and follows cancellations and date changes', () => {
  const j = mask(),
    later = mask({ due: due + 24 * 60 * minute })
  expect(releaseCheckAt([later, j])).toBe(due - 12 * minute)
  expect(releaseCheckAt([later, { ...j, step: 'draft' }])).toBe(later.due - 12 * minute)
  expect(releaseCheckAt([later, { ...j, step: 'cancelled' }])).toBe(later.due - 12 * minute)
  expect(releaseCheckAt([{ ...j, due: later.due + minute }])).toBe(later.due - 11 * minute)
  expect(releaseCheckAt([])).toBeUndefined()
})
test('A batch shares checks and does not spin alarms after the last check or when the date was missed', () => {
  const shots = [mask(), mask({ due: due + 5000 }), mask({ due: due + minute })]
  expect(releaseCheckAt(shots, due - 12 * minute)).toBe(due - minute)
  expect(releaseCheckAt(shots, due - minute)).toBeUndefined()
  expect(releaseCheckAt(shots, due + minute)).toBeUndefined()
  expect(releaseCheckAt(shots, due - 12 * minute - 300)).toBe(due - minute)
  expect(releaseCheckAt(shots, due - 13000)).toBeUndefined()
})
test('No builds from foreign places, uploaded jobs, malformed clocks or unconfirmed drafts', () => {
  for (const extra of [
    { profile: '6' },
    { group: '6' },
    { place: '6' },
    { universe: '6' },
    { due: NaN },
    { due: Infinity },
  ])
    expect(releaseCheckAt([mask(extra)])).toBeUndefined()
  for (const step of [
    'checking',
    'ready',
    'archived',
    'draft',
    'error',
    'cancelled',
    'archiving',
    'withdrawing',
  ] as const)
    expect(releaseCheckAt([mask({ step })])).toBeUndefined()
})
