import { test, expect } from 'vitest'
import { clip, card, type Film } from '../app/film'
import { backdropFrame, placeBackdrop, copyBackdrop } from '../shared/backdrop'
import { copyCamera, divideShot } from '../shared/motion'
import { videoFiles } from '../worker/videoFiles'
import { validateFilm } from '../worker/project'

const example = () => ({
  file: crypto.randomUUID(),
  name: 'Private photo.jpg',
  x: 0.15,
  y: 0.75,
  scale: 1.75,
  shade: 0.34,
})

test('the phone crop matches landscape, portrait and square player windows at any export size', () => {
  const b = example()
  for (const [w, h] of [
    [1080, 1920],
    [1080, 1080],
    [1920, 1080],
  ]) {
    for (const [iw, ih] of [
      [1920, 1080],
      [37, 1],
      [1440, 1440],
      [512, 1920],
      [1, 511],
    ]) {
      for (const scale of [1, 1.2, 3]) {
        const f = backdropFrame(iw, ih, w, h, { ...b, scale })
        expect(f.width / f.height).toBeCloseTo(w / h, 9)
        expect(f.x).toBeGreaterThanOrEqual(0)
        expect(f.y).toBeGreaterThanOrEqual(0)
        expect(f.x + f.width).toBeLessThanOrEqual(iw + 1e-10)
        expect(f.y + f.height).toBeLessThanOrEqual(ih + 1e-10)
        expect(backdropFrame(iw, ih, w / 2, h / 2, { ...b, scale })).toEqual(f)
        if (f.width < iw - 1e-6)
          expect(placeBackdrop((f.x + f.width / 2) / iw, f.width / iw)).toBeCloseTo(b.x, 9)
        if (f.height < ih - 1e-6)
          expect(placeBackdrop((f.y + f.height / 2) / ih, f.height / ih)).toBeCloseTo(b.y, 9)
      }
    }
  }
  expect(placeBackdrop(-0.2, 0.3)).toBe(0)
  expect(placeBackdrop(1.2, 0.3)).toBe(1)
  expect(placeBackdrop(0.2, 1)).toBe(0.5)
})

test('one file can be cropped independently and only its render parameters leave the project', async () => {
  const a = clip(),
    b = clip(),
    title = card('intro', 'Title', '')
  a.backdrop = example()
  const still = { ...a.backdrop }
  copyCamera(b, a)
  copyBackdrop(title, a)
  expect(title.backdrop).toEqual(a.backdrop)
  b.backdrop!.x = 1
  const part = divideShot(a, 0.45)
  part.backdrop!.scale = 2
  expect(a.backdrop).toEqual(still)
  Object.assign(a.backdrop, { path: 'hidden location' })
  const film: Film = { format: '9:16', clips: [a, part, b, title] }
  const { ticket, inputs } = await videoFiles({ film, quality: 1080, fps: 30 }, async () => {
    throw Error('unused')
  })
  expect(inputs).toEqual(['/api/file/r6-studio', '/api/file/' + a.backdrop.file])
  expect(JSON.stringify(ticket)).not.toContain('Private photo')
  expect(JSON.stringify(ticket)).not.toContain('hidden location')
  expect(ticket.film.clips[0].backdrop).toEqual({ ...still, name: '' })
  expect(ticket.film.clips[1].backdrop?.scale).toBe(2)
  expect(ticket.film.clips[2].backdrop?.x).toBe(1)
  expect(ticket.film.clips[3].backdrop?.y).toBe(0.75)
  copyCamera(a, clip())
  expect(a.backdrop).toBeUndefined()
  expect(b.backdrop).toBeDefined()
})

test('invalid images and off-frame crops are rejected before syncing', () => {
  const c = clip()
  for (const fields of [
    { file: '../api/profile' },
    { file: 'r6-studio' },
    { file: 'https://example.com/image' },
    { x: -1 },
    { y: Infinity },
    { scale: 0.9 },
    { scale: 3.1 },
    { shade: 0.9 },
    { name: 2 },
  ]) {
    c.backdrop = Object.assign(example(), fields)
    expect(() => validateFilm({ format: '1:1', clips: [c] })).toThrow()
  }
})
