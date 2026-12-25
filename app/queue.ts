import type { Job, Step } from '../shared/model'

export const queueLabels = {
  draft: 'Drafts',
  scheduled: 'Scheduled',
  busy: 'In progress',
  ready: 'Needs submission',
  error: 'Needs review',
  archived: 'Archived',
  cancelled: 'Cancelled',
}
export type QueueGroup = keyof typeof queueLabels
export type QueueFilter = {
  query: string
  state: QueueGroup | 'all'
  order: 'recent' | 'date' | 'priority'
  batch: string
  past: boolean
}
export const initialQueue = (): QueueFilter => ({
  query: '',
  state: 'all',
  order: 'recent',
  batch: '',
  past: false,
})

export function queueGroup(step: Step): QueueGroup {
  return Object.hasOwn(queueLabels, step) ? (step as QueueGroup) : 'busy'
}
export function archived(j: Job) {
  return (
    (j.step === 'archived' &&
      !(j.sale?.state === 'accepted' && !j.sale.confirmedAt && (j.sale.checkAt || j.sale.note)) &&
      !['waiting', 'review', 'unknown', 'sending', 'refused', 'stopped', 'pending'].includes(
        j.sale?.state || '',
      )) ||
    j.step === 'cancelled'
  )
}
export function canPlan(j: Job): j is Job & { step: 'draft' | 'scheduled' } {
  return (
    !!j.batch &&
    !j.sale &&
    (j.step === 'draft' || j.step === 'scheduled') &&
    !!(j.texture || j.image) &&
    !j.started
  )
}
export function inBatch(list: Job[], batch: string) {
  return list.filter((j) => j.batch?.id === batch).sort((a, b) => a.batch!.index - b.batch!.index)
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
const priority: Record<QueueGroup, number> = {
  error: 0,
  ready: 1,
  busy: 2,
  scheduled: 3,
  draft: 4,
  archived: 5,
  cancelled: 6,
}
export function selectJobs(list: Job[], filter: QueueFilter) {
  const words = normalize(filter.query).split(/\s+/).filter(Boolean)
  const counts: Record<QueueGroup, number> = {
    error: 0,
    ready: 0,
    busy: 0,
    scheduled: 0,
    draft: 0,
    archived: 0,
    cancelled: 0,
  }
  const scoped = list.filter((j) => {
    if ((!filter.past && archived(j)) || (filter.batch && filter.batch !== j.batch?.id)) return false
    if (words.length) {
      const text = normalize(
        [j.name, j.description, j.image, j.mesh, j.marketId, j.texture, j.id, j.batch?.id].join(' '),
      )
      if (!words.every((w) => text.includes(w))) return false
    }
    counts[queueGroup(j.step)]++
    return true
  })
  const results = scoped.filter((j) => filter.state === 'all' || queueGroup(j.step) === filter.state)
  const next = results.filter((j) => j.step === 'scheduled').sort((a, b) => a.due - b.due)[0]
  const order = (x: Job) => priority[queueGroup(x.step)]
  function compare(a: Job, b: Job) {
    if (filter.order === 'date') {
      if (a.step === 'scheduled' && b.step !== 'scheduled') return -1
      if (a.step !== 'scheduled' && b.step === 'scheduled') return 1
      if (a.step === 'scheduled' && a.due !== b.due) return a.due - b.due
    }
    if (filter.order === 'priority') {
      if (order(a) !== order(b)) return order(a) - order(b)
      if (a.step === 'scheduled' && a.due !== b.due) return a.due - b.due
    }
    if (a.batch && a.batch.id === b.batch?.id) return a.batch.index - b.batch.index
    return b.created - a.created
  }
  return { counts, results: results.sort(compare), total: scoped.length, next }
}

// Export a snapshot, without subscriptions, alarms, attendee addresses, private
// download links, session identifiers or thumbnail data. Fold on UTF-8 boundaries.
function calendarLine(line: string) {
  const enc = new TextEncoder()
  let out = '',
    length = 0
  for (const char of line) {
    const n = enc.encode(char).length
    if (length + n > 75) {
      out += '\r\n '
      length = 1
    }
    out += char
    length += n
  }
  return out
}
const escapeText = (s: string) => s.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/([\\;,])/g, '\\$1')
const utc = (n: number) => new Date(n).toISOString().replace(/[-:]|\.\d{3}/g, '')
export function queueCalendar(jobs: Job[], groupName: string, now = Date.now()) {
  const appointments = jobs.filter((j) => j.step === 'scheduled' && j.due > now).sort((a, b) => a.due - b.due)
  if (!appointments.length) throw Error('No future preparation in this selection.')
  const events = appointments.flatMap((j) => [
    'BEGIN:VEVENT',
    'UID:' + escapeText(j.id) + '@studio.rayro.moe',
    'DTSTAMP:' + utc(now),
    'DTSTART:' + utc(j.due),
    'SUMMARY:' + escapeText('Preparation UGC · ' + j.name),
    'DESCRIPTION:' +
      escapeText(
        groupName + ' · Preparation of the mask in Roblox. Submission in Studio remains to be confirmed.',
      ),
    'TRANSP:TRANSPARENT',
    'CLASS:PRIVATE',
    'URL:https://studio.rayro.moe/#ugc',
    'END:VEVENT',
  ])
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rayro Studio//Workshop UGC//EN',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
    '',
  ]
    .map(calendarLine)
    .join('\r\n')
}
