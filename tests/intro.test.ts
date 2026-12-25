import { test, expect } from 'vitest'
import { intro, outfit, leadOutfit, removeClip, card, type Film } from '../app/film'
import { cameraPreset } from '../shared/motion'
import { frozen, logoBox } from '../shared/renders'
import { validateFilm } from '../worker/project'
import { videoFiles } from '../worker/videoFiles'
import { organize } from '../app/board'
test('the opening follows the next outfit and leaves its framing and codes intact', async () => {
  const logo = '/api/file/' + crypto.randomUUID()
  const opening = intro(logo),
    first = outfit(),
    second = outfit()
  first.code = 'BE1AED'
  const film: Film = { format: '9:16', clips: [opening, first, second] }
  expect(leadOutfit(film.clips, 0)).toBe(first)
  expect(opening).toMatchObject({ duration: 2.1, transition: 'cut', text: 'OUTFITS', reveal: true })
  expect(frozen(opening, 0.28)).toBe(false)
  expect(frozen(opening, 0.49)).toBe(true)
  expect(frozen(opening, 0.99)).toBe(true)
  const spec = await videoFiles({ film, quality: 720, fps: 30 }, async () => {
    throw Error('unused')
  })
  expect(spec.inputs).toEqual(['/api/file/r6-studio', logo])
  const clips = spec.ticket.film.clips
  expect(clips[0]).toMatchObject({ picture: logo, reveal: true })
  expect(clips[1]).toMatchObject({ code: 'BE1AED', turns: 1 })
  film.clips = [opening, second, first]
  expect(leadOutfit(film.clips, 0)).toBe(second)
  expect(leadOutfit([opening, card('outro', 'Group', '')], 0)).toBeUndefined()
  expect(() => validateFilm({ ...film, clips: [{ ...first, reveal: true }] })).toThrow()
})
test('portrait and landscape logo boxes stay centered, keep their ratio and stop before the title', () => {
  for (const [w, h] of [
    [1080, 1920],
    [1080, 1080],
    [1920, 1080],
  ])
    for (const aspect of [0.5, 1, 3.8]) {
      const frame = (t: number) => logoBox(w, h, 100 * aspect, 100, t)
      const start = frame(0),
        mid = frame(0.5 / 2.1),
        end = frame(1)
      expect(end).toEqual(frame(1 / 2.1))
      expect(mid.width).toBeCloseTo((start.width + end.width) / 2)
      expect(end.y + end.height).toBeLessThan(0.43 * h)
      expect(end.y + end.height / 2).toBeLessThan(start.y + start.height / 2)
      for (const box of [start, mid, end]) {
        expect(box.x + box.width / 2).toBeCloseTo(w / 2)
        expect(box.width / box.height).toBeCloseTo(aspect)
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.x).toBeGreaterThanOrEqual(-1e-6)
      }
    }
})
test('new outfits turn once and camera changes preserve the choice to turn or hold', () => {
  const first = outfit()
  expect(first.turns).toBe(1)
  cameraPreset(first, 'reveal')
  expect(first.turns).toBe(1)
  first.turns = 0
  cameraPreset(first, 'arc')
  expect(first.turns).toBe(0)
  const film: Film = { format: '9:16', clips: [first] }
  removeClip(film, 0)
  expect(film.clips[0].turns).toBe(1)
  const board = organize({ clips: [first], selected: [first.id], focus: first.id }, { op: 'delete' })
  expect(board.clips[0].turns).toBe(1)
})
