import { outfit, type Clip } from './film'

export type Board = { clips: Clip[]; selected: string[]; focus: string }
export type Adjustment = {
  duration?: number
  transition?: Clip['transition']
  pose?: Clip['pose']
}
type Operation =
  | { op: 'move'; before?: string }
  | { op: 'delete' | 'reverse' | 'duplicate' }
  | { op: 'adjust'; value: Adjustment }

export function selection(state: Board) {
  const ids = new Set(state.selected)
  return state.clips.filter((c) => ids.has(c.id))
}
export function organize(state: Board, action: Operation): Board {
  const chosen = selection(state)
  if (!chosen.length) throw Error('Select at least one plan.')
  const ids = new Set(chosen.map((c) => c.id))
  const free = state.clips.filter((c) => !ids.has(c.id))
  const first = chosen[0].id
  const focus = ids.has(state.focus) ? state.focus : first
  switch (action.op) {
    case 'move': {
      const i = action.before === undefined ? free.length : free.findIndex((c) => c.id === action.before)
      if (i < 0) throw Error('Choose a position outside the selection.')
      free.splice(i, 0, ...chosen)
      return { clips: free, selected: [...ids], focus }
    }
    case 'reverse': {
      const reversed = [...chosen].reverse()
      let at = 0
      const clips = state.clips.map((c) => (ids.has(c.id) ? reversed[at++] : c))
      return { clips, selected: reversed.map((c) => c.id), focus }
    }
    case 'duplicate': {
      if (state.clips.length + chosen.length > 60)
        throw Error('The project may contain a maximum of 60 shots.')
      const copies = chosen.map((c) => {
        const copy = JSON.parse(JSON.stringify(c)) as Clip
        copy.id = crypto.randomUUID()
        copy.title =
          c.title
            .slice(0, 36)
            .replace(/[\ud800-\udbff]$/, '')
            .trimEnd() + ' · copy'
        return copy
      })
      const index = state.clips.indexOf(chosen.at(-1)!) + 1
      const clips = [...state.clips]
      clips.splice(index, 0, ...copies)
      return {
        clips,
        selected: copies.map((c) => c.id),
        focus: copies[chosen.findIndex((c) => c.id === focus)].id,
      }
    }
    case 'delete': {
      if (!free.length) free.push(outfit())
      const i = state.clips.indexOf(chosen[0])
      const next = free[Math.min(i, free.length - 1)]
      return { clips: free, selected: [], focus: next.id }
    }
    case 'adjust': {
      const { duration, transition, pose } = action.value
      if (duration !== undefined && (!Number.isFinite(duration) || duration < 0.5 || duration > 12))
        throw Error('The duration shall be between 0.5 and 12 seconds.')
      const clips = state.clips.map((c) => {
        if (!ids.has(c.id)) return c
        const next = { ...c }
        if (duration !== undefined) next.duration = +duration.toFixed(1)
        if (transition) next.transition = transition
        if (pose && !next.card) {
          if (pose === 'spin') next.turns = 0
          else if (next.pose === 'spin') next.turns = 1
          next.pose = pose
        }
        return next
      })
      return { clips, selected: [...ids], focus }
    }
  }
}
export function sameClips(a: Clip[], b: Clip[]) {
  return (
    a.length === b.length &&
    a.every(
      (c, i) =>
        c === b[i] ||
        (c.id === b[i].id &&
          c.duration === b[i].duration &&
          c.pose === b[i].pose &&
          c.turns === b[i].turns &&
          c.transition === b[i].transition),
    )
  )
}
export function timeline(clips: Clip[]) {
  let at = 0
  return clips.map((c, index) => {
    const start = at
    at += c.duration
    return { c, index, start, time: start + c.duration / 2 }
  })
}
