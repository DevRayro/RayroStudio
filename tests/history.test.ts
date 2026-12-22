import { test, expect } from 'vitest'
import { clip } from '../app/film'
import { discarded, changedStructure, summarizeVersion } from '../shared/projectHistory'

test('revision budget reserves recent snapshots and prioritizes the last known copy of a removed outfit', () => {
  const rows = Array.from({ length: 42 }, (_, i) => ({
    version: 42 - i,
    modified: 7980000 - 5000 * i,
    bytes: 64000,
    prioritized: i === 39 ? 1 : 0,
  }))
  const skip = discarded(rows)
  expect(skip).toHaveLength(30)
  expect(skip).not.toContain(3)
  expect(skip).not.toContain(40)
  const big = discarded(rows.map((x) => ({ ...x, bytes: 1200000 })))
  expect(big).toHaveLength(40)
  expect(big).not.toContain(41)
  expect(big).not.toContain(42)
  expect(discarded(rows.slice(0, 2).map((x) => ({ ...x, bytes: 2000000 })))).toEqual([41])
})
test('metadata describes removed shots, without carrying captions, audio names or project IDs', () => {
  const left = clip(),
    right = clip(),
    id = crypto.randomUUID()
  left.text = 'NE PAS AFFICHER'
  const data = {
    format: '9:16' as const,
    clips: [left, right],
    audio: { name: 'NE PAS AFFICHER', file: id, volume: 1, offset: 0 },
  }
  expect(changedStructure(data, { ...data, clips: [right] })).toBe(true)
  expect(changedStructure(data, { ...data, audio: undefined })).toBe(true)
  expect(changedStructure(data, { ...data, clips: [right, left] })).toBe(false)
  const info = summarizeVersion(
    { name: 'Portrait', id, version: 4, modified: 73449543, data },
    new Set([left.id]),
  )
  expect(info).toMatchObject({ name: 'Portrait', version: 4, count: 2, duration: 6, missing: 1, audio: true })
  expect(JSON.stringify(info)).not.toContain(id)
  expect(JSON.stringify(info)).not.toContain('NE PAS AFFICHER')
})
