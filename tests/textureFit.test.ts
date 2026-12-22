import { it, expect } from 'vitest'
import {
  size,
  dimensions,
  originalFit,
  pinch,
  move,
  extendPixels,
  unwrap,
  transparency,
} from '../app/textureFit'
function bitmap(width: number, height = width, initial?: number[]) {
  return {
    width,
    height,
    data: initial ? new Uint8ClampedArray(initial) : new Uint8ClampedArray(width * height * 4),
  }
}
it('keeps the original aspect when requested and pins the same texel under a pinch gesture', () => {
  const fit = originalFit(),
    image = { width: 400, height: 200 }
  expect(dimensions(image, fit)).toEqual({ width: 1024, height: 1024 })
  fit.shape = 'contain'
  expect(dimensions(image, fit)).toEqual({ width: 1024, height: 512 })
  fit.shape = 'cover'
  expect(dimensions(image, fit)).toEqual({ width: 2048, height: 1024 })
  expect(dimensions({ width: 200, height: 400 }, fit)).toEqual({ width: 1024, height: 2048 })
  move(fit, 30, 10)
  pinch(fit, { x: 40, y: 20 }, { x: 70, y: 20 }, { x: 10, y: 20 })
  expect(fit.scale).toBe(2)
  expect(fit.x).toBe(50)
  expect(fit.y).toBe(0)
  move(fit, 3000, -2000)
  expect(fit.x).toBe(1024)
  expect(fit.y).toBe(-1024)
})
it('samples all four corners, keeps the vertical UV convention and handles transparent and single-pixel images', () => {
  const original = bitmap(2, 2, [255, 0, 0, 255, 0, 250, 0, 255, 0, 0, 255, 255, 25, 55, 120, 255])
  const target = bitmap(2)
  const fit = originalFit()
  extendPixels(original, target, fit, size, size)
  expect(target.data).toEqual(original.data)
  fit.angle = 90
  extendPixels(original, target, fit, size, size)
  expect(Array.from(target.data)).toEqual([0, 0, 255, 255, 255, 0, 0, 255, 25, 55, 120, 255, 0, 250, 0, 255])
  const mixed = bitmap(2, 1, [255, 255, 255, 0, 39, 50, 207, 200])
  const single = bitmap(1)
  extendPixels(mixed, single, originalFit(), size, size)
  expect(Array.from(single.data)).toEqual([39, 50, 207, 100])
  const pixel = bitmap(1, 1, [24, 101, 93, 144])
  extendPixels(pixel, target, { ...fit, x: -20.27, y: 143.9, angle: 13, flip: true }, size, size)
  expect(Array.from(target.data)).toEqual(Array(4).fill([24, 101, 93, 144]).flat())
})
it('does not create seams on the alpha channel or fill intentional holes', () => {
  const output = bitmap(93)
  for (const alpha of [0, 37, 192, 255]) {
    const src = bitmap(64)
    for (let i = 0; i < 64 * 64; i++) src.data.set([i % 255, (i * 18) % 255, 5, alpha], i * 4)
    for (const angle of [0, 18, 42, 90, -130]) {
      extendPixels(src, output, { ...originalFit(), angle, x: 13.12, y: -18.5 }, 399, 420)
      expect(output.data.every((v, i) => i % 4 !== 3 || v === alpha)).toBe(true)
    }
  }
})
it('extracts UV coordinates from Roblox interleaved vertices and ignores empty margins in transparency measurements', () => {
  const data = new Float32Array(24 * 2)
  data.set([1, 0.5], 3)
  data.set([0.25, 0.25], 11)
  data.set([0.75, 0], 19)
  expect(unwrap(data.buffer)).toEqual({ triangles: [[1, 0.5, 0.25, 0.25, 0.75, 0]], outside: false })
  data[3] = 2
  expect(unwrap(data.buffer).outside).toBe(true)
  data[3] = NaN
  expect(() => unwrap(data.buffer)).toThrow()
  expect(() => unwrap(new Float32Array(23).buffer)).toThrow()
  expect(() => unwrap(new Float32Array(24).buffer)).toThrow()
  const mask = bitmap(2),
    source = bitmap(2)
  mask.data.fill(255, 4)
  source.data[7] = 19
  source.data[11] = 170
  source.data[15] = 255
  expect(transparency(mask.data, source.data)).toEqual({ hidden: 1 / 3, soft: 1 / 3 })
})
