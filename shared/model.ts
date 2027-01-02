export const JAPAN = '138785748'
export const PLACE = '78403332501124'
export const UNIVERSE = '9824053529'
export const MESH = '140564478967458'
export const TEMPLATE = '129775168860736'
export const MAX_STUDIO_MASKS = 6
export const isId = (v: unknown): v is string & { readonly __id: unique symbol } =>
  typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(+v)
export function robloxId(
  input: string,
  segments = 'catalog|library|asset|store/asset|marketplace/asset|communities|groups',
) {
  const value = input.trim()
  if (isId(value)) return value
  if (value.startsWith('rbxassetid://')) {
    const id = value.slice('rbxassetid://'.length)
    return isId(id) ? id : ''
  }
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !/(^|\.)roblox\.com$/i.test(url.hostname)
    )
      return ''
    const id =
      url.pathname.match(new RegExp('/(?:' + segments + ')/([0-9]+)(?:/|$)', 'i'))?.[1] ||
      (segments.split('|').includes('asset') && /^\/(?:[A-Za-z-]+\/)?asset\/?$/i.test(url.pathname)
        ? url.searchParams.get('id')
        : null)
    if (isId(id)) return id
  } catch {}
  return ''
}
export type Credential = 'assets' | 'catalog' | 'place' | 'market' | 'sales' | 'mesh'
export type Profile = {
  videoConnected?: boolean
  settingsVersion?: number
  timeZone?: string
  id: string
  name: string
  group: string
  groupName: string
  icon: string
  members: number
  place: string
  universe: string
  keys: Record<Credential, boolean>
  syncAt?: number
  syncState?: string
  syncAuto?: boolean
}
export type Mask = { name: string; id: string; texture: string }
export type Product = {
  id: string
  name: string
  price: number | null
  favorites?: number
  image: string
  kind: number
  creator?: string
  created?: string
  group?: string
  collectible?: string
  onSale?: boolean
}
export type Origin = 'Marketplace' | 'Site Roblox' | 'Jeu' | 'Autre'
// These source values are part of the original persisted sales format.
export function originLabel(value: string) {
  return value === 'Jeu'
    ? 'In experience'
    : value === 'Site Roblox'
      ? 'Roblox website'
      : value === 'Autre'
        ? 'Unspecified'
        : value
}
export type Sale = {
  linked?: boolean
  id: string
  at: number
  buyer: string
  item: string
  name: string
  kind: string
  source: Origin
  location: string
  game: string
  net: number
  price: number | null
  status: 'held' | 'released' | 'cancelled' | 'other'
}
export type Game = {
  name: string
  place: string
  universe: string
  image: string
  unavailable?: 'title' | 'place'
}
export type Step =
  | 'draft'
  | 'scheduled'
  | 'checking'
  | 'upload'
  | 'texture'
  | 'mesh'
  | 'assemble'
  | 'verifying'
  | 'withdrawing'
  | 'ready'
  | 'archiving'
  | 'archived'
  | 'error'
  | 'cancelled'
export type WriteStage = 'assemble' | 'archiving' | 'withdrawing'
export type JobMilestone = {
  edited?: boolean
  at: number
  step: Step
  try?: number
  next?: number
  due?: number
  uncertain?: boolean
  version?: string
}
export type Job = {
  // Read-only hint for the device viewing the queue.
  studio?: 'queued' | 'preparing' | 'open' | 'other'
  sale?: import('./release').SalePlan
  revision?: number
  editedAt?: number
  history?: JobMilestone[]
  saving?: WriteStage
  uncertain?: boolean
  batch?: { id: string; index: number; count: number }
  inspection?: Inspection
  id: string
  name: string
  description: string
  group: string
  profile: string
  place: string
  universe: string
  created: number
  due: number
  step: Step
  texture?: string
  image?: string
  imageCreated?: boolean
  geometry?: string
  mesh?: string
  op?: string
  task?: string
  version?: string
  reason?: string
  started?: number
  tries?: number
  next: number
  marketId?: string
  archiveZ?: number
  stage?: 'checking' | 'mesh' | 'assemble' | 'archiving' | 'withdrawing' | 'verifying'
  verifyAfter?: WriteStage
  readbacks?: number
  verifiedVersion?: string
  withdrew?: boolean
  resume?: Step
  autoArchive?: boolean
  automatic?: boolean
  nextCheck?: number
  matchAttempts?: number
  awaitingReview?: boolean
  reviewId?: string
  readyAt?: number
  unsafeRetry?: boolean
  submittedAt?: number
}
export function editableJob(job: Job, now = Date.now()) {
  return (
    (job.step === 'draft' || (job.step === 'scheduled' && job.due > now)) &&
    !job.started &&
    !job.task &&
    !job.op &&
    !job.stage &&
    !job.saving &&
    !job.verifiedVersion &&
    !job.marketId
  )
}
// Earlier verified jobs predate the imageCreated flag. Never associate a recovery
// ID supplied by hand with a PNG we have not seen Roblox accept.
export function acceptedPNG(j: Job, profile: string) {
  return (
    j.profile === profile &&
    j.group === profile &&
    !!j.texture &&
    isId(j.image) &&
    (j.imageCreated === true || (j.imageCreated === undefined && !!j.verifiedVersion))
  )
}
export function storedTexture(jobs: Job[], profile: string, image: string) {
  if (!isId(image)) return
  return jobs.find((j) => j.image === image && acceptedPNG(j, profile))?.texture
}
export type DocumentItem = { id: string; name: string; modified: number; version: number; data: any }
export type Inspection = {
  validator?: 'check' | 'passed' | 'unsupported' | 'timeout'
  hints?: string[]
  bytes?: number
  fileError?: string
  camera?: number[]
}
export const today = () => new Date().toISOString().slice(0, 10)
