import type { MaskBatch, StepTime } from '../shared/batches'
import type { Copy, Input } from './scratch'
import type { Job } from '../shared/model'
type RowData = {
  id: string
  name: string
  description: string
  identity: string
  texture?: string
  reuse: string
}
export type Plan = {
  id: string
  current: number
  review: boolean
  step: StepTime
  mode: 'draft' | 'now' | 'later'
  autoArchive: boolean
  date: string
  zone: string
  second: boolean
  automatic: string[]
  pending?: MaskBatch
}
export type SeriesDraft = Plan & { name: string; rows: RowData[] }
export type SavedSeries = Copy<SeriesDraft>
export function seriesNote(
  plan: Plan,
  current: (RowData & { blob: Blob })[],
): Input<SeriesDraft> | undefined {
  if (!current.length) return
  const rows = current.map(({ id, name, description, identity, reuse, texture }) => ({
    id,
    name,
    description,
    identity,
    reuse,
    texture,
  }))
  return {
    doc: { ...plan, automatic: plan.automatic.slice(), rows, name: rows[0].name || 'Série sans titre' },
    photos: current.map((r) => r.blob),
  }
}
export function batchReceipt(pending: MaskBatch, jobs: Job[]) {
  const members = jobs.filter((j) => j.batch?.id === pending.id && j.profile === pending.profile)
  if (!members.length) return
  members.sort((a, b) => a.batch!.index - b.batch!.index)
  if (members.length !== pending.items.length || members.some((j, i) => j.id !== pending.items[i].id))
    throw Error('Une autre série porte cet identifiant. Vérifie la file avant de continuer.')
  return members
}
export function describeSeries(s: SeriesDraft) {
  const count = s.rows.length
  const label = s.pending ? 'Envoi à vérifier' : s.review ? 'Vérification' : 'Saisie en cours'
  return label + ' · ' + count + (count > 1 ? ' masques' : ' masque')
}
