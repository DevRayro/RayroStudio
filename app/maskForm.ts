import type { Copy, Input } from './scratch'

export type Submission = {
  openStudio?: true
  autoSale?: import('../shared/release').UseAutoSale
  sale?: import('../shared/release').SaleIntent
  id: string
  action: 'create' | 'edit'
  expectedRevision?: number
  change?: string
  place: string
  universe: string
  name: string
  description: string
  draft: boolean
  autoArchive: boolean
  due?: number
  texture?: string
  geometry?: string
  mesh: string
  image: string
}

type Prior = { data?: Blob; filename: string; texture: string; imageId: string }
export type FormState = {
  // Save the suggested terms only. Resuming a form never grants publishing authority.
  saleDraft?: {
    immediate?: boolean
    date: string
    zone: string
    second: boolean
    price: number | ''
    regional: boolean
  }
  name: string
  description: string
  autoName: string
  texture: string
  image: string
  blob?: Blob
  filename: string
  preferred?: string
  prior?: Prior
  model?: ArrayBuffer
  meshname: string
  mesh: string
  details: boolean
  archive: boolean
  schedule: boolean
  date: string
  zone: string
  second: boolean
}
export type MaskDraft = Omit<FormState, 'blob' | 'prior' | 'model'> & {
  prior?: Omit<Prior, 'data'>
  pending?: Submission
  edit?: { id: string; revision: number }
}
export function filled(s: FormState) {
  return !!(s.name.trim() || s.description.trim() || s.blob || s.texture || s.image || s.model || s.mesh)
}
export function packMask(
  s: FormState,
  pending?: Submission,
  edit?: MaskDraft['edit'],
): Input<MaskDraft> | undefined {
  if (!pending && !filled(s)) return
  const { blob, model, prior, ...fields } = s
  const empty = new ArrayBuffer(0)
  return {
    doc: {
      ...fields,
      prior: prior && { filename: prior.filename, texture: prior.texture, imageId: prior.imageId },
      pending,
      edit,
    },
    parts: [blob || empty, model || empty, prior?.data || empty],
  }
}
export function restoreMask(note: Copy<MaskDraft>): FormState {
  const { prior, pending, edit, ...fields } = note.doc
  const [image, shape, original] = note.parts
  if (note.parts.length !== 3) throw Error('Incomplete mask copy.')
  const png = (data: ArrayBuffer) => (data.byteLength ? new Blob([data], { type: 'image/png' }) : undefined)
  return {
    ...fields,
    blob: png(image),
    model: shape.byteLength ? shape : undefined,
    prior: prior && { ...prior, data: png(original) },
  }
}

export function sameForm(a: FormState, b: FormState) {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.texture === b.texture &&
    a.image === b.image &&
    a.blob === b.blob &&
    a.model === b.model &&
    a.mesh === b.mesh &&
    a.archive === b.archive &&
    a.preferred === b.preferred &&
    JSON.stringify(a.saleDraft) === JSON.stringify(b.saleDraft) &&
    a.schedule === b.schedule &&
    (!a.schedule || (a.date === b.date && a.zone === b.zone && a.second === b.second))
  )
}
