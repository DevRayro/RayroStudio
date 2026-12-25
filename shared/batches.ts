import { appointment, deviceZone, occurrences, shiftDay } from './time'
export { appointment } from './time'
export const batchLimit = 12
export type BatchRow = {
  id: string
  texture?: string
  image?: string
  name: string
  description: string
  due?: number
}
export type MaskBatch = {
  openStudio?: true
  autoSale?: import('./release').UseAutoSale
  id: string
  profile: string
  place: string
  universe: string
  draft: boolean
  autoArchive: boolean
  items: BatchRow[]
}
export type StepTime = 'together' | 'hour' | 'day' | 'twoDays' | 'week'
export type BatchPlan = {
  id: string
  batch: string
  profile: string
  place: string
  universe: string
  action: 'draft' | 'now' | 'later'
  items: {
    id: string
    current: 'scheduled' | 'draft'
    due: number
    next?: number
    expectedRevision?: number
  }[]
}
export const paceOptions: { value: StepTime; label: string }[] = [
  { value: 'together', label: 'All together' },
  { value: 'hour', label: 'One per hour' },
  { value: 'day', label: 'One per day' },
  { value: 'twoDays', label: 'One every two days' },
  { value: 'week', label: 'One per week' },
]
const increments = { together: 0, hour: 0, day: 1, twoDays: 2, week: 7 }

// Daily intervals keep their wall time even when the device travels.
// One hour is always 3600 seconds, including the repeated hour in autumn.
export function batchTime(
  value: string,
  step: StepTime,
  position: number,
  zone = deviceZone(),
  second = false,
) {
  if (!Number.isInteger(position) || position < 0 || position >= batchLimit) return NaN
  const first = appointment(value, zone, second)
  if (!Number.isFinite(first)) return NaN
  if (step === 'hour') return first + position * 3600000
  if (position === 0 || step === 'together') return first
  return appointment(shiftDay(value, increments[step] * position), zone, second)
}
export function repeatedTime(value: string, step: StepTime, count: number, zone: string) {
  if (step === 'hour' || step === 'together') return []
  for (let i = 1; i < Math.min(batchLimit, count); i++) {
    const times = occurrences(shiftDay(value, increments[step] * i), zone)
    if (times.length > 1) return times
  }
  return []
}
export function missingTime(value: string, step: StepTime, count: number, zone: string) {
  if (step === 'hour' || step === 'together') return ''
  for (let i = 1; i < Math.min(batchLimit, count); i++) {
    const day = shiftDay(value, increments[step] * i)
    if (day && !occurrences(day, zone).length) return day
  }
  return ''
}
export function nameFromTexture(file: string) {
  return file
    .replace(/\.(?:png|webp|jpg|jpeg)$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50)
    .trim()
}
