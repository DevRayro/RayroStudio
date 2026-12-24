import { it, expect, describe } from 'vitest'
import { clip, card } from '../app/film'
import { organize, selection, timeline, sameClips, type Board } from '../app/board'
const base = () => {
  const clips = [card('intro', 'Group', ''), clip(1), clip(2), clip(3), card('outro', 'Group', '')]
  clips[1].torso = 'woman'
  clips[2].torso = 'girl'
  clips[3].backdrop = { file: crypto.randomUUID(), name: 'Original', x: 0.5, y: 0.5, scale: 1, shade: 0.1 }
  clips[3].movement = 'path'
  clips[3].destination = { focus: 'face', angle: 53, tilt: 1, zoom: 1.04, ease: 'smooth' }
  clips[3].segment = [0.1, 0.6]
  return { clips, selected: [clips[3].id, clips[1].id], focus: clips[3].id } satisfies Board
}
describe('organiser un montage R6', () => {
  it('moves a scattered selection in film order rather than tap order and keeps the original unmodified', () => {
    const state = base(),
      { clips: a } = state
    const frozen = JSON.stringify(state)
    expect(selection(state)).toEqual([a[1], a[3]])
    const moved = organize(state, { op: 'move', before: a[4].id })
    expect(moved.clips).toEqual([a[0], a[2], a[1], a[3], a[4]])
    expect(moved.focus).toBe(a[3].id)
    expect(organize(moved, { op: 'move' }).clips).toEqual([a[0], a[2], a[4], a[1], a[3]])
    expect(organize(state, { op: 'move', before: a[0].id }).clips).toEqual([a[1], a[3], a[0], a[2], a[4]])
    expect(() => organize(state, { op: 'move', before: a[3].id })).toThrow()
    expect(JSON.stringify(state)).toBe(frozen)
  })
  it('reverses only the selected slots and recovers the original order in two passes', () => {
    const state = base(),
      { clips: a } = state
    const result = organize(state, { op: 'reverse' })
    expect(result.clips).toEqual([a[0], a[3], a[2], a[1], a[4]])
    expect(sameClips(result.clips, a)).toBe(false)
    expect(sameClips(organize(result, { op: 'reverse' }).clips, a)).toBe(true)
  })
  it('inserts independent copies together after the last selection with the correct camera, background and R6', () => {
    const state = base(),
      { clips: a } = state
    const dup = organize(state, { op: 'duplicate' })
    expect(dup.clips.map((c) => c.id).slice(0, 4)).toEqual(a.slice(0, 4).map((c) => c.id))
    expect(dup.clips[4].torso).toBe('woman')
    expect(dup.clips[5].segment).toEqual([0.1, 0.6])
    expect(dup.clips[5].destination).toEqual(a[3].destination)
    expect(new Set(dup.clips.map((c) => c.id)).size).toBe(7)
    expect(dup.focus).toBe(dup.clips[5].id)
    dup.clips[5].destination!.angle = 0
    dup.clips[5].backdrop!.x = 1
    expect(a[3].destination!.angle).toBe(53)
    expect(a[3].backdrop!.x).toBe(0.5)
    expect(sameClips(organize(dup, { op: 'delete' }).clips, a)).toBe(true)
  })
  it('enforces the 60 plan cap atomically and always leaves an editable R6', () => {
    const state = base()
    while (state.clips.length < 59) state.clips.push(clip())
    expect(() => organize(state, { op: 'duplicate' })).toThrow('60')
    expect(state.clips).toHaveLength(59)
    state.selected = state.clips.map((c) => c.id)
    const empty = organize(state, { op: 'delete' })
    expect(empty.clips).toHaveLength(1)
    expect(empty.clips[0].torso).toBe('classic')
    expect(empty.clips[0].id).toBe(empty.focus)
    expect(state.selected).not.toContain(empty.focus)
    expect(empty.selected).toEqual([])
  })
  it('keeps copied titles editable without splitting emojis', () => {
    const state = base()
    state.clips[1].title = 'm'.repeat(35) + '🍊 🍊'
    const result = organize(state, { op: 'duplicate' })
    expect(result.clips[4].title).toBe('m'.repeat(35) + ' · copie')
  })
  it('times selected shots precisely and never animates a title', () => {
    const state = base()
    state.selected.push(state.clips[0].id)
    const adjusted = organize(state, {
      op: 'adjust',
      value: { duration: 1.7, pose: 'walk', transition: 'flash' },
    })
    expect(adjusted.clips[0].duration).toBe(1.7)
    expect(adjusted.clips[0].pose).toBe(state.clips[0].pose)
    expect(adjusted.clips[1]).toMatchObject({ duration: 1.7, pose: 'walk', transition: 'flash' })
    expect(adjusted.clips[2]).toBe(state.clips[2])
    expect(adjusted.clips[3].segment).toEqual(state.clips[3].segment)
    expect(timeline(adjusted.clips)[2].start).toBe(3.4)
    expect(timeline(adjusted.clips)[1].time).toBeCloseTo(2.55)
    expect(sameClips(adjusted.clips, state.clips)).toBe(false)
    for (const duration of [0, 0.49, 12.01, NaN])
      expect(() => organize(state, { op: 'adjust', value: { duration } })).toThrow()
  })
})
