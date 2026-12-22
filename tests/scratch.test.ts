import { test, expect } from 'vitest'
import { keepFor, makeLock, readNote, sealNote } from '../app/scratch'
import { scratchKey } from '../worker/vault'

const build = async (group = '11') => makeLock(await scratchKey(btoa('a'.repeat(32)), group, 'atelier'))

test('encrypted mobile resumes preserve Unicode, typed data, empty files and binary PNG bytes', async () => {
  const lock = await build()
  const doc = { name: 'Sakura 🎋 東京', description: 'Un dessin\nsur le visage', zip: 0 }
  const bytes = new Uint8Array([0, 3, 5, 0, 8, 24, 99, 255])
  const p = { doc, parts: [new Blob([bytes]), new ArrayBuffer(0), bytes.buffer] }
  const first = await sealNote(lock, 'sample', p)
  const second = await sealNote(lock, 'sample', p)
  expect(first.iv).not.toEqual(second.iv)
  expect(new Uint8Array(first.bytes)).not.toEqual(new Uint8Array(second.bytes))
  expect(new TextDecoder().decode(first.bytes)).not.toContain('Sakura')
  expect(lock.key.extractable).toBe(false)
  const recovered = await readNote<typeof doc>(await build(), first)
  expect(recovered.doc).toEqual(doc)
  expect(recovered.parts.map((a) => new Uint8Array(a))).toEqual([bytes, new Uint8Array(), bytes])
})
test('metadata, group, session and expiration are bound to each local recovery', async () => {
  const lock = await build()
  const row = await sealNote(lock, 'one', { doc: { name: 'Un plan' } })
  expect((await readNote(lock, row)).parts).toEqual([])
  await expect(readNote(await build('12'), row)).rejects.toThrow()
  const alt = await makeLock(await scratchKey(btoa('x'.repeat(32)), '11', 'atelier'))
  await expect(readNote({ ...alt, scope: row.scope }, row)).rejects.toThrow()
  for (const patch of [
    { at: row.at - keepFor - 1 },
    { at: row.at + 1 },
    { id: 'two' },
    { rev: '0' },
    { bytes: row.bytes.slice(1) },
  ])
    await expect(readNote(lock, { ...row, ...patch })).rejects.toThrow()
})
