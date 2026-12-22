import { test, expect } from 'vitest'
import {
  packMask,
  restoreMask,
  sameForm,
  type FormState,
  type MaskDraft,
  type Submission,
} from '../app/maskForm'
import { makeLock, readNote, sealNote } from '../app/scratch'

const empty: FormState = {
  name: '',
  description: '',
  texture: '',
  image: '',
  filename: '',
  autoName: '',
  meshname: '',
  mesh: '',
  details: false,
  archive: true,
  schedule: true,
  date: '2027-10-31T02:25',
  zone: 'Europe/Paris',
  second: true,
}
const base: FormState = {
  ...empty,
  name: 'Sakura 🍂',
  description: 'Masque du dimanche',
  texture: '741852963',
}
test('blank forms and unchanged cloud edits do not create an extra recovery', () => {
  expect(packMask(empty)).toBeUndefined()
  expect(sameForm(base, { ...base })).toBe(true)
  expect(sameForm(base, { ...base, second: false })).toBe(false)
  expect(sameForm(base, { ...base, zone: 'UTC' })).toBe(false)
  expect(sameForm(base, { ...base, archive: false })).toBe(false)
  expect(sameForm({ ...base, schedule: false }, { ...base, schedule: false, date: '2026-04-04T20:44' })).toBe(
    true,
  )
  expect(packMask(base)!.parts?.length).toEqual(3)
})
test('mask resume preserves the source and adjusted images, shape, clock and exact edit receipt', async () => {
  const blob = new Blob(['mask 🇯🇵'])
  const shape = new Uint8Array([0, 5, 3, 200, 30])
  const prior = { data: new Blob(['original']), filename: 'Original.png', texture: '', imageId: '' }
  const state = { ...base, texture: '', filename: 'Ajustée.png', blob, model: shape.buffer, prior }
  const job = { id: crypto.randomUUID(), revision: 4 }
  const request: Submission = {
    action: 'edit',
    id: job.id,
    expectedRevision: job.revision,
    change: crypto.randomUUID(),
    place: '1',
    universe: '2',
    name: state.name,
    description: state.description,
    draft: false,
    autoArchive: true,
    due: Date.UTC(2027, 9, 31, 1, 25),
    texture: crypto.randomUUID(),
    geometry: crypto.randomUUID(),
    image: '',
    mesh: '',
  }
  const lock = await makeLock({ scope: btoa('p'.repeat(16)), key: btoa('g'.repeat(32)) })
  const note = await readNote<MaskDraft>(lock, await sealNote(lock, 'tab', packMask(state, request, job)!))
  expect(JSON.stringify(note.doc.pending)).toBe(JSON.stringify(request))
  expect(note.doc.edit).toEqual(job)
  const data = restoreMask(note)
  expect(data).toMatchObject({ name: base.name, schedule: true, second: true, date: base.date })
  expect(data).not.toHaveProperty('pending')
  expect(data).not.toHaveProperty('edit')
  expect(await data.blob!.text()).toBe('mask 🇯🇵')
  expect(await data.prior!.data!.text()).toBe('original')
  expect(new Uint8Array(data.model!)).toEqual(shape)
  expect(() => restoreMask({ ...note, parts: [] })).toThrow()
})
