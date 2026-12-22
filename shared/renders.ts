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

export function frozen(c: Clip, fraction: number) {
  const { elapsed, edge } = motionTime(c, fraction)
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

export function videoProblem(plan: ExportPlan) {
  if (![24, 30, 60].includes(plan.fps) || ![540, 720, 1080].includes(plan.quality))
    return 'Choisis une résolution et une cadence valides.'
  const seconds = plan.film.clips.reduce((s, c) => s + c.duration, 0)
  if (!(seconds > 0 && seconds <= videoDuration))
    return 'Pour un export en arrière-plan, limite le montage à 90 s.'
  if (workload(plan) <= 1650) return ''
  const configs = [1080, 720, 540].flatMap((quality) => [60, 30, 24].map((fps) => ({ quality, fps })))
  const alt = configs.find(
    (c) => c.quality <= plan.quality && c.fps <= plan.fps && workload({ ...plan, ...c }) <= 1650,
  )
  return alt
    ? 'Trop d’images animées pour ce réglage. Essaie ' +
        alt.quality +
        'p à ' +
        alt.fps +
        ' i/s ou exporte sur cet appareil.'
    : 'Ce montage comporte trop d’animation pour le serveur. Raccourcis-le ou exporte sur cet appareil.'
}
