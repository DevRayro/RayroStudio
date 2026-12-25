import type { Job, Product } from '../shared/model'
export const terminal = ['draft', 'ready', 'archived', 'cancelled', 'error']
export function runnable(all: Job[], lock?: string) {
  const active = all.filter((j) => !terminal.includes(j.step))
  // Finish all stages of a job before starting another copy from a newer place version.
  return (
    active.find((j) => j.id === lock) ||
    active.sort(
      (a, b) =>
        Number(!!b.task) - Number(!!a.task) ||
        a.next - b.next ||
        a.created - b.created ||
        (a.batch?.id || a.id).localeCompare(b.batch?.id || b.id) ||
        (a.batch?.index || 0) - (b.batch?.index || 0),
    )[0]
  )
}
export const matchingName = (a: string, b: string) =>
  a.trim().normalize('NFC').toLowerCase() === b.trim().normalize('NFC').toLowerCase()
export function candidate(job: Job, all: Job[], catalog: Product[]) {
  if (!job.readyAt || !job.autoArchive || job.step !== 'ready') return
  const blocked = all.some(
    (j) => j.id !== job.id && j.step === 'ready' && j.group === job.group && matchingName(j.name, job.name),
  )
  if (blocked) return
  const options = catalog.filter(
    (i) =>
      i.kind === 42 &&
      i.group === job.group &&
      matchingName(i.name, job.name) &&
      Date.parse(i.created || '') >= job.readyAt! &&
      !all.some((j) => j.marketId === i.id),
  )
  return options.length === 1 ? options[0] : undefined
}
export function archiveReady(j: Job, marketId: string, automatic: boolean, now: number) {
  j.awaitingReview = j.reviewId = undefined
  j.marketId = marketId
  j.automatic = automatic
  j.submittedAt = now
  j.step = 'archiving'
  j.next = now
  j.nextCheck = undefined
  j.started = undefined
  j.task = undefined
  j.stage = undefined
  j.reason = undefined
  j.tries = 0
}
export function waitForId(j: Job) {
  j.marketId = undefined
  j.automatic = undefined
  j.nextCheck = undefined
  j.task = undefined
  j.stage = undefined
  j.step = 'ready'
  j.reason = 'Roblox did not confirm the model and texture. Check the listing and link its ID manually.'
}
