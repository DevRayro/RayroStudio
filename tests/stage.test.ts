import { describe, it, expect, vi } from 'vitest'
import * as T from 'three'
import { describe as fit } from '../app/fit'
import type { Node } from '../app/rbxm'
import { cframe } from '../app/skeleton'
import { outfit } from '../app/film'
import { normalizeHex, studioStops, studios, showcaseTurn } from '../shared/stage'
import { divideShot, motionTime } from '../shared/motion'
import { authorizedFee, canSend, planSale, checkRelease } from '../worker/release'
import { saleDeadline } from '../shared/release'
import type { Job } from '../shared/model'
import * as market from '../worker/market'

const rot = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const identity = [0, 0, 0, ...rot]
const nodes = (): Node[] => [
  { id: 1, parent: -1, kind: 'Accessory', props: { AttachmentPoint: identity } },
  { id: 2, parent: 1, kind: 'Part', props: { Name: 'Handle' } },
  {
    id: 3,
    parent: 2,
    kind: 'SpecialMesh',
    props: {
      MeshId: 'rbxassetid://12345678',
      TextureId: 'rbxassetid://23456789',
      Scale: [0.95, 0.8, 0.75],
      Offset: [0.03, 0, 0],
    },
  },
  {
    id: 4,
    parent: 2,
    kind: 'Attachment',
    props: { Name: 'HairAttachment', CFrame: [8.6e-9, -0.0999999046, -0.0702722445, ...rot] },
  },
]
describe('R6 accessory transforms', () => {
  it('inverts the Handle socket without scaling its location or moving the mesh origin', () => {
    const list = nodes()
    const hair = fit(list)
    expect(hair.scale).toEqual([0.95, 0.8, 0.75])
    expect(hair.offset).toEqual([0.03, 0, 0])
    const head = new T.Matrix4().makeRotationY(0.8).setPosition(0, 4.5, 0)
    const socket = head.clone().multiply(new T.Matrix4().makeTranslation(0, 0.6, 0))
    const pose = socket.clone().multiply(cframe(hair.frame).invert())
    expect(
      new T.Vector3()
        .fromArray(hair.frame)
        .applyMatrix4(pose)
        .distanceTo(new T.Vector3().setFromMatrixPosition(socket)),
    ).toBeLessThan(1e-8)
    const cf = [0, 0, 0, -1, 0, -8.742277657347586e-8, 0, 1, 0, 8.742277657347586e-8, 0, -1]
    list[3].props = { Name: 'FaceCenterAttachment', CFrame: cf }
    const mask = fit(list)
    expect(mask.anchor).toBe('FaceCenterAttachment')
    expect(cframe(mask.frame).invert().elements[10]).toBeCloseTo(-1, 6)
  })
  it('uses the original mesh dimensions, not the visible LOD', () => {
    const list = nodes()
    list[1] = {
      ...list[1],
      kind: 'MeshPart',
      props: { Name: 'Handle', MeshId: 'rbxassetid://12345678', Size: [1, 3, 2], InitialSize: [2, 3, 1] },
    }
    list.splice(2, 1)
    expect(fit(list).scale).toEqual([0.5, 1, 2])
    expect(fit(list).size).toBeUndefined()
    delete list[1].props.InitialSize
    expect(fit(list).size).toEqual([1, 3, 2])
  })
  it('rejects broken transforms and handles legacy hat welds and tool grips', () => {
    const list = nodes()
    list[3].props.CFrame = [0, 0, 1]
    expect(() => fit(list)).toThrow('transform')
    list[3].props.CFrame = Array(12).fill(0)
    expect(() => fit(list)).toThrow('rotation')
    list[3].props = { Name: 'HairAttachment', Position: [0, 1, 0], Orientation: [0, 90, 0] }
    expect(fit(list).frame[5]).toBeCloseTo(1)
    list.pop()
    expect(fit(list).anchor).toBe('LegacyHatAttachment')
    list[0].kind = 'Tool'
    list[0].props.Grip = [0.2, 0.3, 0.4, ...rot]
    expect(fit(list)).toMatchObject({ frame: [0.2, 0.3, 0.4, ...rot], anchor: 'RightGripAttachment' })
  })
})
describe('vertical outfit shots', () => {
  it('supports direct skin hex input and the measured wall and floor colours', () => {
    expect(normalizeHex('  FA0 ')).toBe('#ffaa00')
    expect(normalizeHex('#FcB89C')).toBe('#fcb89c')
    expect(normalizeHex('ffff')).toBeUndefined()
    for (const [, wall, tone, floor] of studios) {
      const stops = studioStops(tone)
      expect(stops[0][1]).toBe(wall)
      expect(stops.at(-1)?.[1]).toBe(floor)
    }
  })
  it('keeps the first and last front view and splits without restarting the idle loop', () => {
    expect([0, 0.1, 0.5, 0.9, 1].map(showcaseTurn)).toEqual([0, 0, 0.5, 1, 1])
    const c = outfit()
    expect(c).toMatchObject({ pose: 'idle', turns: 1, duration: 8 })
    c.turns = 0
    const second = divideShot(c, 0.375)
    expect(motionTime(c, 1).elapsed).toEqual(motionTime(second, 0).elapsed)
    expect(motionTime(second, 0).elapsed).toBe(3)
  })
})
describe('sale authorization', () => {
  const now = Date.now(),
    start = now + 3600000
  const job = (): Job => ({
    id: 'job',
    description: '',
    profile: 'a',
    place: '1',
    universe: '2',
    created: now - 6000,
    due: now - 5500,
    next: now,
    step: 'archived',
    automatic: true,
    marketId: '11223344',
    readyAt: now - 5000,
    verifiedVersion: '17',
    archiveZ: 0,
    image: '123456789',
    group: '987654321',
    name: 'Mask',
    sale: {
      state: 'waiting',
      start,
      username: 'test',
      price: 99,
      regional: false,
      authorization: { payer: '124578', fee: 100 },
      profileVersion: 3,
    },
  })
  it('only accepts a matching automatic archive and explicit authorization from the same profile', async () => {
    const j = job()
    expect(saleDeadline(j)).toBe(1)
    expect(canSend(j, 3, now)).toBe(true)
    expect(canSend(j, 4, now)).toBe(false)
    expect(canSend(j, 3, start - 60000)).toBe(false)
    expect(canSend({ ...j, automatic: false }, 3, now)).toBe(false)
    expect(canSend({ ...j, verifiedVersion: undefined }, 3, now)).toBe(false)
    await expect(planSale(j.sale, now, 3, false)).rejects.toThrow('owner')
    delete j.sale!.authorization
    expect(canSend(j, 3, now)).toBe(false)
    j.sale = await planSale(j.sale, now, 3, false)
    expect(j.sale.state).toBe('review')
    expect(saleDeadline(j)).toBeUndefined()
  })
  it('limits per-mask fees and never upgrades a missing date to an immediate sale', async () => {
    const j = job()
    const sale = j.sale!
    expect(authorizedFee(sale, 99)).toBe(false)
    sale.rule = 'approved on this device'
    sale.until = now + 120000
    sale.start = null
    expect(authorizedFee(sale, 99)).toBe(true)
    expect(authorizedFee(sale, 100)).toBe(true)
    expect(authorizedFee(sale, 101)).toBe(false)
    expect(authorizedFee(sale, -1)).toBe(false)
    expect(canSend(j, 3, now)).toBe(true)
    expect(canSend(j, 3, sale.until)).toBe(false)
    expect(saleDeadline({ ...j, step: 'ready' })).toBe(sale.until)
    delete sale.until
    expect(canSend(j, 3, now)).toBe(false)
    const input = { price: 90, regional: true }
    await expect(planSale(input, now, 3, false)).rejects.toThrow()
    await expect(planSale({ ...input, start: null }, now, 3, false)).resolves.toEqual({
      ...input,
      start: null,
      state: 'review',
    })
    expect(saleDeadline({ ...j, sale: { ...sale, state: 'accepted', checkAt: 123 } })).toBe(123)
  })
  it('refuses a fee mismatch and ignores pending moderation without calling the paid endpoint', async () => {
    try {
      const read = vi.spyOn(market, 'readListing')
      const listing = {
        created: new Date().toISOString(),
        name: 'Mask',
        canRelease: true,
        status: 'Ready to publish',
      } as marketListing
      read.mockResolvedValueOnce({ ...listing, status: 'In moderation' }).mockResolvedValue(listing)
      const quote = vi
        .spyOn(market, 'quote')
        .mockResolvedValue({ fee: 101 } as Awaited<ReturnType<typeof market.quote>>)
      const paid = vi.spyOn(market, 'submitOrder').mockRejectedValue(Error('unexpected request'))
      await expect(checkRelease(job(), 'test')).resolves.toBeUndefined()
      expect(quote).not.toHaveBeenCalled()
      await expect(checkRelease(job(), 'test')).rejects.toThrow('fee differs')
      expect(paid).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
    }
  })
})
type marketListing = Awaited<ReturnType<typeof market.readListing>>
