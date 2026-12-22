import { afterEach, expect, it, vi } from 'vitest'
import { sources } from '../app/imports'
import { chooseAsset } from '../shared/finder'
import { namedAvatar, searchItems } from '../worker/finder'
import type { Product } from '../shared/model'

afterEach(() => vi.unstubAllGlobals())

it('accepts a Roblox username alongside explicit assets and profiles without confusing them', () => {
  expect(
    sources('@Studio_88 @studio_88 avatar:45 https://www.roblox.com/fr/catalog/45/test outfit:23'),
  ).toEqual([
    { type: 'username', id: 'Studio_88' },
    { type: 'avatar', id: '45' },
    { type: 'item', id: '45' },
    { type: 'outfit', id: '23' },
  ])
  for (const invalid of [
    '@',
    '@_hello',
    '@a__b',
    '@name?',
    '@x'.padEnd(23, 'x'),
    '@roblox.com',
    'https://roblox.com.example/catalog/145',
  ]) {
    expect(() => sources(invalid)).toThrow()
  }
})

it('preserves order and replaces only the matching classic layer, even at capacity', () => {
  const item = (id: number, kind: number): Product => ({
    name: 'Ref',
    id: String(id),
    price: null,
    kind,
    image: '',
  })
  const list = [item(10, 11), item(20, 12), ...Array.from({ length: 10 }, (_, i) => item(30 + i, 41))]
  const next = chooseAsset(list, item(40, 11))
  expect(next.length).toBe(12)
  expect(next.map((i) => i.id)).toEqual([...list.slice(1).map((i) => i.id), '40'])
  expect(list[0].id).toBe('10')
  expect(chooseAsset(next, item(40, 11))).toEqual(list.slice(1))
  expect(() => chooseAsset(next, item(41, 42))).toThrow(/12/)
})

const q = { keyword: 'Blue sky', category: 'hair', sort: 4, cursor: 'AQB123+/=' }

it('never sends links, malformed cursors, credential strings or arbitrary categories to Roblox', async () => {
  const send = vi.fn()
  vi.stubGlobal('fetch', send)
  for (const changes of [
    { keyword: 'w' },
    { keyword: 'https://example.org/' },
    { keyword: '.ROBLOSECURITY' },
    { keyword: 'a'.repeat(46) },
    { keyword: '@username' },
    { cursor: 'abc&arg=1' },
    { cursor: 'A'.repeat(555) },
    { category: 'blog' },
    { sort: 3 },
    { sort: '0' },
  ]) {
    await expect(searchItems({ ...q, ...changes })).rejects.toThrow()
  }
  await expect(namedAvatar('a/b')).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
})

it('keeps only matching unique R6 assets and public images, without sending profile credentials', async () => {
  const first = {
    id: 123,
    name: 'Hair',
    itemType: 'Asset',
    assetType: 41,
    creatorName: 'Test',
    creatorType: 'Group',
    creatorTargetId: 1000,
    price: 0,
  }
  const send = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe('manual')
    expect([...new Headers(init.headers)]).toHaveLength(0)
    const u = new URL(url)
    if (u.host === 'catalog.roblox.com') {
      expect(u.searchParams.get('Cursor')).toBe(q.cursor)
      expect(u.searchParams.get('SortType')).toBe('4')
      expect(u.searchParams.get('Keyword')).toBe('Blue sky')
      return Response.json({
        data: [
          first,
          first,
          { ...first, id: 2, itemType: 'Bundle' },
          { ...first, id: 3, assetType: 11 },
          { ...first, id: 4, name: 'Other', price: -1 },
          null,
        ],
        nextPageCursor: 'more123',
      })
    }
    expect(u.host).toBe('thumbnails.roblox.com')
    expect(u.searchParams.get('assetIds')).toBe('123,4')
    return Response.json({
      data: [
        { targetId: 123, imageUrl: 'https://tr.rbxcdn.com/abc', state: 'Completed' },
        { targetId: 4, imageUrl: 'https://unrelated.com/other', state: 'Completed' },
      ],
    })
  })
  vi.stubGlobal('fetch', send)
  const reply = await searchItems(q)
  expect(send).toHaveBeenCalledTimes(2)
  expect(reply).toMatchObject({
    filtered: 4,
    cursor: 'more123',
    results: [
      { name: 'Hair', id: '123', group: '1000', kind: 41, price: 0, image: 'https://tr.rbxcdn.com/abc' },
      { name: 'Other', id: '4', price: null, image: '' },
    ],
  })
})

it('fetches the essentials in one thumbnail request and tolerates a temporary image failure', async () => {
  const send = vi.fn(async () => new Response('fail', { status: 503 }))
  vi.stubGlobal('fetch', send)
  const r = await searchItems({ category: 'essentials' })
  expect(send).toHaveBeenCalledTimes(1)
  expect(r.results.length).toBe(14)
  expect(r.results.every((x) => x.creator === 'Roblox' && !x.image)).toBe(true)
  expect(new Set(r.results.map((x) => x.id)).size).toBe(r.results.length)
})

it('resolves a canonical Roblox username, never a partial match or display name', async () => {
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url)
    if (u.hostname === 'users.roblox.com') {
      expect(JSON.parse(String(init.body))).toEqual({ usernames: ['TestUser'], excludeBannedUsers: true })
      return Response.json({
        data: [
          { id: 2, name: 'Other', displayName: 'TestUser' },
          { id: 3, name: 'TestUser2' },
          { id: 123, name: 'testUser' },
        ],
      })
    }
    expect(u.pathname).toBe('/v4/avatar/users/123')
    return Response.json({
      avatarModel: { bodyColors: { headColor: 'ab12f0' }, assets: [{ id: 1234, assetType: { id: 99 } }] },
    })
  })
  vi.stubGlobal('fetch', send)
  expect(await namedAvatar('TestUser')).toEqual({
    name: '@testUser',
    colors: { skin: '#ab12f0' },
    assets: [],
    skipped: 1,
  })
})
