import { it, expect } from 'vitest'
import {
  addressed,
  magnify,
  Gesture,
  PendingCommands,
  pointerCommand,
  remotePoint,
  limitZoom,
  imagePoint,
  localScroll,
  pointerLens,
  moveAim,
  aimCommand,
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
it('can enlarge a small Studio dialog with a single local command and a six percent margin', () => {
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

it('queues only OS keyboard taps in order while bounding ordinary clicks to one pending action', () => {
  const box = [0, 460, 600, 300]
  expect(pointerCommand('tap', { x: 2, y: 459 }, box)).toBe('tap 2 459')
  expect(pointerCommand('tap', { x: 2, y: 460 }, box)).toBe('keytap 2 460')
  expect(pointerCommand('tap', { x: 600, y: 460 }, box)).toBe('tap 600 460')
  expect(pointerCommand('menu', { x: 2, y: 460 }, box)).toBe('')
  const q = new PendingCommands()
  for (let i = 0; i < 6; i++) expect(q.offer('keytap ' + i + ' 500', 'a', 100 + i)).toBe(true)
  expect(q.offer('keytap 12 500', 'a', 108)).toBe(false)
  expect(q.count).toBe(6)
  for (let i = 0; i < 6; i++) expect(q.take('a', 180 + i * 200)).toBe('keytap ' + i + ' 500')
  expect(q.offer('tap 0 100', 'b', 1010)).toBe(true)
  expect(q.offer('tap 0 100', 'b', 1011)).toBe(false)
  expect(q.offer('keytap 0 500', 'b', 1012)).toBe(false)
  expect(q.take('b', 1020)).toBe('tap 0 100')
  expect(q.take('b', 1020)).toBeUndefined()
})
it('discards all taps when a keyboard closes, the display changes or a delivery stalls', () => {
  const q = new PendingCommands()
  q.offer('keytap 1 500', 'a', 100)
  expect(q.offer('keytap 3 510', 'b', 102)).toBe(false)
  q.offer('keytap 2 510', 'a', 400)
  expect(q.take('b', 500)).toBeNull()
  expect(q.count).toBe(0)
  q.offer('keytap 1 500', 'c', 1200)
  q.offer('keytap 2 510', 'c', 1550)
  expect(q.take('c', 4001)).toBeNull()
  expect(q.count).toBe(0)
  q.offer('enter', 'c', 4100)
  q.clear()
  expect(q.take('c', 4101)).toBeUndefined()
})
it('the loupe follows image coordinates at full size or after zoom, away from the finger', () => {
  const phone = { x: 22, y: 130, width: 390, height: 610 }
  const frame = { x: 22, y: 318, width: 390, height: 234 }
  for (const point of [
    { x: 0, y: 0 },
    { x: 1279, y: 767 },
    { x: 539, y: 242 },
  ]) {
    const glass = pointerLens(phone, frame, 1280, 768, point)!
    expect(glass).toBeTruthy()
    expect(glass.left).toBeGreaterThan(0)
    expect(glass.left + glass.w).toBeLessThan(390)
    expect(glass.py < glass.top || glass.py > glass.top + glass.h).toBe(true)
    const source = remotePoint(frame, 1280, 768, { x: phone.x + glass.px, y: phone.y + glass.py })
    expect(source).toEqual(point)
    expect(moveAim(point, glass, { x: glass.cx + 8, y: glass.cy - 4 })).toEqual({
      x: point.x + 4,
      y: point.y - 2,
    })
  }
  const wide = { x: 0, y: 30, width: 734, height: 202 }
  const scrolled = { x: -410, y: -360, width: 1920, height: 1152 }
  const point = { x: 388, y: 337 }
  const side = pointerLens(wide, scrolled, 1280, 768, point)!
  expect(side.left).toBeGreaterThan(side.px)
  expect(side.top + side.h).toBeLessThan(wide.height)
  expect(side.scale).toBe(3)
  expect(pointerLens(wide, scrolled, 1280, 768, { x: 40, y: 20 })).toBeUndefined()
  expect(pointerLens(phone, frame, 1280, 768, { x: 1280, y: 600 })).toBeUndefined()
  expect(pointerLens(phone, frame, 1280, 768, { x: NaN, y: 600 })).toBeUndefined()
})
it('only the confirmed precise point may click the original Studio view', () => {
  const point = { x: 90, y: 102, context: 'ready/8/8/1280/768/101' }
  expect(aimCommand(undefined, point.context, true)).toBe('')
  expect(aimCommand(point, 'ready/9/9/1280/768/101', false)).toBe('')
  expect(aimCommand(point, 'browser/8/8/1280/768/101', true)).toBe('')
  expect(aimCommand(point, point.context, false)).toBe('tap 90 102')
  expect(aimCommand(point, point.context, true)).toBe('menu 90 102')
})
