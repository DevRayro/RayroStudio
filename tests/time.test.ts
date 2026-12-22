import { test, expect } from 'vitest'
import { appointment, localInput, isZone, occurrences, offsetText, shiftDay } from '../shared/time'
import { batchTime, missingTime, repeatedTime } from '../shared/batches'
const paris = 'Europe/Paris',
  tokyo = 'Asia/Tokyo'
test('a clock in Tokyo can display a Paris schedule without changing its timestamp', () => {
  const at = appointment('2027-01-29T22:15', paris)
  expect(at).toBe(Date.UTC(2027, 0, 29, 21, 15))
  expect(localInput(at, tokyo)).toBe('2027-01-30T06:15')
  expect(appointment(localInput(at, tokyo), tokyo)).toBe(at)
  expect(localInput(at, 'America/New_York')).toBe('2027-01-29T16:15')
  expect(offsetText(at, 'Asia/Kathmandu')).toBe('UTC+5:45')
  expect(offsetText(at, 'America/St_Johns')).toBe('UTC−3:30')
  expect(offsetText(at, 'UTC')).toBe('UTC')
})
test('spring daylight saving gaps are rejected even from another zone', () => {
  const before = '2027-03-27T02:25'
  expect(occurrences('2027-03-28T02:25', paris)).toEqual([])
  expect(batchTime(before, 'day', 1, paris)).toBeNaN()
  expect(batchTime(before, 'day', 1, tokyo)).toBe(Date.UTC(2027, 2, 27, 17, 25))
  expect(batchTime('2027-03-28T01:25', 'hour', 1, paris)).toBe(appointment('2027-03-28T03:25', paris))
  expect(batchTime(before, 'hour', 12, paris)).toBeNaN()
  expect(missingTime(before, 'day', 3, paris)).toBe('2027-03-28T02:25')
  expect(missingTime(before, 'twoDays', 3, paris)).toBe('')
  expect(missingTime(before, 'day', 1, paris)).toBe('')
  expect(missingTime(before, 'hour', 2, paris)).toBe('')
  expect(batchTime('2027-03-27T14:00', 'day', 1, paris)).toBe(Date.UTC(2027, 2, 28, 12))
  expect(shiftDay('2028-02-28T09:00', 1)).toBe('2028-02-29T09:00')
  expect(shiftDay('2027-12-31T23:59', 1)).toBe('2028-01-01T23:59')
})
test('ambiguous times offer both exact timestamps, including inside daily series', () => {
  const autumn = '2027-10-31T02:35'
  const options = occurrences(autumn, paris)
  expect(options).toEqual([Date.UTC(2027, 9, 31, 0, 35), Date.UTC(2027, 9, 31, 1, 35)])
  expect(appointment(autumn, paris, true)).toBe(options[1])
  expect(batchTime(autumn, 'hour', 1, paris)).toBe(options[1])
  expect(repeatedTime('2027-10-30T02:35', 'day', 3, paris)).toEqual(options)
  expect(batchTime('2027-10-30T02:35', 'day', 1, paris, true)).toBe(options[1])
  expect(repeatedTime('2027-10-30T02:35', 'week', 3, paris)).toEqual([])
  expect(occurrences('2027-04-04T01:45', 'Australia/Lord_Howe')).toEqual([
    Date.UTC(2027, 3, 3, 14, 45),
    Date.UTC(2027, 3, 3, 15, 15),
  ])
})
test('unknown zones and invalid date fields are not submitted as local time', () => {
  for (const bad of [
    '',
    'Paris',
    'Europe/Unknown',
    '+02:00',
    'Europe/Paris\n',
    '<script>',
    1,
    null,
    {},
    'a'.repeat(86),
  ])
    expect(isZone(bad)).toBe(false)
  for (const known of [
    'UTC',
    'Europe/Paris',
    'Pacific/Auckland',
    'America/Argentina/Buenos_Aires',
    'Etc/GMT+9',
  ])
    expect(isZone(known)).toBe(true)
  expect(appointment('2027-01-01T15:00', 'invalid')).toBeNaN()
  expect(appointment('2027-02-29T12:15', 'UTC')).toBeNaN()
  expect(appointment('2027-01-01T24:00', paris)).toBeNaN()
})
