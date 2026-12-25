// Standalone, offline build. No sign-in screen or callback secret is present.
import { Renderer, mixAudio } from '../../app/renderer'
import { type Film, position, size, total } from '../../app/film'
import { current, profiles } from '../../app/state'
import { frozen, videoProblem } from '../../shared/renders'
import type { Profile } from '../../shared/model'
import '../../app/style.css'

type Ticket = { group: string; film: Film; quality: number; fps: number }
let engine: Renderer
let plan: Ticket
let track: AudioBuffer | undefined
let previous = -1

async function start(params: Ticket) {
  plan = params
  previous = -1
  const { group, film, quality, fps } = plan
  profiles.value = [{ id: group, group } as Profile]
  current.value = group
  const [width, height] = size(film.format, quality)
  const seconds = total(film)
  if (videoProblem(plan)) throw Error('invalid settings')
  engine = new Renderer(document.querySelector('canvas')!)
  engine.resize(width, height)
  await Promise.all([
    document.fonts.load('900 32px OutfitDisplay'),
    document.fonts.load('800 32px Manrope'),
    document.fonts.load('600 20px DM'),
  ])
  await document.fonts.ready
  track = await mixAudio(film)
  return { width, height, frames: Math.ceil(seconds * fps), fps, samples: track?.length || 0 }
}
function audio(offset: number) {
  if (!track) throw Error('no audio')
  const count = Math.min(track.length - offset, 48000 * 3)
  const values = new Int16Array(count * 2)
  for (let side = 0; side < 2; side++) {
    const channel = track.getChannelData(side)
    for (let i = 0; i < count; i++)
      values[2 * i + side] = Math.max(-32768, Math.min(32767, Math.round(32768 * channel[i + offset])))
  }
  const bytes = new Uint8Array(values.buffer)
  let binary = ''
  for (let p = 0; p < bytes.length; p += 16384) binary += String.fromCharCode(...bytes.subarray(p, p + 16384))
  return btoa(binary)
}
async function frame(number: number) {
  const time = number / plan.fps
  const { index, c, fraction } = position(plan.film, time)
  const hold = frozen(c, fraction)
  if (hold && previous === index) return ''
  previous = hold ? index : -1
  await engine.frame(plan.film, time)
  return engine.canvas.toDataURL('image/png').split(',')[1]
}
Object.assign(window, { offline: { start, audio, frame, finish: () => engine.release() } })
