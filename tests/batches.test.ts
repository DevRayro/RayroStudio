import { expect, it } from 'vitest'
import { appointment, batchTime, nameFromTexture } from '../shared/batches'

it('rejects invalid local times and keeps the selected local hour across calendar changes', () => {
  for (const invalid of [
    '',
    '2026-02-29T11:00',
    '2027-01-01T24:00',
    '2027-06-31T12:05',
    '2027-11-23 08:04',
    '2027-11-23T09:34Z',
  ])
    expect(appointment(invalid)).toBeNaN()
  const date = '2027-03-27T14:00'
  expect(batchTime(date, 'day', 1)).toBe(appointment('2027-03-28T14:00'))
  expect(batchTime(date, 'hour', 2)).toBe(appointment(date) + 7200000)
  expect(batchTime(date, 'twoDays', 2)).toBe(appointment('2027-03-31T14:00'))
  expect(batchTime(date, 'week', 1)).toBe(appointment('2027-04-03T14:00'))
  expect(batchTime(date, 'together', 8)).toBe(appointment(date))
  expect(batchTime(date, 'day', -1)).toBeNaN()
  expect(batchTime(date, 'day', 12)).toBeNaN()
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Paris') {
    expect(batchTime('2027-03-27T02:30', 'day', 1)).toBeNaN()
    expect(batchTime(date, 'day', 1) - appointment(date)).toBe(23 * 3600000)
  }
})
it('uses a readable name from a file and removes only the last image suffix', () => {
  expect(nameFromTexture('mer____calme v.2.PNG')).toBe('mer calme v.2')
  expect(nameFromTexture('  Lune_ bleue.webp')).toBe('Lune bleue')
  expect(nameFromTexture('é'.repeat(65) + '.Jpg')).toHaveLength(50)
})
