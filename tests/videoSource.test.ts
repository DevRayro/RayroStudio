import { expect, test, vi } from 'vitest'
import { plainPng, videoBatch, videoSource, VideoMemory } from '../app/videoSource'
import { texturePng } from '../worker/texture'

const denied =
  (message: string, status = 403) =>
  async () => {
    throw Object.assign(Error(message), { status })
  }
test('a linked group loads the original with no anonymous retry or extra lookup', async () => {
  const anonymous = vi.fn(denied('no public model'))
  const group = vi.fn(async () => 'actual')
  expect(await videoSource(true, anonymous, group)).toBe('actual')
  expect(anonymous).not.toHaveBeenCalled()
  expect(group).toHaveBeenCalledTimes(1)
  expect(await videoSource(false, anonymous, group)).toBe('actual')
  expect(anonymous).toHaveBeenCalledTimes(1)
  expect(group).toHaveBeenCalledTimes(2)
})
test('a stale connection hint still allows public files and keeps the useful error', async () => {
  const publicFile = vi.fn(async () => 'public')
  expect(await videoSource(true, publicFile, denied('connect'))).toBe('public')
  expect(await videoSource(false, publicFile, denied('connect'))).toBe('public')
  for (const linked of [true, false]) {
    await expect(videoSource(linked, denied('private', 404), denied('access denied'))).rejects.toThrow(
      'access denied',
    )
  }
  await expect(videoSource(true, publicFile, denied('rate limited', 429))).rejects.toThrow('rate limited')
  await expect(videoSource(true, publicFile, denied('log in', 401))).rejects.toThrow('log in')
  expect(publicFile).toHaveBeenCalledTimes(2)
})
test('in-memory playback limits both bytes and file count across uploads', () => {
  const cache = new VideoMemory(16)
  const blob = new Blob(['12345678'])
  const geom = new ArrayBuffer(8)
  cache.keep('a', blob)
  cache.keep('b', geom)
  cache.keep('b', geom)
  expect(cache.get('a')).toBe(blob)
  cache.keep('c', new ArrayBuffer(17))
  expect(cache.get('c')).toBeUndefined()
  cache.keep('d', new ArrayBuffer(1))
  expect(cache.get('b')).toBeUndefined()
  expect(cache.get('a')).toBe(blob)
  const many = new VideoMemory()
  for (let i = 0; i < 60; i++) many.keep(String(i), geom)
  expect(many.get('0')).toBe(geom)
  for (let i = 60; i < 98; i++) many.keep(String(i), geom)
  expect(many.get('0')).toBe(geom)
  expect(many.get('1')).toBeUndefined()
  expect(many.get('2')).toBeUndefined()
  expect(many.get('3')).toBe(geom)
})
test('a multipart body waits for active transfers and skips queued work after a refusal', async () => {
  const reads: number[] = []
  const complete: number[] = []
  await expect(
    videoBatch([1, 2, 3, 4, 5], 2, async (id) => {
      reads.push(id)
      if (id === 1) throw Error('Missing original')
      await Promise.resolve()
      complete.push(id)
    }),
  ).rejects.toThrow('Missing original')
  expect(reads).toEqual([1, 2])
  expect(complete).toEqual([2])
  let active = 0,
    peak = 0
  await videoBatch(
    Array.from({ length: 10 }, (_, i) => i),
    3,
    async () => {
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
    },
  )
  expect(active).toBe(0)
  expect(peak).toBe(3)
})
test('plain PNGs retain the original compressed pixels and other formats use canvas conversion', async () => {
  const bytes = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
    (v) => v.charCodeAt(0),
  )
  expect(plainPng(bytes.buffer)).toBe(true)
  expect(new Uint8Array(await texturePng(bytes.buffer, undefined, 'surface'))).toEqual(bytes)
  for (const [offset, b] of [
    [0, 0],
    [24, 16],
    [25, 3],
    [28, 1],
    [37, 0x61],
    [56, 1],
  ]) {
    const changed = bytes.slice()
    changed[offset] = b
    expect(plainPng(changed.buffer)).toBe(false)
  }
  expect(plainPng(bytes.slice(0, 49).buffer)).toBe(false)
  expect(plainPng(bytes.slice(0, 65).buffer)).toBe(false)
})
