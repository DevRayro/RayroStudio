import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { Vector3 } from 'three'
import { JAPAN, isId, robloxId, type Job, type Product } from '../shared/model'
import { mapTransaction, normalize, parseData, escapeCsv, summarize } from '../shared/sales'
import { token, Vault, digest, verifyCode, mergeSale } from '../worker/vault'
import { guardCDN } from '../worker/library'
import { candidate, runnable, archiveReady, waitForId } from '../worker/queue'
import {
  attach,
  bodyParts,
  clip,
  card,
  priceFor,
  position,
  removeClip,
  seconds,
  size,
  total,
  type Film,
} from '../app/film'
import { sources, torsoById } from '../app/imports'
import { cframe, skeleton, type Rig } from '../app/skeleton'
import { contentId, imageReference, model } from '../app/rbxm'
import { allowance, budget, windowMs } from '../worker/desktop'

it('meters actual Studio minutes, handles legacy usage and allows the last partial session', () => {
  const stamp = Date.now()
  expect(allowance([stamp - windowMs, stamp], stamp).remaining).toBe(budget - 12)
  expect(allowance([stamp], stamp + 61000, stamp).remaining).toBe(budget - 2)
  expect(allowance([stamp], stamp + 250, stamp).remaining).toBe(budget - 1)
  expect(allowance([stamp], stamp + 820000, stamp).remaining).toBe(budget - 12)
  expect(allowance([stamp], stamp + 285000, stamp, stamp + 220000).remaining).toBe(budget - 2)
  expect(allowance([stamp], stamp + 305000, stamp, stamp + 305000).remaining).toBe(budget - 1)
  expect(allowance([stamp], stamp + 820000, stamp, stamp + 800000).remaining).toBe(budget - 12)
  expect(allowance([stamp], stamp + 600000, stamp, Number.NaN).remaining).toBe(budget - 10)
  expect(allowance([stamp], stamp + 130000, stamp, stamp + 300000).remaining).toBe(budget - 3)
  expect(allowance([{ at: stamp, minutes: 1 }], stamp + 350000, stamp).remaining).toBe(budget - 1)
  const full = Array.from({ length: budget }, (_, i) => ({ at: stamp + i, minutes: 1 }))
  expect(allowance(full, stamp + budget)).toMatchObject({ remaining: 0, minutes: 0, next: stamp + windowMs })
  expect(allowance(full, stamp + windowMs)).toMatchObject({ remaining: 1, minutes: 1, next: undefined })
  expect(allowance([], stamp)).toMatchObject({ remaining: budget, minutes: 24 })
  expect(allowance([{ at: stamp, minutes: 24 }], stamp + 16 * 60000 + 1, stamp).remaining).toBe(budget - 17)
  expect(allowance(full, stamp + 11 + windowMs)).toMatchObject({ remaining: 12, next: undefined })
})

it('resolves Studio binary Content properties without shifting URIs past missing or object values', () => {
  const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]
  const str = (v: string) => [...u32(v.length), ...strToU8(v)]
  const chunk = (tag: string, bytes: number[]) => [
    ...strToU8(tag),
    ...u32(0),
    ...u32(bytes.length),
    ...u32(0),
    ...bytes,
  ]
  function fixture(types: number[]) {
    return Uint8Array.from([
      ...strToU8('<roblox!'),
      ...Array(8).fill(0),
      ...u32(1),
      ...u32(3),
      ...u32(0),
      ...u32(0),
      ...chunk('INST', [...u32(0), ...str('SpecialMesh'), 0, ...u32(3), ...Array(9).fill(0), 0, 2, 2]),
      ...chunk('PROP', [
        ...u32(0),
        ...str('MeshContent'),
        34,
        ...Array(9).fill(0),
        ...types,
        ...u32(1),
        ...str('rbxassetid://987654321'),
        ...u32(1),
        ...u32(0),
        ...u32(0),
      ]),
      ...chunk('END\0', []),
    ]).buffer
  }
  for (const types of [
    [0, 2, 4],
    [0, 1, 2],
  ]) {
    expect(model(fixture(types)).map((n) => contentId(n.props.MeshContent))).toEqual(['', '987654321', ''])
  }
  expect(() => model(fixture([2, 0, 2]))).toThrow()
})

const sale = {
  created: '2025-03-16T12:23:00Z',
  item: '32',
  buyer: '21',
  name: 'Mask',
  kind: 'FaceAccessory',
  net: 30,
}
describe('Roblox data', () => {
  it('distinguishes web, marketplace and games without inferring an origin for missing locations', () => {
    for (const [text, channel] of [
      ['WebSite', 'Site Roblox'],
      ['Marketplace', 'Marketplace'],
      ['Game', 'Jeu'],
      ['Catalog', 'Marketplace'],
      ['Unknown', 'Autre'],
      ['', 'Autre'],
    ]) {
      const row = normalize({ ...sale, location: text, locationId: '888' })
      expect(row.source).toBe(channel)
      expect(row.location).toBe(channel === 'Jeu' ? '888' : '')
      expect(normalize(row)).toEqual(row)
    }
    const row = mapTransaction({
      created: sale.created,
      agent: { id: 21 },
      currency: { amount: 30 },
      details: { id: 32, name: 'Mask', place: { id: '77', name: 'Demo' } },
      isPending: true,
    })
    expect(row).toMatchObject({ source: 'Jeu', location: '77', game: 'Demo', status: 'held' })
  })
  it('parses a CSV with a quoted title and a BOM, zipped or raw, for the matching owner only', () => {
    const csv = strToU8(
      '\ufeffSale Date and Time,Asset ID,Asset Name,Buyer User ID,Price,Revenue,Hold Status,Sale Location,Sale Location ID\n2025-03-16T12:23:00Z,32,"Mask, green",21,50,30,Released,Game,326\n',
    )
    const name = 'Sales_Group' + JAPAN + '_2025.csv'
    const zip = zipSync({ [name]: csv, 'readme.txt': strToU8('skip') })
    const rows = parseData('archive.zip', zip, JAPAN)
    expect(rows).toEqual(parseData(name, csv, JAPAN))
    expect(rows[0]).toMatchObject({
      buyer: '21',
      location: '326',
      net: 30,
      name: 'Mask, green',
      price: 50,
      status: 'released',
    })
    expect(() => parseData('archive.zip', zip, '5')).toThrow(/groupe/)
    expect(() => parseData(name, strToU8('broken'), JAPAN)).toThrow()
  })
  it('keeps unknown gross amounts unknown, excludes refunds and counts repeat buyers', () => {
    const a = normalize({ ...sale, price: 75, status: 'held' })
    const b = normalize({ ...sale, status: 'released' })
    const c = normalize({ ...sale, buyer: '4', price: 80, status: 'refunded' })
    expect(summarize([a, b, c])).toMatchObject({
      net: 60,
      gross: 75,
      known: 1,
      held: 30,
      released: 30,
      buyers: 1,
      repeat: 1,
      count: 2,
    })
    expect(mergeSale(a, b)).toMatchObject({ status: 'released', price: 75 })
    expect(mergeSale(c, a).status).toBe('cancelled')
    expect(escapeCsv(' =1+2')).toBe('"\' =1+2"')
    expect(() => normalize({ ...sale, net: Infinity })).toThrow()
    expect(() => normalize({ ...sale, buyer: 'NaN' })).toThrow()
  })
  it('imports multiple catalogue URLs, profiles, outfits and positive safe IDs', () => {
    expect(
      sources(
        '11, https://www.roblox.com/fr/catalog/11/a; rbxassetid://23 avatar:45 https://www.roblox.com/users/35/profile outfit:3',
      ),
    ).toEqual([
      { type: 'item', id: '11' },
      { type: 'item', id: '23' },
      { type: 'avatar', id: '45' },
      { type: 'avatar', id: '35' },
      { type: 'outfit', id: '3' },
    ])
    for (const bad of [
      '0',
      '00',
      '-5',
      'rbxassetid://0',
      'rbxassetid://9999999999999999',
      'https://roblox.com.example/catalog/11',
      'javascript:11',
    ]) {
      expect(robloxId(bad)).toBe('')
      expect(() => sources(bad)).toThrow()
    }
    expect(isId('9007199254740991')).toBe(true)
    expect(isId('9007199254740992')).toBe(false)
    expect(contentId('http://www.roblox.com/asset/?id=123')).toBe('123')
    expect(contentId('https://elsewhere.test/asset?id=123')).toBe('')
    expect(
      imageReference([{ id: 1, parent: 0, kind: 'Pants', props: { PantsTemplate: 'rbxassetid://44' } }], 12),
    ).toBe('44')
    expect(() => model(new ArrayBuffer(4))).toThrow()
  })
  it('restricts remote blob retrieval to HTTPS Roblox CDN addresses', () => {
    expect(guardCDN('https://t4.rbxcdn.com/abc')).toBe('https://t4.rbxcdn.com/abc')
    for (const s of [
      'http://t1.rbxcdn.com/',
      'https://cdn.rbxcdn.com.other.test/',
      'https://user@t2.rbxcdn.com/',
      'https://t1.rbxcdn.com:433/',
    ])
      expect(() => guardCDN(s)).toThrow()
  })
})
describe('private access', () => {
  it('encrypts credentials with a unique IV and binds them to the intended group and capability', async () => {
    const keys = new Vault(btoa('a'.repeat(32)))
    const key = token(),
      label = '1:market'
    const a = await keys.seal(key, label),
      b = await keys.seal(key, label)
    expect(a).not.toEqual(b)
    expect(await keys.unseal(a, label)).toBe(key)
    await expect(keys.unseal(a, '2:market')).rejects.toThrow()
    await expect(keys.unseal(a, '1:place')).rejects.toThrow()
    expect(await verifyCode(key, await digest(key))).toBe(true)
    expect(await verifyCode('other', await digest(key))).toBe(false)
    const v = normalize(sale)
    const masked = await keys.anonymous('1', v)
    expect(masked).toEqual(await keys.anonymous('1', v))
    expect(masked.buyer).not.toBe(v.buyer)
    expect(masked.buyer).not.toBe((await keys.anonymous('2', v)).buyer)
  })
})
describe('R6 and timeline', () => {
  it('uses the fitted Girl torso and rectangular R6 limbs, keeping Woman and explicit ROBLOX Girl imports distinct', () => {
    expect(clip()).toMatchObject({ pose: 'static', angle: 0, turns: 0, items: [], torso: 'classic' })
    expect(bodyParts({ torso: 'girl' })).toEqual({
      torso: 'girl',
      leftarm: 'leftarm',
      rightarm: 'rightarm',
      leftleg: 'leftleg',
      rightleg: 'rightleg',
    })
    expect(bodyParts({ torso: 'girl', classicArms: false })).toEqual(bodyParts({ torso: 'girl' }))
    expect(torsoById.get('48474356')).toBe('girl')
    expect(bodyParts({ torso: torsoById.get('376547767')! })).toMatchObject({
      torso: 'girlBody',
      leftarm: 'girlLeft',
      rightarm: 'girlRight',
    })
    expect(bodyParts({ torso: 'woman' })).toMatchObject({
      torso: 'woman',
      leftarm: 'womanLeft',
      rightarm: 'womanRight',
      leftleg: 'leftleg',
      rightleg: 'rightleg',
    })
    expect(bodyParts({ torso: 'woman', classicArms: true })).toMatchObject({
      leftarm: 'leftarm',
      rightarm: 'rightarm',
    })
    expect(bodyParts({ torso: 'classic' }).torso).toBe('torso')
    expect(attach(42)).toBe('Visage')
    expect(attach(41)).toBe('Tête')
  })
  it('keeps motor pivots and attachment frames, refuses a rig that disagrees with its saved pose', () => {
    const cf = (x = 0, y = 0, z = 0) => [x, y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1]
    const node = (x: number, y: number) => ({ frame: cf(x, y), c0: cf(x, y), c1: cf(), attachments: {} })
    const rig: Rig = {
      torso: node(0, 0),
      leftleg: node(-0.5, -2),
      rightleg: node(0.5, -2),
      head: { ...node(0, 1.5), attachments: { FaceCenterAttachment: cf(0, 0, -0.5) } },
      leftarm: node(-1.5, 0),
      rightarm: node(1.5, 0),
    }
    const { parts, anchors } = skeleton(rig)
    expect(parts.leftleg.getWorldPosition(new Vector3()).y).toBe(1)
    expect(anchors.get('FaceCenterAttachment')!.getWorldPosition(new Vector3()).z).toBeCloseTo(0.5)
    expect(parts.rightarm.getWorldPosition(new Vector3()).x).toBeCloseTo(-1.5)
    rig.leftarm.c0 = cf()
    expect(() => skeleton(rig)).toThrow()
    expect(() => cframe([0])).toThrow()
  })
  it('deletes the selected outfit, preserves adjacent cards and replaces a removed last outfit with a clean one', () => {
    const first = card('intro', 'Test', ''),
      middle = clip(),
      end = card('outro', 'Test', '')
    const film: Film = { format: '9:16', clips: [first, middle, end] }
    expect(position(film, first.duration).c).toBe(middle)
    expect(position(film, total(film) + 1).fraction).toBe(1)
    removeClip(film, 1)
    expect(film.clips).toEqual([first, end])
    removeClip(film, 0)
    removeClip(film, 0)
    expect(film.clips.length).toBe(1)
    expect(film.clips[0].card).toBeUndefined()
    expect(film.clips[0].id).not.toBe(middle.id)
    expect(size('9:16', 720)).toEqual([720, 1280])
    expect(size('16:9', 1080)).toEqual([1920, 1080])
    expect(seconds(60.999)).toBe('1:00.9')
  })
  it('only totals known prices unless explicitly overridden', () => {
    const c = clip()
    expect(priceFor(c)).toBeNull()
    c.clothing = {
      shirt: { name: 'Top', file: '', price: 60 },
      pants: { name: 'Bottom', file: '', price: 20 },
    }
    expect(priceFor(c)).toBe(80)
    c.face = { name: 'Face', file: '' }
    expect(priceFor(c)).toBeNull()
    c.price = 0
    expect(priceFor(c)).toBe(0)
  })
})
describe('UGC queue', () => {
  const ready: Job = {
    step: 'ready',
    id: '1',
    group: '1',
    profile: '1',
    place: '1',
    universe: '2',
    created: 50,
    due: 100,
    next: 200,
    name: 'Été',
    description: '',
    autoArchive: true,
    readyAt: 190,
  }
  const published: Product = {
    id: '40',
    name: ' e\u0301té ',
    kind: 42,
    group: '1',
    image: '',
    price: null,
    created: new Date(220).toISOString(),
  }
  it('only considers unique new matching items not associated elsewhere', () => {
    expect(candidate(ready, [ready], [published])).toBe(published)
    for (const change of [
      { group: '2' },
      { kind: 41 },
      { name: 'Étoile' },
      { created: new Date(180).toISOString() },
      { created: undefined },
    ])
      expect(candidate(ready, [ready], [{ ...published, ...change }])).toBeUndefined()
    expect(candidate(ready, [ready], [published, { ...published, id: '42' }])).toBeUndefined()
    expect(candidate(ready, [ready, { ...ready, id: '2' }], [published])).toBeUndefined()
    expect(
      candidate(ready, [ready, { ...ready, id: '2', step: 'archived', marketId: '40' }], [published]),
    ).toBeUndefined()
  })
  it('an unverified copy returns to ready without a stale ID and the alarm lock holds the place until completion', () => {
    const j = { ...ready }
    archiveReady(j, '40', true, 300)
    const due: Job = { ...j, id: '2', step: 'scheduled', next: 104 }
    expect(runnable([j, due], j.id)).toBe(j)
    expect(runnable([j, due])).toBe(due)
    waitForId(j)
    expect(j.step).toBe('ready')
    expect(j.marketId).toBeUndefined()
    expect(runnable([j, ready])).toBeUndefined()
  })
})

import { pricing, audience, performanceOf } from '../shared/insights'
import { validateFilm } from '../worker/project'
describe('item drilldowns', () => {
  it('uses the same priced transactions for gross and net and ignores cancelled purchases', () => {
    const r = normalize(sale)
    const rows = [
      { ...r, price: 30, net: 10 },
      { ...r, price: 60, net: 20 },
      { ...r, price: null, net: 70 },
      { ...r, price: 400, status: 'cancelled' as const },
    ]
    expect(pricing(rows)).toMatchObject({ median: 45, min: 30, max: 60, missing: 1, gross: 90, net: 30 })
    expect(pricing(rows).ratio).toBeCloseTo(100 / 3)
    expect(pricing([])).toMatchObject({ ratio: null, min: null, median: null, max: null })
    expect(performanceOf(rows)).toMatchObject({
      count: 3,
      net: 100,
      days: 1,
      gameShare: null,
      netPerBuyer: 100,
    })
  })
  it('counts shared buyers once and respects the period boundary', () => {
    const first = normalize(sale)
    const other = { ...first, item: '45' }
    const rows = [first, { ...first, buyer: '11' }]
    const before = { ...other, at: first.at - 1 }
    const history = [
      ...rows,
      before,
      other,
      other,
      { ...other, at: first.at + 60, buyer: '11' },
      { ...other, buyer: '11', status: 'cancelled' as const },
    ]
    expect(audience(first.item, rows, history, first.at, first.at + 60)).toMatchObject({
      people: 2,
      prior: 1,
      first: 1,
      cross: 1,
      also: [{ id: '45', buyers: 1 }],
    })
  })
})
describe('project validation', () => {
  it('restricts saved projects to playable clips, local media or Roblox thumbnails', () => {
    const intro = card('intro', 'Test', 'https://tr.rbxcdn.com/demo')
    const film = { format: '1:1', clips: [intro, clip()] }
    expect(() => validateFilm(film)).not.toThrow()
    for (const delta of [
      { duration: 0 },
      { angle: 999 },
      { picture: 'https://other.invalid/img' },
      { picture: '/api/secret' },
      { items: [null] },
      { items: new Array(25) },
    ]) {
      expect(() => validateFilm({ ...film, clips: [{ ...intro, ...delta }] })).toThrow()
    }
    expect(() => validateFilm({ ...film, clips: [intro, intro] })).toThrow()
  })
})
