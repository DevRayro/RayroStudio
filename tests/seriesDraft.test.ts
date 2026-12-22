import { test, expect } from 'vitest'
import type { Job } from '../shared/model'
import { seriesNote, batchReceipt, type Plan, type SeriesDraft } from '../app/seriesDraft'
import { makeLock, sealNote, readNote } from '../app/scratch'

const plan: Plan = {
  id: 'private',
  current: 3,
  review: true,
  step: 'day',
  mode: 'later',
  autoArchive: true,
  zone: 'Europe/Paris',
  second: true,
  date: '2027-10-31T02:25',
  automatic: ['4'],
}
const entries = Array.from({ length: 12 }, (_, i) => ({
  id: String(i),
  name: 'Hiver ' + i,
  description: '12 masques',
  identity: 'origin' + i,
  blob: new Blob(['image privée ' + i]),
  reuse: i === 4 ? '8872' : '',
  texture: i === 3 ? '345' : undefined,
}))
const credentials = { scope: btoa('s'.repeat(16)), key: btoa('k'.repeat(32)) }
test('editing a series of twelve only rewrites its manifest, order and clock survive a reload', async () => {
  const lock = await makeLock(credentials)
  expect(seriesNote(plan, [])).toBeUndefined()
  const document = seriesNote(plan, entries)!
  const first = await sealNote(lock, 'user', document)
  const renamed = await sealNote(lock, 'user', seriesNote(plan, entries.toReversed())!)
  expect(renamed.photos!.map((p) => p.id)).toEqual(first.photos!.map((p) => p.id).reverse())
  expect(renamed.photos![11]).toBe(first.photos![0])
  expect(new TextDecoder().decode(renamed.bytes)).not.toContain('Hiver')
  expect(new TextDecoder().decode(first.photos![0].bytes)).not.toContain('image privée')
  const nextLock = await makeLock(credentials)
  const read = await readNote<SeriesDraft>(nextLock, renamed)
  expect(read.doc.rows[0].name).toBe('Hiver 11')
  expect(read.doc.rows[7].reuse).toBe('8872')
  expect(read.doc.rows[8].texture).toBe('345')
  expect(read.doc).toMatchObject(plan)
  expect(await (await read.photos![0]()).text()).toBe('image privée 11')
  await expect(readNote(nextLock, { ...renamed, photos: first.photos })).rejects.toThrow()
  await expect(readNote(nextLock, { ...renamed, photos: renamed.photos!.slice(0, 8) })).rejects.toThrow()
})
test('receipt checks all row ids in saved order and scopes the series to its initial group', () => {
  const pending = {
    id: 'a',
    profile: '8',
    place: '1',
    universe: '2',
    draft: true,
    autoArchive: true,
    items: entries,
  }
  const jobs = entries.map(
    (r, i) => ({ id: r.id, batch: { id: 'a', count: 12, index: i + 1 }, profile: '8' }) as Job,
  )
  expect(batchReceipt(pending, jobs.toReversed())).toEqual(jobs)
  expect(
    batchReceipt(
      pending,
      jobs.map((j) => ({ ...j, profile: '9' })),
    ),
  ).toBeUndefined()
  expect(() => batchReceipt(pending, jobs.slice(1))).toThrow()
  expect(() => batchReceipt(pending, [...jobs.slice(1), jobs[1]])).toThrow()
})
