import { test, expect } from 'vitest'
import { clip, card, type Film, type EditItem } from '../app/film'
import { frozen, videoProblem, workload, type ExportPlan } from '../shared/renders'
import { allowanceVideo } from '../worker/renders'
import { videoFiles } from '../worker/videoFiles'
import { cameraPreset, divideShot, motionTime } from '../shared/motion'
import { validateFilm } from '../worker/project'

const example = (): ExportPlan => ({
  film: { format: '9:16', clips: [clip()] },
  quality: 1080,
  fps: 30,
})
test('only identical shots can reuse a frame, including after opening and before closing transitions', () => {
  const c = clip()
  expect(frozen(c, 0)).toBe(true)
  c.transition = 'flash'
  expect(frozen(c, 0)).toBe(false)
  expect(frozen(c, 0.5)).toBe(true)
  expect(frozen(c, 0.96)).toBe(false)
  c.turns = 1
  expect(frozen(c, 0.5)).toBe(false)
  c.turns = 0
  c.movement = 'in'
  expect(frozen(c, 0.5)).toBe(false)
  const intro = card('intro', 'japannn', '')
  expect(frozen(intro, 0.2)).toBe(false)
  expect(frozen(intro, 0.25)).toBe(true)
  expect(frozen(intro, 0.99)).toBe(false)
})
test('server workload handles fractional cuts, duration, resolution, movement and frame rate', () => {
  const plan = example()
  expect(videoProblem(plan)).toBe('')
  plan.film.clips = Array.from({ length: 6 }, () => ({ ...clip(), duration: 7.25 }))
  const held = workload(plan)
  expect(videoProblem(plan)).toBe('')
  for (const c of plan.film.clips) c.pose = 'wave'
  expect(workload(plan)).toBeGreaterThan(held * 5)
  expect(videoProblem(plan)).toContain('720p')
  plan.quality = 720
  expect(videoProblem(plan)).toBe('')
  plan.fps = 60
  expect(videoProblem(plan)).toContain('30 i/s')
  plan.film.clips.push(...plan.film.clips, ...plan.film.clips)
  expect(videoProblem(plan)).toContain('90 s')
  plan.fps = -1
  expect(videoProblem(plan)).not.toBe('')
})
test('rolling allowance keeps the reservation until at least nine minutes are available', () => {
  const day = 86400000
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: String(i), at: i * day, minutes: 9 }))
  expect(allowanceVideo(rows, 30 * day)).toMatchObject({ remaining: 1, next: 31 * day, limit: 100 })
  expect(allowanceVideo(rows, 31 * day)).toMatchObject({ remaining: 10, next: undefined })
  expect(allowanceVideo(rows, 45 * day)).toMatchObject({ remaining: 100 })
})
test('render inputs are deduplicated and omit unrelated data, private names, profile and API keys', async () => {
  const source = crypto.randomUUID()
  const mask: EditItem = {
    id: 'mask-127',
    name: 'Private name',
    image: 'https://tr.rbxcdn.com/ignored',
    kind: 42,
    slot: 'Visage',
    mode: 'mask',
    texture: '127',
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
  }
  const hat: EditItem = {
    ...mask,
    mode: 'rigid',
    id: '133',
    mount: {
      mesh: '23',
      texture: '24',
      anchor: 'HatAttachment',
      frame: Array(12).fill(0),
      scale: [1, 1, 1],
      tint: [1, 1, 1],
      offset: [0, 0, 0],
    },
  }
  const intro = card('intro', 'TITRE', 'https://tr.rbxcdn.com/picture#fragment')
  const film: Film = {
    format: '1:1',
    clips: [
      intro,
      { ...clip(), face: { file: source, name: 'Private name' }, items: [mask, hat] },
      { ...clip(), items: [mask, hat] },
    ],
  }
  validateFilm(film)
  const spec = await videoFiles({ film, fps: 24, quality: 540 }, async () => {
    throw Error('no key needed')
  })
  expect(spec.inputs).toEqual([
    '/api/file/r6-studio',
    'https://tr.rbxcdn.com/picture',
    '/api/file/' + source,
    '/api/file/template-mesh',
    '/api/file/texture-127',
    '/api/asset?id=23',
    '/api/asset?id=24',
  ])
  expect(JSON.stringify(spec)).not.toContain('Private name')
  expect(JSON.stringify(spec)).not.toContain('ignored')
  expect(spec.ticket.film.clips[0].text).toBe('TITRE')
  expect(spec.ticket.film.clips[1].items[1].mount).toEqual(hat.mount)
  intro.picture = 'https://tr.rbxcdn.com.other.example.com/pixel'
  expect(() => validateFilm(film)).toThrow()
})

test('the sanitized remote ticket retains camera endpoints and cut timing without additional metadata', async () => {
  const plan = example()
  const shot = plan.film.clips[0]
  cameraPreset(shot, 'close')
  shot.pose = 'spin'
  shot.transition = 'fade'
  shot.destination!.ease = 'linear'
  const original = structuredClone(shot.destination)
  Object.assign(shot.destination!, { privateTitle: 'Unrelated caption' })
  plan.film.clips.push(divideShot(shot, 0.25))
  plan.film.clips.push(divideShot(plan.film.clips[1], 1 / 3))
  const title = card('intro', 'japannn', '')
  plan.film.clips.push(title, divideShot(title, 0.5))
  const spec = await videoFiles(plan, async () => {
    throw Error('unused')
  })
  const packed = JSON.stringify(spec.ticket)
  expect(packed).not.toContain('Unrelated caption')
  expect(packed).not.toContain('privateTitle')
  const ticket: ExportPlan = JSON.parse(packed)
  validateFilm(ticket.film)
  for (const [i, c] of ticket.film.clips.entries()) {
    const source = plan.film.clips[i]
    expect(c.destination).toEqual(c.card ? undefined : original)
    expect(c.segment).toEqual(source.segment)
    for (const t of [0, 0.33, 0.6, 1]) {
      expect(motionTime(c, t)).toEqual(motionTime(source, t))
      expect(frozen(c, t)).toBe(frozen(source, t))
    }
  }
  expect(ticket.film.clips.map((c) => c.segment)).toEqual([
    [0, 0.25],
    [0.25, 0.5],
    [0.5, 1],
    [0, 0.5],
    [0.5, 1],
  ])
})
