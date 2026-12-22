import { describe, it, expect } from 'vitest'
import type { Job } from '../shared/model'
import { selectJobs, queueCalendar, queueGroup, inBatch, canPlan, initialQueue } from '../app/queue'
import { manageAvatar, avatarHub, avatarInsights } from '../app/creator'
import { runnable } from '../worker/queue'
const now = Date.parse('2026-03-26T14:00:00Z')
const list = ['draft', 'scheduled', 'error', 'checking', 'cancelled', 'ready', 'archived', 'scheduled'].map(
  (step, i) => ({
    step,
    name: i === 0 ? 'Été lumière' : 'Masque ' + i,
    id: 'job-' + i,
    created: now + i,
    due: now + (9 - i) * 60000,
    next: now + i,
    texture: 'file-' + i,
    description: 'Nuit',
    image: '82700' + i,
    marketId: i === 6 ? '7012345' : '',
    batch: { id: 'abcd', index: i + 1, count: 8 },
  }),
) as Job[]
describe('workshop queue', () => {
  it('finds accents, IDs and combined criteria, excludes hidden history and sorts pending activity', () => {
    const base = initialQueue()
    const full = selectJobs(list, base)
    expect(full.results).toHaveLength(6)
    expect(full.next?.id).toBe('job-7')
    expect(full.counts).toMatchObject({ scheduled: 2, busy: 1, cancelled: 0 })
    expect(selectJobs(list, { ...base, query: 'lumiere ETE' }).results).toEqual([list[0]])
    expect(selectJobs(list, { ...base, query: '7012345' }).results).toEqual([])
    expect(selectJobs(list, { ...base, query: '7012345', past: true }).results).toEqual([list[6]])
    expect(selectJobs(list, { ...base, query: '827003 nuit' }).results).toEqual([list[3]])
    expect(selectJobs(list, { ...base, order: 'date' }).results.slice(0, 2)).toEqual([list[7], list[1]])
    expect(selectJobs(list, { ...base, order: 'priority' }).results.slice(0, 2)).toEqual([list[2], list[5]])
    expect(queueGroup('archiving')).toBe('busy')
  })
  it('keeps only unsent drafts and schedules when planning and respects batch order', () => {
    expect(inBatch([...list].reverse(), 'abcd').filter(canPlan)).toEqual([list[0], list[1], list[7]])
    expect(selectJobs(list, { ...initialQueue(), batch: 'other' }).total).toBe(0)
    const jobs = [list[7], list[1]].map((j) => ({ ...j, next: now, created: now }))
    expect(runnable(jobs)?.id).toEqual('job-1')
    expect(runnable(jobs, 'job-7')?.id).toEqual('job-7')
  })
  it('exports only future events with UTC timestamps, folded UTF-8 lines and escaped untrusted text', () => {
    const jobs = list.map((j) => ({
      ...j,
      name: 'Été ⚡️'.repeat(12) + '\r\nBEGIN:VALARM,;\\',
      description: 'never attach this',
    }))
    const text = queueCalendar(jobs, 'japannn', now)
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(text).toContain('DTSTART:20260326T140200Z\r\n')
    expect(text).not.toContain('never attach this')
    expect(text).not.toContain('\r\nBEGIN:VALARM')
    expect(text).not.toContain('file-')
    expect(text.replaceAll('\r\n ', '')).toContain('BEGIN:VALARM\\,\\;\\\\')
    for (const line of text.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(() => queueCalendar(jobs, 'japannn', now + 86400000)).toThrow()
  })
  it('links only to approved Roblox destinations', () => {
    expect(manageAvatar('77')).toBe('https://create.roblox.com/dashboard/creations/catalog/77/configure')
    expect(avatarInsights('2', 90)).toMatch(/catalog\/2\/analytics\?rangeType=Last90Days$/)
    expect(avatarInsights('7', 400)).toMatch(/Last7Days$/)
    for (const v of ['same', '123#fragment', '77/../34', '', 'https://example.org'])
      expect(manageAvatar(v)).toBe(avatarHub)
  })
})
