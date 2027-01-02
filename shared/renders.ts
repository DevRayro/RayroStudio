import { motionTime } from './motion'
import type { Clip, Film } from '../app/film'

export type ExportPlan = { film: Film; quality: number; fps: number }
export type VideoJob = {
  id: string
  name: string
  created: number
  until: number
  phase: 'queued' | 'working' | 'cancelling' | 'ready' | 'error'
  percent: number
  quality: number
  fps: number
  format: Film['format']
  audio: boolean
  duration: number
  size?: number
  sha?: string
  error?: string
}
export type VideoList = {
  available: boolean
  originals?: boolean
  busy: boolean
  entries: VideoJob[]
  limit: number
  remaining: number
  minutes: number
  next?: number
}
export const exportLimit = 3
export const videoDuration = 90
export const activeExport = (v: VideoJob) => v.phase !== 'ready' && v.phase !== 'error'

export const riseEnd = 1 / 2.1
export function logoBox(w: number, h: number, sourceW: number, sourceH: number, progress: number) {
  const p = Math.min(1, Math.max(0, progress / riseEnd))
  const start = Math.min(w / sourceW, (h * 0.83) / sourceH)
  const end = Math.min((w * 0.8) / sourceW, (h * 0.39) / sourceH)
  const scale = start + (end - start) * p
  const width = sourceW * scale,
    height = sourceH * scale
  return { x: (w - width) / 2, y: (0.5 - p * 0.279) * h - height / 2, width, height }
}

export function frozen(c: Clip, fraction: number) {
  const { elapsed, edge, progress } = motionTime(c, fraction)
  if (c.reveal) return progress >= riseEnd
  const steady = c.card ? elapsed >= 0.52 : c.pose === 'static' && !c.turns && c.movement === 'still'
  return steady && (c.transition === 'cut' || edge >= 0.18)
}

// Count actual animation work including the first frame of a held shot.
// Held frames still need PNG decoding and video encoding on the server.
export function workload({ film, quality, fps }: ExportPlan) {
  let cost = 0,
    index = 0,
    time = 0
  for (const clip of film.clips) {
    let repeat = false
    for (; index < Math.ceil((time + clip.duration) * fps); index++) {
      const still = frozen(clip, Math.max(0, (index / fps - time) / clip.duration))
      cost += still && repeat ? 0.14 : 1
      repeat = still
    }
    time += clip.duration
  }
  return cost * (quality === 1080 ? 2.15 : quality === 540 ? 0.66 : 1) * (film.format === '1:1' ? 0.72 : 1)
}

// An earlier isolated player understands public, single-mesh accessories only.
// Never hand it a film whose saved originals it could silently omit.
export function videoProblem(plan: ExportPlan, originals = true) {
  if (
    !originals &&
    plan.film.clips.some((c) =>
      c.items.some((i) => i.mode === 'body' || i.mode === 'layered' || (i.mode === 'rigid' && i.modelFile)),
    )
  )
    return 'The background player needs an update for these 3D items. Choose This device to export the full outfit.'
  if (![24, 30, 60].includes(plan.fps) || ![540, 720, 1080].includes(plan.quality))
    return 'Choose a valid resolution and pace.'
  const seconds = plan.film.clips.reduce((s, c) => s + c.duration, 0)
  if (!(seconds > 0 && seconds <= videoDuration))
    return 'For an export in the background, limit the edit to 90 seconds.'
  if (workload(plan) <= 1650) return ''
  const configs = [1080, 720, 540].flatMap((quality) => [60, 30, 24].map((fps) => ({ quality, fps })))
  const alt = configs.find(
    (c) => c.quality <= plan.quality && c.fps <= plan.fps && workload({ ...plan, ...c }) <= 1650,
  )
  return alt
    ? 'Too many animated images for this setting ' +
        alt.quality +
        'p at ' +
        alt.fps +
        ' fps or export on this device.'
    : 'This setup has too much animation for the server. Shorten it or export it to this device.'
}
