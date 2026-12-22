import { it, expect } from 'vitest'
import {
  addressed,
  magnify,
  Gesture,
  remotePoint,
  limitZoom,
  imagePoint,
  localScroll,
} from '../app/studioGesture'
const scene = { x: 0, y: 100, width: 390, height: 600 }
const image = { x: 0, y: 205, width: 390, height: 390 }
const center = { x: 195, y: 400 }
const origin = { x: 0, y: 0 }
const open = (g: Gesture, id = 1, position = center) =>
  g.begin(id, position, 'login', 1000, origin, scene, image, 1)

it('translates a small phone viewport to remote pixels, refusing out-of-frame clicks', () => {
  expect(remotePoint(image, 640, 640, center)).toEqual({ x: 320, y: 320 })
  expect(remotePoint(image, 640, 640, { x: 389.9, y: 594.9 })).toEqual({ x: 639, y: 639 })
  expect(remotePoint(image, 640, 640, { x: 390, y: 405 })).toBeUndefined()
  expect(remotePoint(image, 640, 640, { x: 1, y: 204 })).toBeUndefined()
  expect(remotePoint({ ...image, width: 0 }, 640, 640, center)).toBeUndefined()
})
it('keeps the focal point stable and moves the canvas instead of tapping during a pinch', () => {
  const g = new Gesture()
  open(g, 1, { x: 150, y: 400 })
  open(g, 2, { x: 240, y: 400 })
  g.move(1, { x: 105, y: 400 }, scene, 390, 1)
  const p = g.move(2, { x: 285, y: 400 }, scene, 390, 1)
  expect(p).toEqual({ zoom: 2, x: 195, y: 90 })
  expect(g.end(2, { x: 285, y: 400 }, 'login', 1170)).toBeUndefined()
  expect(g.end(1, { x: 150, y: 400 }, 'login', 1172)).toBeUndefined()
  expect(localScroll(imagePoint(scene, image, center), 780, 780)).toEqual({ x: 195, y: 90 })
  expect(limitZoom(10)).toBe(5)
  expect(limitZoom(0.35)).toBe(1)
})
it('never sends a tap after returning from a pan, cancellation or window change', () => {
  const g = new Gesture()
  open(g)
  expect(g.move(1, { x: 10, y: 290 }, scene, 390, 1)).toEqual({ x: 185, y: 110 })
  g.move(1, center, scene, 390, 1)
  expect(g.end(1, center, 'login', 1250)).toBeUndefined()
  open(g)
  g.clear()
  expect(g.end(1, center, 'login', 1260)).toBeUndefined()
  open(g)
  expect(g.end(1, center, 'studio', 1260)).toBeUndefined()
  open(g)
  expect(g.end(1, center, 'login', 1260)).toBe('tap')
  open(g)
  expect(g.end(1, center, 'login', 1690)).toBe('menu')
  open(g)
  expect(g.end(1, center, 'login', 9000)).toBeUndefined()
})

it('prevents commands from targeting a window that has not been painted or is no longer visible', () => {
  expect(addressed('view', 0, undefined)).toBe('view')
  expect(addressed('browser', 0, undefined)).toBe('browser')
  expect(addressed('open', 0, undefined)).toBe('open')
  expect(addressed('tap 5 5', 0, 0)).toBe('')
  expect(addressed('menu 8 9', 11, 10)).toBe('')
  expect(addressed('description 4', 11, undefined)).toBe('')
  expect(addressed('description 4', 11, 11)).toBe('@11 description 4')
  expect(addressed('enter', 11, 11)).toBe('@11 enter')
  expect(addressed('tap 2 3', undefined, undefined)).toBe('tap 2 3')
})
it('can enlarge a small Windows dialog with a single local command and a six percent margin', () => {
  const box = magnify([600, 300, 720, 660], 1920, 1080, 390, 390, 600)!
  expect(box.zoom).toBe(2.51)
  expect(box.x).toBeCloseTo(294.45)
  expect(box.y).toBeCloseTo(21.2)
  expect(magnify([0, 0, 1920, 1080], 1920, 1080, 390, 390, 600)).toBeUndefined()
  expect(magnify([0, 0, 140, 110], 1920, 1080, 390, 390, 600)).toEqual({ zoom: 5, x: 0, y: 0 })
  for (const invalid of [
    undefined,
    [],
    [0, 0, 0, 24],
    [0, 0, 20, 20],
    [-2, 1, 160, 50],
    [1000, 0, 1200, 900],
    [0, 0, 400, 0.5],
  ]) {
    expect(magnify(invalid, 1920, 1080, 390, 390, 600)).toBeUndefined()
  }
})
