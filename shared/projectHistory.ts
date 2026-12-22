import type { DocumentItem } from './model'
import type { Film } from '../app/film'
export type FilmRevision = {
  version: number
  modified: number
  name: string
  format: Film['format']
  duration: number
  count: number
  missing: number
  audio: boolean
}
export function summarizeVersion(doc: DocumentItem, latest: Set<string>): FilmRevision {
  const data = doc.data as Film
  return {
    version: doc.version,
    modified: doc.modified,
    name: doc.name,
    format: data.format,
    duration: data.clips.reduce((n, c) => n + c.duration, 0),
    count: data.clips.length,
    missing: data.clips.filter((c) => !latest.has(c.id)).length,
    audio: !!data.audio,
  }
}
export const historyLimit = 12
export const historySpace = 2800000
// Keep recent edits and prefer versions just before a removal or major change
// over many successive edits of the same slider.
type Meta = { version: number; modified: number; bytes: number; prioritized: number }
export function discarded(rows: Meta[]) {
  const kept = new Set<number>(),
    buckets = new Set<number>()
  let size = 0
  function keep(r: Meta) {
    if (kept.has(r.version) || kept.size >= historyLimit || (kept.size && size + r.bytes > historySpace))
      return
    kept.add(r.version)
    buckets.add(Math.floor(r.modified / 600000))
    size += r.bytes
  }
  rows.slice(0, 3).forEach(keep)
  for (const r of rows) if (r.prioritized) keep(r)
  for (const r of rows) if (!buckets.has(Math.floor(r.modified / 600000))) keep(r)
  rows.forEach(keep)
  return rows.filter((r) => !kept.has(r.version)).map((r) => r.version)
}
export function changedStructure(old: Film, next: Film) {
  if (old.audio?.file && old.audio.file !== next.audio?.file) return true
  const ids = new Map(next.clips.map((c) => [c.id, c]))
  for (const c of old.clips) {
    const n = ids.get(c.id)
    if (!n || c.items.length > n.items.length || (c.backdrop && c.backdrop.file !== n.backdrop?.file))
      return true
  }
  return false
}
