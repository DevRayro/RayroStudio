// A datetime-local field carries a wall time, never an offset. Only Unix
// timestamps go to the queue. A profile holds a display and entry preference.
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export function isZone(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 70 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z_+0-9-]+){1,2})$/.test(v))
    return false
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: v })
    return true
  } catch {
    return false
  }
}
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatFor(zone: string) {
  const cached = formatters.get(zone)
  if (cached) return cached
  const fmt = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  if (formatters.size >= 8) formatters.delete(formatters.keys().next().value!)
  formatters.set(zone, fmt)
  return fmt
}
export function localInput(at: number, zone: string) {
  const parts = Object.fromEntries(
    formatFor(zone)
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  )
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute
}
const plain = (n: number) => new Date(n).toISOString().slice(0, 16)
function wall(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN
  const t = Date.parse(value + 'Z')
  return Number.isFinite(t) && plain(t) === value ? t : NaN
}
export function shiftDay(value: string, n: number) {
  const t = wall(value)
  return Number.isFinite(t) && Number.isSafeInteger(n) && Math.abs(n) <= 4000 ? plain(t + n * 86400000) : ''
}
// Try offsets on both sides of any civil-time transition. Verify by converting
// back, so an absent time stays invalid and a repeated hour yields both instants.
export function occurrences(value: string, zone: string) {
  const t = wall(value)
  if (!Number.isFinite(t)) return []
  const candidates = new Set<number>()
  try {
    for (const h of [-36, 0, 36]) {
      const sample = t + h * 3600000
      const offset = wall(localInput(sample, zone)) - sample
      const at = t - offset
      if (localInput(at, zone) === value) candidates.add(at)
    }
  } catch {
    return []
  }
  return [...candidates].sort((a, b) => a - b)
}
export function appointment(value: string, zone = deviceZone(), second = false) {
  const times = occurrences(value, zone)
  return times[second ? times.length - 1 : 0] ?? NaN
}
export function offsetText(at: number, zone: string) {
  const minutes = Math.round((wall(localInput(at, zone)) - Math.floor(at / 60000) * 60000) / 60000)
  const amount = Math.abs(minutes)
  const min = amount % 60
  return (
    'UTC' +
    (amount
      ? (minutes < 0 ? '−' : '+') + Math.floor(amount / 60) + (min ? ':' + String(min).padStart(2, '0') : '')
      : '')
  )
}
const labels = new Map<string, Intl.DateTimeFormat>()
export function zoneStamp(at: number, zone: string, withOffset = false) {
  if (!Number.isFinite(at)) return 'Heure invalide'
  let label = labels.get(zone)
  if (!label) {
    label = new Intl.DateTimeFormat('fr-FR', {
      timeZone: zone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    if (labels.size >= 8) labels.delete(labels.keys().next().value!)
    labels.set(zone, label)
  }
  const text = label.format(at)
  return text + (withOffset ? ' · ' + offsetText(at, zone) : '')
}
