import { test, expect } from 'vitest'
import { clip, card, position, total, type Film } from '../app/film'
import { motionTime, framingAt, divideShot, cameraPreset, copyCamera } from '../shared/motion'
import { frozen } from '../shared/renders'
import { validateFilm } from '../worker/project'

const stage = { width: 1080, height: 1920, floor: 0, top: 5.1, span: 4, waist: 0.02, labels: false }

test('A neutral R6 keeps its exact framing, and view height accommodates tall objects and captions', () => {
  const c = clip()
  const a = framingAt(c, 0.37, stage)
  expect(a.angle).toBe(0)
  expect(a.center).toBe(2.55)
  expect(a.full).toBeCloseTo((6.65 * 0.705 * 1920) / 1080, 9)
  expect(a.shadow).toBe(1)
  const b = framingAt(c, 0.37, { ...stage, top: 8, labels: true })
  expect(b.full).toBeCloseTo(8 / 0.69, 9)
  c.movement = 'in'
  expect(framingAt(c, 1, stage).full).toBeCloseTo(a.full / 1.24, 10)
  c.movement = 'out'
  expect(framingAt(c, 0, stage).full).toBeCloseTo(a.full / 1.24, 10)
})

test('Outfit, face and arc camera presets have reversible endpoints and take the short way around', () => {
  const c = clip()
  cameraPreset(c, 'close')
  const start = framingAt(c, 0, stage)
  const end = framingAt(c, 1, stage)
  expect(end.center).toBeCloseTo(4.52)
  expect(end.shadow).toBe(0)
  expect(end.full).toBeLessThan(start.full)
  cameraPreset(c, 'reveal')
  expect(framingAt(c, 0, stage).full).toBeCloseTo(end.full)
  expect(framingAt(c, 1, stage).center).toBeCloseTo(start.center)
  cameraPreset(c, 'arc')
  expect(framingAt(c, 0.5, stage).angle).toBe(0)
  c.angle = 170
  Object.assign(c.destination!, { angle: -170, tilt: 20 })
  expect(framingAt(c, 0.25, stage).angle).toBeCloseTo(173.125)
  expect(framingAt(c, 0.5, stage).angle).toBe(180)
  c.destination!.ease = 'linear'
  expect(framingAt(c, 0.25, stage).angle).toBe(175)
  expect(framingAt(c, 0.25, stage).tilt).toBe(5)
  c.angle = -170
  c.destination!.angle = 170
  expect(framingAt(c, 1, stage).angle).toBe(-190)
})

test('Repeated cuts keep the same framing, rotations, titles and fade over the original duration', () => {
  const c = clip()
  cameraPreset(c, 'close')
  c.turns = 1.5
  c.transition = 'flash'
  c.pose = 'spin'
  c.text = 'abc'
  c.duration = 3.333
  const title = card('intro', 'japannn', '')
  const still = clip()
  still.transition = 'fade'
  for (const before of [c, title, still]) {
    const shot = structuredClone(before)
    const b = divideShot(shot, 0.25)
    const d = divideShot(b, 0.5)
    const film: Film = { format: '9:16', clips: [shot, b, d] }
    expect(total(film)).toBeCloseTo(before.duration, 9)
    validateFilm(film)
    for (let i = 0; i < before.duration * 60; i++) {
      const t = i / 60
      const at = position(film, t)
      const a = motionTime(at.c, at.fraction)
      const original = motionTime(before, t / before.duration)
      expect(a.progress).toBeCloseTo(original.progress, 9)
      expect(a.elapsed).toBeCloseTo(t, 9)
      expect(a.edge).toBeCloseTo(original.edge, 9)
      expect(framingAt(at.c, a.progress, stage).full).toBeCloseTo(
        framingAt(before, original.progress, stage).full,
        9,
      )
      expect(frozen(at.c, at.fraction)).toBe(frozen(before, t / before.duration))
    }
    expect(motionTime(b, 0).edge).toBeGreaterThan(0.18)
    expect(motionTime(shot, 1).progress).toBe(motionTime(b, 0).progress)
  }
})

test('A short cut or invalid fraction is rejected without changing the existing shot', () => {
  const c = clip(),
    before = structuredClone(c)
  for (const x of [NaN, -0.3, 1, 0.05, 0.97, Infinity]) expect(() => divideShot(c, x)).toThrow()
  expect(c).toEqual(before)
  const n = divideShot(c, 0.5)
  expect(c.segment).toBeUndefined()
  expect(n.id).not.toEqual(c.id)
})

test('Copying framing preserves independent editable endpoints, skips cards and clears stale settings', () => {
  const from = clip(),
    to = clip(),
    intro = card('intro', 'a', '')
  const copy = structuredClone(intro)
  cameraPreset(from, 'close')
  const cut = divideShot(from, 0.5)
  copyCamera(to, cut)
  copyCamera(intro, cut)
  expect(intro).toEqual(copy)
  expect(to.destination).toEqual(from.destination)
  expect(to.segment).toEqual([0.5, 1])
  to.destination!.angle = 56
  to.segment![0] = 0.2
  expect(cut.destination!.angle).toBe(0)
  expect(cut.segment![0]).toBe(0.5)
  copyCamera(to, clip())
  expect(to.destination).toBeUndefined()
  expect(to.segment).toBeUndefined()
})

test('Bad endpoint and timeline data cannot reach the offline renderer', () => {
  const c = clip()
  cameraPreset(c, 'reveal')
  const validate = (extra: object) => validateFilm({ format: '1:1', clips: [{ ...c, ...extra }] })
  expect(() => validate({})).not.toThrow()
  for (const segment of [
    [],
    [0.9, 0.2],
    [0, 0.00000001],
    [-0.2, 1],
    [0, 2],
    [null, 0.5],
    [1, 1],
    [0, 0.5, 1],
  ])
    expect(() => validate({ segment })).toThrow()
  for (const endpoint of [
    { angle: 181 },
    { zoom: 0.1 },
    { tilt: '1' },
    { ease: 'quick' },
    { focus: 'knees' },
  ])
    expect(() => validate({ destination: { ...c.destination, ...endpoint } })).toThrow()
  for (const input of [
    { movement: 'in' },
    { destination: null },
    { destination: undefined },
    { card: 'intro' },
  ])
    expect(() => validate(input)).toThrow()
})
