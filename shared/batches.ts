export const batchLimit = 12
export type BatchRow = { id: string; texture: string; name: string; description: string; due?: number }
export type MaskBatch = {
  id: string
  profile: string
  place: string
  universe: string
  draft: boolean
  autoArchive: boolean
  items: BatchRow[]
}
export type StepTime = 'together' | 'hour' | 'day' | 'twoDays' | 'week'
const increments = { together: 0, hour: 0, day: 1, twoDays: 2, week: 7 }

// A day is the same local wall time tomorrow, even over daylight-saving changes.
// Reject missing spring-forward times rather than silently moving a scheduled release.
export function appointment(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/)
  if (!match) return NaN
  const [y, m, d, h, t] = match.slice(1).map(Number)
  const date = new Date(y, m - 1, d, h, t, 0, 0)
  return date.getFullYear() === y &&
    date.getMonth() === m - 1 &&
    date.getDate() === d &&
    date.getHours() === h &&
    date.getMinutes() === t
    ? date.getTime()
    : NaN
}
export function batchTime(value: string, step: StepTime, position: number) {
  const first = appointment(value)
  if (!Number.isFinite(first) || !Number.isInteger(position) || position < 0 || position >= batchLimit)
    return NaN
  if (step === 'hour') return first + position * 3600000
  const date = new Date(first)
  date.setDate(date.getDate() + increments[step] * position)
  return date.getHours() === new Date(first).getHours() ? date.getTime() : NaN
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
