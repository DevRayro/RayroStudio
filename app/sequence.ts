import { card, clip, outfit, type Clip, type EditItem, type Film } from './film'

export type MaskShot = {
  source: 'collection' | 'workshop'
  jobId?: string
  item: EditItem
}

export type SequenceOptions = {
  duration: number
  transition: Clip['transition']
  focus: Clip['focus']
  names: boolean
  prices: boolean
  intro: boolean
  outro: boolean
  replace: boolean
}
export function blankOutfit(c: Clip) {
  return [clip(), outfit()].some((clean) => JSON.stringify({ ...c, id: clean.id }) === JSON.stringify(clean))
}

export function remainingShots(film: Film, settings: Pick<SequenceOptions, 'intro' | 'outro' | 'replace'>) {
  return 60 - film.clips.length + +settings.replace - +settings.intro - +settings.outro
}

export function makeSequence(
  film: Film,
  at: number,
  picks: MaskShot[],
  settings: SequenceOptions,
  group: { groupName: string; icon: string },
) {
  const { duration, transition, focus, names, prices, intro, outro, replace } = settings
  const base = film.clips[at]
  if (!base || (base.card && replace)) throw Error('Select the outfit to use.')
  if (!picks.length || picks.length > remainingShots(film, settings))
    throw Error('Edit can contain up to 60 shots.')
  if (!Number.isFinite(duration) || duration < 0.5 || duration > 12)
    throw Error('Choose a duration of 0.5 to 12 seconds.')
  const source = base.card ? film.clips.find((c) => !c.card) || clip() : base
  const next = picks.map(({ item }) => {
    if (item.mode !== 'mask' || (!item.texture && !item.privateFile))
      throw Error('The texture of ' + item.name + ' is unavailable.')
    const c: Clip = JSON.parse(JSON.stringify(source))
    c.items = c.items.filter((x) => x.id !== item.id && x.mode !== 'mask' && x.mode !== 'poster')
    if (c.items.length >= 24) throw Error('Remove an object from the outfit to make room for the mask.')
    c.items.push({ ...item })
    delete c.face
    delete c.code
    delete c.price
    delete c.picture
    delete c.subtitle
    c.id = crypto.randomUUID()
    c.title = Array.from(item.name).slice(0, 44).join('')
    c.text = names ? Array.from(item.name).slice(0, 95).join('') : ''
    c.textPos = 'bottom'
    c.showPrice = prices && item.price != null && Number.isSafeInteger(item.price) && item.price >= 0
    // Each price belongs to the advertised mask alone, regardless of the rest of the outfit.
    if (c.showPrice) c.price = item.price!
    c.duration = duration
    c.focus = focus
    c.zoom = source.focus === focus ? source.zoom : 1
    c.transition = transition
    return c
  })
  if (intro) next.unshift({ ...card('intro', group.groupName, group.icon), subtitle: 'Mask collection' })
  if (outro) next.push(card('outro', group.groupName, group.icon))
  const start = replace || base.card === 'outro' ? at : at + 1
  const clips = film.clips.slice()
  clips.splice(start, +replace, ...next)
  return { clips, start }
}
