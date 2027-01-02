import { expect, test, vi } from 'vitest'
import { plainPng, videoSource, VideoMemory } from '../app/videoSource'
import { texturePng } from '../worker/texture'

const denied =
  (message: string, status = 403) =>
  async () => {
    throw Object.assign(Error(message), { status })
  }
test('a linked group loads the original with no anonymous retry or extra lookup', async () => {
  const anonymous = vi.fn(denied('no public model'))
  const group = vi.fn(async () => 'actual')
  expect(await videoSource(true, anonymous, group, '15.rbxm')).toBe('actual')
  expect(anonymous).not.toHaveBeenCalled()
  expect(group).toHaveBeenCalledTimes(1)
  expect(await videoSource(false, anonymous, group, '15.rbxm')).toBe('actual')
  expect(anonymous).toHaveBeenCalledTimes(1)
  expect(group).toHaveBeenCalledTimes(2)
})
test('a stale connection hint still allows public files and keeps the useful error', async () => {
  const publicFile = vi.fn(async () => 'public')
  expect(await videoSource(true, publicFile, denied('connect'), '10.png')).toBe('public')
  expect(await videoSource(false, publicFile, denied('connect'), '10.png')).toBe('public')
  for (const linked of [true, false]) {
    await expect(
      videoSource(linked, denied('private', 404), denied('access denied'), '12.mesh'),
    ).rejects.toThrow(/access denied.*12\.mesh/)
  }
  await expect(videoSource(true, publicFile, denied('rate limited', 429), '10.png')).rejects.toThrow(
    'rate limited',
  )
  await expect(videoSource(true, publicFile, denied('log in', 401), '10.png')).rejects.toThrow('log in')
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
  expect(cache.get('a')).toBeUndefined()
  expect(cache.get('b')).toBe(geom)
  const many = new VideoMemory()
  for (let i = 0; i < 37; i++) many.keep(String(i), geom)
  expect(many.get('0')).toBeUndefined()
  expect(many.get('1')).toBe(geom)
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
