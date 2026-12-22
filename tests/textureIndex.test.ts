import { test, expect } from 'vitest'
import { JAPAN, type Job } from '../shared/model'
import { visibleKey } from '../shared/textureKey'
import { unpackRgba } from '../worker/rgba'
import { collectKnown, references, type TextureCache } from '../worker/textureIndex'

test('PNG rows reverse all filters, including wraparound and Paeth tie breaks', () => {
  const bytes = new Uint8Array([
    0, 10, 20, 30, 255, 40, 50, 60, 150, 1, 10, 20, 30, 255, 30, 30, 30, 151, 2, 10, 10, 10, 0, 10, 10, 10, 0,
    3, 0, 0, 0, 128, 15, 15, 15, 204, 4, 0, 0, 0, 0, 0, 0, 0, 0,
  ])
  const data = unpackRgba(bytes, 2, 5, 6)!
  expect([...data]).toEqual([
    10, 20, 30, 255, 40, 50, 60, 150, 10, 20, 30, 255, 40, 50, 60, 150, 20, 30, 40, 255, 50, 60, 70, 150, 10,
    15, 20, 255, 45, 52, 60, 150, 10, 15, 20, 255, 45, 52, 60, 150,
  ])
  expect(unpackRgba(bytes.subarray(0, -1), 2, 5, 6)).toBeUndefined()
  expect(unpackRgba(Uint8Array.of(9, 1, 2, 3, 4), 1, 1, 6)).toBeUndefined()
})
test('colour modes cover RGB, palette, grayscale and transparency without trusting missing entries', () => {
  const u = (...n: number[]) => Uint8Array.of(...n)
  expect(unpackRgba(u(0, 40, 1), 2, 1, 0, undefined, u(0, 1))).toEqual(u(40, 40, 40, 255, 1, 1, 1, 0))
  expect(unpackRgba(u(0, 10, 20), 1, 1, 4)).toEqual(u(10, 10, 10, 20))
  expect(unpackRgba(u(0, 7, 5, 1), 1, 1, 2, undefined, u(0, 7, 0, 5, 0, 1))).toEqual(u(7, 5, 1, 0))
  expect(unpackRgba(u(0, 1, 0), 2, 1, 3, u(1, 2, 3, 7, 8, 9), u(14))).toEqual(u(7, 8, 9, 255, 1, 2, 3, 14))
  expect(unpackRgba(u(0, 4), 1, 1, 3, u(1, 2, 3))).toBeUndefined()
  expect(unpackRgba(u(0, 4), 1, 1, 3)).toBeUndefined()
})
test('visibility hint includes dimensions, ignores invisible RGB, and distinguishes one opaque pixel', async () => {
  const a = Uint8Array.of(5, 5, 5, 0, 100, 150, 255, 255)
  const key = await visibleKey(1, 2, a)
  expect(a[0]).toBe(5)
  a[0] = 255
  expect(await visibleKey(1, 2, a)).toBe(key)
  expect(await visibleKey(2, 1, a)).not.toBe(key)
  a[5]++
  expect(await visibleKey(1, 2, a)).not.toBe(key)
  await expect(visibleKey(3, 3, a)).rejects.toThrow()
})
test('only same-group PNGs accepted by Roblox are eligible outside the original library', () => {
  const make = (image: string, info: Partial<Job> = {}) =>
    ({
      profile: '2',
      group: '2',
      id: crypto.randomUUID(),
      texture: crypto.randomUUID(),
      image,
      name: 'Nuit',
      ...info,
    }) as Job
  const jobs = [
    make('14'),
    make('15', { imageCreated: false, verifiedVersion: '10' }),
    make('16', { imageCreated: true }),
    make('17', { verifiedVersion: '11' }),
    make('18', { group: '3', imageCreated: true }),
    make('19', { profile: '3', imageCreated: true }),
  ]
  const lib = [{ name: 'Masque', id: '', texture: '20' }]
  expect([...references('2', jobs, lib, '21').keys()]).toEqual(['16', '17'])
  expect([...references(JAPAN, jobs, lib, '21').keys()]).toEqual(['20', '21'])
})
test('bounded incremental scans skip invalid input and never overwrite a replaced image fingerprint', async () => {
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgNdr7HwADKAH0M6ZUEQAAAABJRU5ErkJggg=='),
    (c) => c.charCodeAt(0),
  ).buffer
  const refs = references(
    JAPAN,
    [],
    [
      { name: 'a', id: '', texture: '11' },
      { name: 'b', id: '', texture: '12' },
    ],
    '13',
  )
  const cache = new Map<string, TextureCache>()
  let reads = 0
  const scan = () =>
    collectKnown(
      refs,
      (k) => {
        reads++
        return k === 'texture-12' ? new ArrayBuffer(0) : png
      },
      (k) => cache.get(k),
      (k, item) => cache.set(k, item),
      1,
    )
  expect((await scan()).remaining).toBe(2)
  expect((await scan()).remaining).toBe(1)
  const last = await scan()
  expect(last.remaining).toBe(0)
  expect(last.images.map((r) => r.image)).toEqual(['11', '13'])
  expect(last.images[0].key).toBe(last.images[1].key)
  expect(await scan()).toEqual(last)
  expect(reads).toBe(3)
  cache.delete('texture-11')
  const next = await collectKnown(
    refs,
    (k) => {
      cache.set(k, { key: 'new', revision: 'other' })
      return png
    },
    (k) => cache.get(k),
    (k, item) => cache.set(k, item),
  )
  expect(next.remaining).toBe(1)
  expect(cache.get('texture-11')?.key).toBe('new')
})
