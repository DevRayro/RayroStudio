import { copyBackdrop } from './backdrop'
import type { Clip, Framing } from '../app/film'

const unit = (value: number) => Math.min(1, Math.max(0, value))
const blend = (from: number, to: number, progress: number) => from + (to - from) * progress
const smooth = (p: number) => p * p * (3 - 2 * p)
export function motionTime(clip: Clip, fraction: number) {
  const [start, finish] = clip.segment ?? [0, 1]
  const progress = blend(start, finish, unit(fraction))
  const duration = clip.duration / (finish - start)
  return { progress, elapsed: progress * duration, edge: Math.min(progress, 1 - progress) * duration }
}

// Splitting must not restart a camera move, a turn, an intro or a fade.
// The original interval is split too, including on repeated cuts.
export function divideShot(clip: Clip, fraction: number) {
  const total = clip.duration
  const rest: Clip = JSON.parse(JSON.stringify(clip))
  rest.id = crypto.randomUUID()
  rest.duration = +(total * (1 - fraction)).toFixed(6)
  const left = +(total - rest.duration).toFixed(6)
  const [start, finish] = clip.segment ?? [0, 1]
  const at = blend(start, finish, left / total)
  if (
    !Number.isFinite(fraction) ||
    left < 0.49 ||
    rest.duration < 0.49 ||
    at - start < 0.000001 ||
    finish - at < 0.000001
  )
    throw Error('Move the cut or resume the entire movement.')
  clip.duration = left
  if (
    clip.segment ||
    clip.card ||
    clip.turns ||
    clip.pose === 'idle' ||
    clip.pose === 'spin' ||
    clip.movement !== 'still' ||
    clip.transition !== 'cut'
  ) {
    clip.segment = [start, at]
    rest.segment = [at, finish]
  }
  return rest
}

export type Stage = {
  width: number
  height: number
  floor: number
  top: number
  span: number
  waist: number
  labels: boolean
}
function frame(point: Framing, scene: Stage) {
  const { width, height, floor, top, span, waist, labels } = scene
  const full = point.focus === 'body'
  const [center, view] =
    point.focus === 'face'
      ? [4.5 + waist, 2.38]
      : point.focus === 'bust'
        ? [3.78 + waist, 4.14]
        : [(floor + top) / 2, 6.65]
  const safe = full ? Math.max((top - floor) / (labels ? 0.69 : 0.845), (span * height) / width / 0.88) : 0
  return {
    center,
    full: Math.max(view, (view * 0.705 * height) / width, safe) / point.zoom,
    shadow: full ? 1 : 0,
  }
}

export function framingAt(c: Clip, progress: number, scene: Stage) {
  const from = frame(c, scene)
  const end = c.movement === 'path' ? c.destination : undefined
  if (!end) {
    const p = c.movement === 'in' ? progress : c.movement === 'out' ? 1 - progress : 0
    return { ...from, full: from.full / (1 + 0.24 * smooth(p)), angle: c.angle, tilt: c.tilt }
  }
  const to = frame(end, scene)
  const p = end.ease === 'linear' ? progress : smooth(progress)
  // Interpolate view height and centre together to keep the subject inside
  // both framing boundaries. Cross the +/-180° seam along the shortest arc.
  const degrees = end.angle - c.angle
  const arc = Math.abs(degrees) <= 180 ? degrees : degrees - Math.sign(degrees) * 360
  return {
    center: blend(from.center, to.center, p),
    full: blend(from.full, to.full, p),
    shadow: blend(from.shadow, to.shadow, p),
    angle: c.angle + arc * p,
    tilt: blend(c.tilt, end.tilt, p),
  }
}

export function stillPoint(c: Framing): Framing {
  return { focus: c.focus, zoom: c.zoom, angle: c.angle, tilt: c.tilt }
}

export type Preset = 'close' | 'reveal' | 'arc'
export function cameraPreset(c: Clip, preset: Preset) {
  const body: Framing = { focus: 'body', zoom: 1, angle: -14, tilt: 0 }
  const face: Framing = { focus: 'face', zoom: 1, angle: 0, tilt: 0 }
  const start = preset === 'close' ? body : preset === 'reveal' ? face : { ...stillPoint(c), angle: -32 }
  const end = preset === 'close' ? face : preset === 'reveal' ? body : { ...start, angle: 32 }
  Object.assign(c, start)
  c.destination = { ...end, ease: 'smooth' }
  c.movement = 'path'
  c.turns = 0
  delete c.segment
}

export function copyCamera(target: Clip, source: Clip) {
  if (target.card || target === source) return
  const { turns, movement, destination, segment } = source
  Object.assign(target, stillPoint(source), { turns, movement })
  copyBackdrop(target, source)
  if (destination) target.destination = { ...destination }
  else delete target.destination
  if (segment) target.segment = [...segment]
  else delete target.segment
}
