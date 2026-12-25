import { expect, it } from 'vitest'
import { card, clip, priceFor, type Film } from '../app/film'
import {
  blankOutfit,
  makeSequence,
  remainingShots,
  type MaskShot,
  type SequenceOptions,
} from '../app/sequence'
import { validateFilm } from '../worker/project'

const group = { groupName: 'Studio', icon: '' }
const chosen: MaskShot[] = ['21', '22', '23'].map((id, i) => ({
  source: 'collection',
  item: {
    id,
    name: 'Masque ' + id,
    kind: 42,
    mode: 'mask',
    texture: '1000' + id,
    image: '',
    slot: 'Visage',
    price: i === 0 ? 0 : i === 1 ? 90 : null,
    scale: 1,
    y: 0,
    z: 0,
    angle: 0,
  },
}))
const options: SequenceOptions = {
  duration: 1.2,
  focus: 'bust',
  transition: 'cut',
  names: true,
  prices: true,
  intro: true,
  outro: true,
  replace: true,
}
const film = (): Film => ({ format: '9:16', clips: [clip()] })

it('keeps the selected rig and clothing in each independent shot, with only the mask price', () => {
  const f = film()
  const base = f.clips[0]
  expect(blankOutfit(base)).toBe(true)
  Object.assign(base, {
    torso: 'girl',
    code: 'test',
    price: 300,
    clothing: { shirt: { name: 'chemise', file: crypto.randomUUID(), price: 7 } },
    face: { file: crypto.randomUUID(), name: 'tête' },
  })
  base.items.push({ ...chosen[0].item, id: '99' })
  expect(blankOutfit(base)).toBe(false)
  const before = JSON.stringify(f)
  const { start, clips } = makeSequence(f, 0, chosen, options, group)
  expect(start).toBe(0)
  expect(clips).toHaveLength(5)
  const shots = clips.slice(1, 4)
  expect(clips[0]).toMatchObject({ card: 'intro', text: 'OUTFITS', reveal: true })
  expect(clips[4]).toMatchObject({ card: 'outro', text: 'Studio' })
  expect(shots.map((c) => c.items.map((x) => x.id))).toEqual([['21'], ['22'], ['23']])
  expect(shots.map((c) => [c.showPrice, priceFor(c)])).toEqual([
    [true, 0],
    [true, 90],
    [false, null],
  ])
  expect(
    shots.every(
      (c) =>
        c.torso === 'girl' &&
        c.pose === 'static' &&
        c.focus === 'bust' &&
        !c.face &&
        !c.code &&
        c.clothing?.shirt?.price === 7,
    ),
  ).toBe(true)
  expect(() => validateFilm({ ...f, clips })).not.toThrow()
  shots[0].clothing!.shirt!.price = 18
  expect(shots[1].clothing?.shirt?.price).toBe(7)
  expect(JSON.stringify(f)).toBe(before)
})

it('inserts before an outro without losing an existing edit or an audio track', () => {
  const f = film()
  f.clips[0].torso = 'woman'
  f.clips.push(card('outro', 'Studio', ''))
  f.audio = { file: crypto.randomUUID(), name: 'music', volume: 1, offset: 0 }
  const { clips, start } = makeSequence(
    f,
    1,
    chosen,
    { ...options, intro: false, outro: false, replace: false, names: false },
    group,
  )
  expect(start).toBe(1)
  expect(clips[0]).toEqual(f.clips[0])
  expect(clips.at(-1)).toEqual(f.clips.at(-1))
  expect(clips[2]).toMatchObject({ torso: 'woman', text: '' })
  expect(() => validateFilm({ ...f, clips })).not.toThrow()
  expect(() => makeSequence(f, 1, chosen, options, group)).toThrow()
})

it('respects the 60 plan limit including both title cards and rejects invalid input atomically', () => {
  const f = film()
  f.clips = Array.from({ length: 56 }, (_, i) => clip(i))
  expect(remainingShots(f, options)).toBe(3)
  expect(makeSequence(f, 2, chosen, options, group).clips.length).toBe(60)
  expect(() => makeSequence(f, 2, chosen, { ...options, replace: false }, group)).toThrow()
  expect(() => makeSequence(f, 2, chosen, { ...options, duration: NaN }, group)).toThrow()
  expect(() => makeSequence(f, 2, [], options, group)).toThrow()
  const missing = structuredClone(chosen)
  delete missing[1].item.texture
  expect(() => makeSequence(f, 2, missing, options, group)).toThrow()
  expect(f.clips).toHaveLength(56)
})
