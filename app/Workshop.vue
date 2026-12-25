<script setup lang="ts">
import ScheduleField from './ScheduleField.vue'
import LocalNotes from './LocalNotes.vue'
import { useLocalCopies } from './localCopies'
import { describeSeries, type SeriesDraft, type SavedSeries } from './seriesDraft'
import type { Copy as LocalCopy } from './scratch'
import {
  packMask,
  restoreMask,
  sameForm,
  filled,
  type FormState,
  type MaskDraft,
  type Submission,
} from './maskForm'
import { prepareOn } from './planning'
import { deviceZone, localInput, occurrences, zoneStamp } from '../shared/time'

import {
  computed,
  ref,
  shallowRef,
  nextTick,
  onMounted,
  onUnmounted,
  onActivated,
  onDeactivated,
  watch,
} from 'vue'
import {
  Clapperboard,
  Clock,
  Box,
  Send,
  CalendarClock,
  CloudUpload,
  LoaderCircle,
  ArrowUpRight,
  Copy,
  Check,
  Archive,
  Images,
  Settings2,
  Plus,
  ChevronRight,
  RotateCcw,
  FileBox,
  RefreshCw,
  X,
  ArrowRight,
  Store,
  ImagePlus,
  Trash2,
  Pencil,
  Eye,
  Monitor,
  Play,
  Bell,
  SlidersHorizontal,
  Grid3X3,
} from '@lucide/vue'
import { robloxId, MESH, storedTexture, type Step, type Job, type Mask, type Product } from '../shared/model'
import {
  api,
  profile,
  masks,
  template,
  file,
  textureUrl,
  fileUrl,
  jobThumbnail as thumb,
  showProfile,
  configureKey,
  returnToStudio,
  notify,
  stamp,
  catalog,
  editDesign,
  sharedMedia,
  pendingAlert,
  openAlerts,
} from './state'
import { parseModel, png } from './mesh'
import Viewer from './Viewer.vue'
import TextureFit from './TextureFit.vue'
import { appointment, nameFromTexture } from '../shared/batches'
import AccessoryFile from './AccessoryFile.vue'
import RemoteStudio from './RemoteStudio.vue'
import BatchMasks from './BatchMasks.vue'
import QueueTools from './QueueTools.vue'
import JobHistory from './JobHistory.vue'
import { initialQueue, selectJobs, archived } from './queue'
import { JAPAN, MAX_STUDIO_MASKS, editableJob, type Profile } from '../shared/model'
import AutoSaleDialog from './AutoSaleDialog.vue'
import { desktop } from './studioStatus'
import { saleLabel, releaseWindow, type AutoSale, type SaleIntent } from '../shared/release'
import Marketplace from './Marketplace.vue'
import Modal from './Modal.vue'

import ReuseTexture from './ReuseTexture.vue'
import { knownImages, identity, equivalents } from './textureMatch'
import type { KnownImage } from '../shared/textureKey'

const group = profile.value
const groupZone = computed(() => group.timeZone || deviceZone())
const zone = ref(groupZone.value),
  targetZone = ref(groupZone.value)
const second = ref(false),
  targetSecond = ref(false)
watch(groupZone, (value) => {
  if (editing.value) return
  zone.value = value
  second.value = false
})
const bulk = shallowRef<File[]>()
const seriesCopies = useLocalCopies<SeriesDraft>(group.id, 'serie')
const { notes: seriesNotes, corrupt: seriesCorrupt } = seriesCopies
const resuming = shallowRef<SavedSeries>()
function openSeries(note: SavedSeries) {
  if (busy.value || bulk.value || editing.value || pending.value) return
  recoverVisible.value = false
  resuming.value = note
  bulk.value = []
}
function closeSeries() {
  resuming.value = undefined
  bulk.value = undefined
}
function chooseTextures(files?: FileList | File[] | null) {
  drag.value = false
  if (!files?.length || busy.value) return
  if (files.length === 1) void useFile(files[0])
  else if (editing.value) notify('Choose a single texture to modify this mask.')
  else bulk.value = Array.from(files)
}
async function batchReady(added: Job[], received = false, openStudio = false) {
  closeSeries()
  jobs.value = [...added, ...jobs.value.filter((x) => !added.some((y) => y.id === x.id))]
  focusBatch(added[0].batch?.id)
  if (received && added.some(archived)) filters.value.past = true
  view.value = 'jobs'
  if (!received && openStudio) waitForStudio(added)
  void refreshAccess()
  windowTop()
  const many = added.length > 1
  notify(
    received
      ? 'Series already received. No new preparation.'
      : added[0].step === 'draft'
        ? many
          ? added.length + ' recorded drafts.'
          : 'Draft recorded.'
        : many
          ? added.length + ' masks in the queue.'
          : 'Mask in the queue.',
  )
  await refresh()
}
const desktopItem = ref('')
const immediateStudio = ref(false)
const moreMasks = ref<string[]>([])
const launchingFor = shallowRef<{ ids: string[]; until: number }>()
const studioAvailable = ref(false)
const studioAlerts = ref(false)
const launchBefore = ref(0)
const studioMinutes = ref(24)
const openWhenReady = ref(true)
const rule = shallowRef<AutoSale | null>(null)
const ruleLoading = ref(true)
const autoDialog = ref(false)
const useRule = ref(true)
const saleLater = ref(false)
const allowLateSale = ref(false)
watch(saleLater, () => {
  allowLateSale.value = false
})
const custom = ref(false)
let accessRevision = 0
function savedRule(value: AutoSale | null, updated?: Profile) {
  ++accessRevision
  if (updated?.id === group.id) Object.assign(group, updated)
  rule.value = value
  ruleLoading.value = false
  useRule.value = true
  resetSale()
  autoDialog.value = false
  if (view.value === 'jobs' || !fastBar.value || !matchMedia('(max-width:760px)').matches)
    notify(value ? 'Auto-sale enabled on this device.' : 'Auto-sale turned off. Preparations continue.')
}
async function refreshAccess() {
  const request = ++accessRevision
  if (group.id === JAPAN && group.keys.place) {
    void desktop(group.id)
      .then((s) => {
        if (request === accessRevision) {
          studioAvailable.value = !!(s.supported && s.remaining > 0 && s.phase === 'off')
          studioAlerts.value = !!s.launchAlerts
          launchBefore.value = s.launchBefore || 0
          studioMinutes.value = s.minutes
        }
      })
      .catch(() => {
        if (request === accessRevision) studioAvailable.value = false
      })
  }
  try {
    const value = await api<{ rule: AutoSale | null }>('auto-sale', undefined, group.id)
    if (request === accessRevision) rule.value = value.rule
  } catch {
    if (request === accessRevision) rule.value = null
  } finally {
    if (request === accessRevision) ruleLoading.value = false
  }
}
watch(
  () => group.settingsVersion,
  () => void refreshAccess(),
)
watch(showProfile, (open) => {
  if (!open && live) void refreshAccess()
})
function waitForStudio(added: Job[]) {
  if (
    !live ||
    document.hidden ||
    !added.length ||
    added.length > MAX_STUDIO_MASKS ||
    added.some((j) => j.profile !== group.id || j.step === 'draft' || j.due > Date.now() + 15000)
  )
    return
  launchingFor.value = { ids: added.map((j) => j.id), until: Date.now() + 15 * 60000 }
}
function continueToStudio(data: Job[]) {
  const waiting = launchingFor.value
  if (!waiting) return
  const items = waiting.ids.map((id) => data.find((j) => j.id === id && j.profile === group.id))
  if (
    !live ||
    document.hidden ||
    waiting.until <= Date.now() ||
    view.value !== 'jobs' ||
    desktopItem.value ||
    returnToStudio.value ||
    document.querySelector('dialog[open]') ||
    items.some(
      (j) =>
        !j ||
        j.marketId ||
        j.awaitingReview ||
        ['draft', 'archiving', 'archived', 'cancelled', 'error', 'withdrawing'].includes(j.step),
    )
  ) {
    launchingFor.value = undefined
    return
  }
  if (items.every((j) => j?.studio === 'queued')) return
  launchingFor.value = undefined
  // Only attach to a session that the server has already started. This view
  // must never initiate a second session after a lost response.
  if (items.every((j) => j?.studio === 'preparing' || j?.studio === 'open')) {
    immediateStudio.value = false
    desktopItem.value = waiting.ids[0]
  }
}
const stoppingPlan = ref(false)
async function cancelLaunch(item: string) {
  if (stoppingPlan.value) return
  stoppingPlan.value = true
  try {
    await desktop(group.id, { action: 'cancelPlan', item })
    launchingFor.value = undefined
    notify('Studio launch cancelled. Preparation continues in the cloud.')
  } catch (e) {
    notify(e)
  } finally {
    stoppingPlan.value = false
    await refresh()
    void refreshAccess()
  }
}
function resumeDesktop() {
  launchingFor.value = undefined
  immediateStudio.value = false
  desktopItem.value = 'template'
}
function startSingle(id: string, others: string[] = []) {
  launchingFor.value = undefined
  moreMasks.value = others
  immediateStudio.value = true
  desktopItem.value = id
}
function hideStudio() {
  moreMasks.value = []
  void refreshAccess()
  void refresh()
  immediateStudio.value = false
  desktopItem.value = ''
}
const texturePicker = ref<HTMLInputElement>()
const previewCard = ref<HTMLElement>()
function backToJobs() {
  hideStudio()
  view.value = 'jobs'
  void refresh()
}
const autoArchive = ref(true),
  marketVisible = ref(false),
  marketTarget = ref<Job>()
const name = ref(''),
  description = ref(''),
  schedule = ref(false),
  date = ref(localInput(Date.now() + 3600000, zone.value))
const planEnabled = ref(false),
  autoSale = ref(false),
  regionalSale = ref(true)
const saleDate = ref(localInput(Date.now() + 86400000, zone.value)),
  saleZone = ref(zone.value),
  saleSecond = ref(false)
const salePrice = ref<number | ''>(''),
  saleFee = ref<number | ''>(''),
  payer = ref(''),
  saleConsent = ref(false)
// This secret is kept out of the local recovery copy and project metadata.
const ownerCode = ref('')
function resetSale() {
  saleLater.value = false
  planEnabled.value = autoSale.value = saleConsent.value = false
  payer.value = ownerCode.value = ''
  salePrice.value = saleFee.value = ''
  saleZone.value = groupZone.value
  saleSecond.value = false
  saleDate.value = localInput(Date.now() + 86400000, saleZone.value)
}
function previewSource() {
  return [blob.value, texture.value, model.value, imageId.value, meshId.value]
}
function suggestSaleTime() {
  if ((!planEnabled.value && !withRule.value) || salePrice.value !== '' || autoSale.value) return
  const when = schedule.value ? occurrences(date.value, zone.value)[second.value ? 1 : 0] : Date.now()
  saleZone.value = zone.value
  saleSecond.value = false
  if (when)
    saleDate.value = localInput(
      Math.min(Date.now() + releaseWindow - 120000, when + 86400000),
      saleZone.value,
    )
}
function saleTime(due?: number) {
  if (!saleLater.value) return null
  const start = appointment(saleDate.value, saleZone.value, saleSecond.value)
  if (!start || start <= Math.max(Date.now(), due || 0) + 60000 || start >= Date.now() + releaseWindow)
    throw Error('Choose a sale time at least a minute after preparation and within 30 days.')
  return start
}
function saleRequest(due?: number): SaleIntent {
  const start = saleTime(due)
  if (!salePrice.value || !Number.isSafeInteger(salePrice.value) || salePrice.value < 1)
    throw Error('Enter a whole sale price in Robux.')
  const plan: SaleIntent = { start, price: salePrice.value, regional: regionalSale.value }
  if (autoSale.value) {
    const user = robloxId(payer.value, 'users')
    if (!user || saleFee.value === '' || !Number.isSafeInteger(saleFee.value) || saleFee.value < 0)
      throw Error('Check the payer and exact publishing fee.')
    if (!saleConsent.value || !ownerCode.value)
      throw Error('Confirm the exact sale and enter your Rayro owner code.')
    plan.authorization = { payer: user, fee: saleFee.value }
  }
  return plan
}
async function checkListing(job: Job) {
  try {
    await api('jobs', { action: 'checkListing', id: job.id }, group.id)
    await refresh()
    notify('Looking for the submitted accessory on Roblox.')
  } catch (error) {
    notify(error)
  }
}
async function stopSale(job: Job) {
  try {
    await api('jobs', { action: 'stopSale', id: job.id, expectedRevision: job.revision }, group.id)
    await refresh()
    notify('Automatic publication stopped. The prepared copy is unchanged.')
  } catch (error) {
    notify(error)
  }
}
const blob = shallowRef<Blob>(),
  preview = ref(''),
  filename = ref(''),
  texture = ref(''),
  imageId = ref('')
const model = shallowRef<ArrayBuffer>(),
  meshname = ref(''),
  meshId = ref('')
const showOptions = ref(false),
  busy = ref(false),
  drag = ref(false),
  jobs = ref<Job[]>([]),
  showLibrary = ref(false),
  search = ref('')
const view = ref('new'),
  action = ref(''),
  target = ref<Job>(),
  err = ref(''),
  historyBusy = ref(false)
const itemId = ref(''),
  verified = ref<Product>(),
  targetDate = ref(''),
  recover = ref(''),
  confirm = ref(false)
const remoteTexture = ref(''),
  actualImage = ref(''),
  remoteModel = shallowRef<ArrayBuffer>()
const loadingTexture = ref(false),
  loadingMesh = ref(false),
  imageError = ref(''),
  meshError = ref('')
const checking = computed(() => loadingTexture.value || loadingMesh.value)
const previewError = computed(() => imageError.value || meshError.value)
const fitVisible = ref(false)
const priorTexture = shallowRef<{ data?: Blob; filename: string; texture: string; imageId: string }>()
const hasTexture = computed(() => !!(blob.value || texture.value || actualImage.value))
const stableSrc = computed(
  () => preview.value || remoteTexture.value || textureUrl(texture.value || template.value),
)
const matches = shallowRef<KnownImage[]>([])
const preferredImage = ref('')
type ActiveEdit = { job: Job; original?: Blob; shape?: ArrayBuffer; restore: () => void }
const editing = shallowRef<ActiveEdit>()
const editConflict = ref('')
const outdated = computed(() => {
  const src = editing.value?.job
  const current = src && jobs.value.find((j) => j.id === src.id)
  return !!(src && (!current || current.revision !== src.revision || !editableJob(current)))
})
const finding = ref(false)
const reuseImage = computed(() => matches.value.find((item) => item.image === preferredImage.value)?.image)
watch(
  blob,
  async (file, _, cleanup) => {
    let cancelled = false
    cleanup(() => {
      cancelled = true
    })
    matches.value = []
    preferredImage.value = ''
    finding.value = !!file
    if (!file) return
    try {
      const [images, key] = await Promise.all([knownImages(group.id), identity(file)])
      if (cancelled) return
      const list = await equivalents(file, key, images)
      if (!cancelled) matches.value = list
    } catch {
      /* A failure to find an earlier file must not block a new one. */
    } finally {
      if (!cancelled) finding.value = false
    }
  },
  { flush: 'sync' },
)
const available = computed(
  () =>
    !!(
      group.keys.place &&
      (!model.value || group.keys.mesh) &&
      (group.keys.assets || reuseImage.value || texture.value || actualImage.value)
    ),
)
watch(
  [
    planEnabled,
    autoSale,
    salePrice,
    saleFee,
    payer,
    saleDate,
    saleLater,
    saleSecond,
    saleZone,
    regionalSale,
    description,
    name,
    autoArchive,
    previewSource,
    zone,
    second,
    preferredImage,
    schedule,
    date,
  ],
  () => {
    saleConsent.value = false
    ownerCode.value = ''
  },
  { flush: 'sync' },
)
const eligibleRule = computed(
  () => !!(rule.value?.remaining && !editing.value && autoArchive.value && !model.value && !meshId.value),
)
const withRule = computed(() => eligibleRule.value && useRule.value && !planEnabled.value)
const beyondSession = computed(
  () =>
    schedule.value &&
    launchBefore.value > 0 &&
    occurrences(date.value, zone.value)[second.value ? 1 : 0] >= launchBefore.value,
)
const launchChoice = computed(
  () => studioAvailable.value && !editing.value && !returnToStudio.value && !beyondSession.value,
)
const directLaunch = computed(() => launchChoice.value && openWhenReady.value)
const fastBar = computed(
  () =>
    !!(
      hasTexture.value &&
      !editing.value &&
      !schedule.value &&
      available.value &&
      !custom.value &&
      !saleLater.value &&
      !planEnabled.value &&
      !pending.value &&
      !showOptions.value
    ),
)
const primaryText = computed(() =>
  schedule.value
    ? directLaunch.value
      ? 'Schedule with Studio'
      : 'Schedule'
    : directLaunch.value
      ? 'Prepare & open Studio'
      : 'Prepare in UGC',
)
const ready = computed(
  () =>
    !!name.value.trim() &&
    !!(blob.value || texture.value || actualImage.value) &&
    !busy.value &&
    !checking.value &&
    !previewError.value,
)
watch(
  imageId,
  (raw, _, cleanup) => {
    let cancelled = false,
      objectURL = ''
    actualImage.value = remoteTexture.value = imageError.value = ''
    loadingTexture.value = false
    if (!raw) return
    const id = robloxId(raw)
    if (!id) {
      imageError.value = 'Invalid image link or ID.'
      return
    }
    const stored = storedTexture(jobs.value, group.id, id)
    if (stored) {
      actualImage.value = id
      remoteTexture.value = fileUrl(stored)
      return
    }
    const installed = masks.value.find((m) => m.id === id || m.texture === id)
    if (installed || id === template.value) {
      actualImage.value = installed?.texture || id
      remoteTexture.value = textureUrl(actualImage.value)
      return
    }
    loadingTexture.value = true
    const start = window.setTimeout(async () => {
      try {
        const { resolveTexture } = await import('./asset-preview')
        const data = await resolveTexture(id)
        objectURL = data.src
        if (cancelled) {
          URL.revokeObjectURL(objectURL)
          return
        }
        remoteTexture.value = data.src
        actualImage.value = data.id
      } catch (e) {
        if (!cancelled) imageError.value = (e as Error).message
      } finally {
        if (!cancelled) loadingTexture.value = false
      }
    }, 350)
    cleanup(() => {
      cancelled = true
      clearTimeout(start)
      if (objectURL) URL.revokeObjectURL(objectURL)
    })
  },
  { flush: 'sync' },
)
watch(
  meshId,
  (raw, _, cleanup) => {
    let cancelled = false
    remoteModel.value = undefined
    loadingMesh.value = false
    meshError.value = ''
    if (!raw) return
    const id = robloxId(raw)
    if (!id) {
      meshError.value = 'Link or invalid mesh ID.'
      return
    }
    if (id === MESH) return
    loadingMesh.value = true
    const start = window.setTimeout(async () => {
      try {
        const { resolveGeometry } = await import('./asset-preview')
        const shape = await resolveGeometry(id, true)
        if (!cancelled) remoteModel.value = shape
      } catch (e) {
        if (!cancelled) meshError.value = (e as Error).message
      } finally {
        if (!cancelled) loadingMesh.value = false
      }
    }, 350)
    cleanup(() => {
      cancelled = true
      clearTimeout(start)
    })
  },
  { flush: 'sync' },
)
const list = computed(() =>
  masks.value.filter((x) => x.name.toLowerCase().includes(search.value.toLowerCase())),
)
const filters = ref(initialQueue())
const queue = computed(() => selectJobs(jobs.value, filters.value))
const readyGroup = computed(() => {
  if (!studioAvailable.value || launchingFor.value || returnToStudio.value || desktopItem.value) return []
  const selected: Job[] = []
  for (const j of queue.value.results) {
    if (
      j.step !== 'ready' ||
      j.studio ||
      !j.verifiedVersion ||
      !j.inspection?.bytes ||
      j.marketId ||
      j.awaitingReview ||
      !j.image ||
      j.profile !== group.id ||
      j.place !== group.place ||
      j.universe !== group.universe ||
      selected.some((x) => x.image === j.image && (x.mesh || MESH) === (j.mesh || MESH))
    )
      continue
    selected.push(j)
    if (selected.length === MAX_STUDIO_MASKS) break
  }
  return selected
})
function openReadyGroup() {
  const [first, ...rest] = readyGroup.value
  if (first)
    startSingle(
      first.id,
      rest.map((j) => j.id),
    )
}
const limit = ref(18)
const visible = computed(() => queue.value.results.slice(0, limit.value))
const ongoing = computed(() => jobs.value.filter((x) => !archived(x)).length)
watch(filters, () => (limit.value = 18), { deep: true })
watch(
  () => filters.value.past,
  (past) => {
    if (!past && ['cancelled', 'archived'].includes(filters.value.state)) filters.value.state = 'all'
  },
)
function windowTop() {
  window.scrollTo({ top: 0, behavior: 'instant' })
}
function focusBatch(id = '') {
  filters.value = { ...initialQueue(), batch: id, past: id ? filters.value.past : false }
}
async function planned(revised: Job[]) {
  const changes = new Map(revised.map((j) => [j.id, j]))
  jobs.value = jobs.value.map((j) => changes.get(j.id) || j)
  notify('Schedule of the updated series.')
  await refresh()
}
const states: Record<Step, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  checking: 'Model verification',
  upload: 'Sending image',
  texture: 'Image processing',
  mesh: 'Sending mesh',
  assemble: 'Copy to UGC',
  verifying: 'Verifying the saved mask',
  withdrawing: 'Withdrawal of copy',
  ready: 'Submit in Studio',
  archiving: 'Archiving in progress',
  archived: 'Archived',
  error: 'Needs review',
  cancelled: 'Cancelled',
}
let timer = 0,
  live = true,
  readRevision = 0,
  refreshedAt = 0
function resumeQueue() {
  if (document.hidden) {
    interruption++
    launchingFor.value = undefined
  }
  if (live && !document.hidden && !historyBusy.value && Date.now() - refreshedAt > 3000) void refresh()
}
watch(view, (v) => {
  if (v === 'jobs') resumeQueue()
  else launchingFor.value = undefined
})
async function refresh() {
  const revision = ++readRevision
  historyBusy.value = true
  try {
    const data = await api<Job[]>('jobs', undefined, group.id)
    if (revision === readRevision) {
      jobs.value = data
      continueToStudio(data)
      refreshedAt = Date.now()
    }
  } catch (e) {
    if (revision === readRevision) notify(e)
  } finally {
    if (revision === readRevision) historyBusy.value = false
  }
}
function sharedTextures() {
  const items = sharedMedia.value?.files
  if (!items?.length || profile.value.id !== group.id || busy.value || !live) return
  sharedMedia.value = undefined
  view.value = 'new'
  chooseTextures(items)
}
function pasteTextures(event: ClipboardEvent) {
  if (
    !live ||
    view.value !== 'new' ||
    bulk.value ||
    desktopItem.value ||
    pending.value ||
    busy.value ||
    document.querySelector('dialog[open]')
  )
    return
  const files = Array.from(event.clipboardData?.files || []).filter((f) =>
    /^image\/(?:png|jpeg|webp)$/.test(f.type),
  )
  if (!files.length) return
  event.preventDefault()
  chooseTextures(files)
}
watch(sharedMedia, sharedTextures)
function goToAlert() {
  const alert = pendingAlert.value
  if (!live || !alert || alert.group !== group.group || alert.kind === 'video' || alert.kind === 'videoError')
    return
  pendingAlert.value = undefined
  if (alert.kind === 'desktop' || alert.kind === 'desktopError') {
    if (group.id === JAPAN && (group.keys.place || returnToStudio.value === group.id))
      desktopItem.value = 'template'
    return
  }
  const state = alert.kind === 'onSale' ? 'archived' : alert.kind === 'saleError' ? 'all' : alert.kind
  filters.value = { ...initialQueue(), state, past: state === 'archived', order: 'recent' }
  view.value = 'jobs'
  windowTop()
  resumeQueue()
}
watch(pendingAlert, goToAlert)
function manageAlerts() {
  openAlerts.value = true
  showProfile.value = true
}
onMounted(() => {
  // Check the installed public release, without opening a personal session.
  if (group.id === JAPAN && group.keys.place) void api('desktop/check', undefined, group.id).catch(() => {})
  sharedTextures()
  document.addEventListener('paste', pasteTextures)
  document.addEventListener('visibilitychange', resumeQueue)
  void refresh()
  timer = window.setInterval(() => {
    if (
      live &&
      !historyBusy.value &&
      !document.hidden &&
      (launchingFor.value ||
        (view.value === 'jobs' && Date.now() - refreshedAt >= 60000) ||
        jobs.value.some(
          (x) =>
            !['ready', 'error', 'draft', 'cancelled', 'archived', 'scheduled'].includes(x.step) ||
            (x.step === 'scheduled' && x.due <= Date.now()) ||
            ((x.studio === 'queued' || x.studio === 'preparing') && x.step === 'ready') ||
            (x.nextCheck && Date.now() >= x.nextCheck),
        ))
    )
      void refresh()
  }, 7000)
})
onActivated(() => {
  live = true
  void refreshAccess()
  goToAlert()
  sharedTextures()
  if (!historyBusy.value) void refresh()
})
onDeactivated(() => {
  live = false
  interruption++
  launchingFor.value = undefined
})
onUnmounted(() => {
  document.removeEventListener('paste', pasteTextures)
  document.removeEventListener('visibilitychange', resumeQueue)
  clearInterval(timer)
  if (preview.value) URL.revokeObjectURL(preview.value)
})
let autoName = ''
function suggestTitle(value: string) {
  if (!name.value.trim() || name.value === autoName) name.value = value
  autoName = value
}
function clearTexture() {
  priorTexture.value = undefined
  fitVisible.value = false
  if (preview.value) URL.revokeObjectURL(preview.value)
  texture.value = imageId.value = filename.value = preview.value = ''
  blob.value = undefined
}
function adjustTexture(data: Blob) {
  if (pending.value || busy.value) return
  const original = priorTexture.value || {
    data: blob.value,
    filename: filename.value,
    texture: texture.value,
    imageId: imageId.value,
  }
  clearTexture()
  priorTexture.value = original
  blob.value = data
  preview.value = URL.createObjectURL(data)
  filename.value =
    (original.filename || name.value || 'Texture').replace(/\.(png|jpe?g|webp)$/i, '') + '-adjusted.png'
}
function undoAdjustment() {
  const original = priorTexture.value
  if (!original || pending.value || busy.value) return
  clearTexture()
  filename.value = original.filename
  texture.value = original.texture
  if (original.data) {
    blob.value = original.data
    preview.value = URL.createObjectURL(original.data)
  } else if (original.imageId) imageId.value = original.imageId
}
function resetModel() {
  model.value = undefined
  meshname.value = meshId.value = ''
}
async function useFile(input?: File) {
  drag.value = false
  if (!input || busy.value) return
  busy.value = true
  try {
    const data = await png(input)
    clearTexture()
    blob.value = data
    preview.value = URL.createObjectURL(data)
    filename.value = input.name
    if (!editing.value) suggestTitle(nameFromTexture(input.name))
    if (live && !editing.value && matchMedia('(max-width:760px)').matches)
      void nextTick(() => previewCard.value?.scrollIntoView({ block: 'start' }))
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
async function loadMesh(f?: File) {
  if (!f) return
  busy.value = true
  try {
    model.value = await parseModel(f)
    meshname.value = f.name
    meshId.value = ''
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
function selectMask(m: Mask) {
  clearTexture()
  texture.value = m.texture
  filename.value = m.name
  if (!editing.value) suggestTitle(m.name.slice(0, 50))
  showLibrary.value = false
}
const pending = shallowRef<Submission>()
const local = useLocalCopies<MaskDraft>(group.id, 'atelier')
const editCopies = local.writer()
const { notes, unavailable, corrupt } = local
const recoverVisible = ref(false)
const storedHere = computed(() => activeWriter().stored.value)
let initialEdit: FormState | undefined
function activeWriter() {
  return editing.value ? editCopies : local
}
function access() {
  configureKey(!group.keys.place ? 'place' : model.value && !group.keys.mesh ? 'mesh' : 'assets')
}
const form = computed(captureForm)
watch([form, pending, editing], ([state, request, current]) => {
  const job = current?.job
  const writer = current ? editCopies : local
  if (!request && (!filled(state) || (current && initialEdit && sameForm(state, initialEdit)))) {
    writer.clear()
    return
  }
  const edited = job ? { id: job.id, revision: job.revision || 0 } : undefined
  writer.update(() => packMask(state, request, edited), !!request)
})
function purpose(s: Submission) {
  return s.draft
    ? 'Draft'
    : s.due
      ? 'Preparation planned on ' + zoneStamp(s.due, groupZone.value, true)
      : 'Immediate preparation'
}
function hint(doc: MaskDraft) {
  if (doc.pending) return 'Reception to be checked · ' + purpose(doc.pending)
  const kind = doc.edit ? 'Edit' : 'New mask'
  return kind + (doc.schedule ? ' · ' + doc.date.replace('T', ' ') + ' · ' + doc.zone : '')
}
function notePreview(note: LocalCopy<MaskDraft>) {
  if (note.parts[0]?.byteLength) return new Blob([note.parts[0]], { type: 'image/png' })
  const image = note.doc.texture || robloxId(note.doc.image)
  if (image && (image === template.value || masks.value.some((m) => m.texture === image)))
    return textureUrl(image)
}
async function keepAside() {
  if (!(await local.park())) throw Error('Can’t set the entry aside. Save it in draft before continuing.')
}
function reveal(job: Job) {
  readRevision++
  historyBusy.value = false
  jobs.value = [job, ...jobs.value.filter((j) => j.id !== job.id)]
  filters.value = { ...initialQueue(), query: job.id, past: archived(job) }
  view.value = 'jobs'
  windowTop()
  notify('Already received. Here is the preparation recorded in the file.')
}
async function receipt(id: string, change?: string) {
  const answer = await api<{ received: boolean; job: Job | null }>(
    'jobs/receipt?id=' + encodeURIComponent(id) + (change ? '&change=' + encodeURIComponent(change) : ''),
    undefined,
    group.id,
  )
  if (
    typeof answer.received !== 'boolean' ||
    (answer.received && !answer.job) ||
    (answer.job && (answer.job.id !== id || answer.job.profile !== group.id))
  )
    throw Error('We can’t check the reception.')
  return answer
}
async function recoverMask(note: LocalCopy<MaskDraft>) {
  if (busy.value || pending.value || editing.value) return
  busy.value = true
  try {
    const { pending: request, edit } = note.doc
    const id = request?.id || edit?.id
    const status = id ? await receipt(id, request?.change) : undefined
    if (request && status?.received && status.job) {
      await local.forget(note)
      recoverVisible.value = false
      reveal(status.job)
      return
    }
    const saved = restoreMask(note)
    let retry = request
    if (edit && request?.action !== 'create') {
      const job = status?.job
      if (!job || job.id !== edit.id)
        throw Error('This mask is no longer in the queue. The copy remains on this device.')
      await local.flush()
      jobs.value = [job, ...jobs.value.filter((j) => j.id !== job.id)]
      const conflict = (job.revision || 0) !== edit.revision || !editableJob(job)
      if (conflict) retry = undefined
      editing.value = { job: { ...job, revision: edit.revision }, restore: keepDraft() }
      editConflict.value = conflict ? 'This preparation has changed.' : ''
      initialEdit = undefined
    } else if (filled(captureForm())) await keepAside()
    fillForm(saved)
    pending.value = retry
    view.value = 'new'
    recoverVisible.value = false
    windowTop()
    await nextTick()
    const writer = activeWriter()
    await writer.flush()
    if (writer.stored.value) await local.forget(note)
    if (!retry) notify('Picked up on this device. Check the mask and date.')
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
async function checkPending() {
  const request = pending.value
  if (busy.value || !request) return
  busy.value = true
  try {
    const result = await receipt(request.id, request.change)
    if (!result.received || !result.job) {
      notify('Upload unconfirmed. Resume this request to check its status.')
      return
    }
    activeWriter().clear()
    pending.value = undefined
    if (editing.value) cancelEdit()
    else clearNewForm()
    reveal(result.job)
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
function clearNewForm() {
  resetSale()
  custom.value = false
  autoArchive.value = true
  useRule.value = true
  clearTexture()
  resetModel()
  name.value = description.value = autoName = ''
  schedule.value = false
  zone.value = groupZone.value
  second.value = false
  date.value = localInput(Date.now() + 3600000, zone.value)
}
const placed = new WeakMap<Blob | ArrayBuffer, string>()
async function attachment(value: Blob | ArrayBuffer, kind = 'image') {
  const prior = placed.get(value)
  if (prior) return prior
  const saved = await file(value, kind, group.id)
  placed.set(value, saved)
  return saved
}
async function submit(draft: boolean, asCopy = false) {
  if (!ready.value || pending.value) return
  const current = !asCopy ? editing.value : undefined
  if (current && (outdated.value || editConflict.value)) return
  if (!draft && !available.value) {
    access()
    return
  }
  busy.value = true
  try {
    let due = schedule.value && !draft ? appointment(date.value, zone.value, second.value) : undefined
    if (current?.job.step === 'scheduled' && due === Math.floor(current.job.due / 60000) * 60000)
      due = current.job.due
    if (schedule.value && !draft && (!due || due <= Date.now())) throw Error('Choose a valid future time.')
    const image = texture.value || actualImage.value || reuseImage.value || ''
    if (!blob.value && !image) throw Error('Invalid Roblox image ID.')
    if (meshId.value && !robloxId(meshId.value)) throw Error('Invalid Roblox mesh ID.')
    const data: Submission = {
      action: current ? 'edit' : 'create',
      expectedRevision: current ? current.job.revision || 0 : undefined,
      change: current ? crypto.randomUUID() : undefined,
      draft,
      autoArchive: autoArchive.value,
      place: group.place,
      universe: group.universe,
      id: current?.job.id || crypto.randomUUID(),
      name: name.value,
      description: description.value,
      due,
      image,
      mesh: robloxId(meshId.value),
    }
    if (!draft && !current && planEnabled.value && autoArchive.value) data.sale = saleRequest(due)
    if (!draft && !current && withRule.value && rule.value) {
      data.autoSale = {
        id: rule.value.id,
        start: saleTime(due),
        allowLate: saleLater.value && allowLateSale.value ? true : undefined,
      }
      if ((data.autoSale.start ?? due ?? Date.now()) >= rule.value.until)
        throw Error('Choose a time before auto-sale expires or turn off auto-sale for this mask.')
    }
    const before = interruption
    const launch = !draft && !current && directLaunch.value
    if (launch) data.openStudio = true
    const textureFile = blob.value,
      modelFile = model.value
    if (textureFile && !image)
      data.texture =
        editing.value?.original === textureFile && editing.value.job.texture
          ? editing.value.job.texture
          : await attachment(textureFile)
    if (modelFile)
      data.geometry =
        editing.value?.shape === modelFile && editing.value.job.geometry
          ? editing.value.job.geometry
          : await attachment(modelFile, 'mesh')
    pending.value = data
    if (launch && before === interruption) launchRequest = data.id
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
  if (pending.value) await finishSubmission()
}
let interruption = 0
let launchRequest = ''
async function finishSubmission() {
  const request = pending.value
  if (busy.value || !request) return
  const before = interruption
  const launch = launchRequest === request.id
  launchRequest = ''
  busy.value = true
  try {
    // Put the exact identifiers on this device before dispatch. If local
    // storage is disabled, a normal server submission must still work.
    await nextTick()
    await Promise.race([activeWriter().flush(), new Promise((resolve) => window.setTimeout(resolve, 2200))])
    const paid = request.sale?.authorization
    if (paid && (!ownerCode.value || !saleConsent.value))
      throw Error('Check the queue before reauthorizing this sale.')
    const job = await api<Job>(
      'jobs',
      paid ? { ...request, ownerCode: ownerCode.value, confirmSale: group.group } : request,
      group.id,
    )
    if (job.id !== request.id || job.profile !== group.id)
      throw Error('Could not verify the upload. Check the queue before retrying.')
    activeWriter().clear()
    pending.value = undefined
    jobs.value = [job, ...jobs.value.filter((x) => x.id !== job.id)]
    if (editing.value) {
      cancelEdit()
      if (request.action === 'create' || !queue.value.results.some((j) => j.id === job.id)) focusBatch()
      await refresh()
      notify(
        request.action === 'create'
          ? 'Copy saved as a draft.'
          : job.step === 'draft'
            ? 'Draft updated.'
            : 'Preparation updated.',
      )
      return
    }
    clearNewForm()
    focusBatch()
    view.value = 'jobs'
    windowTop()
    if (launch && before === interruption) waitForStudio([job])
    void refreshAccess()
    await refresh()
    notify(
      request.draft
        ? 'Draft saved in the cloud.'
        : request.due
          ? 'Preparation scheduled.'
          : 'Preparation sent to the server.',
    )
  } catch (e) {
    const status = (e as Error & { status?: number }).status
    if (status && status >= 400 && status < 500) {
      pending.value = undefined
      if (status === 409 && request.autoSale) void refreshAccess()
      if (status === 409 && request.action === 'edit') {
        editConflict.value = (e as Error).message
        await refresh()
      } else notify(e)
    } else void refresh()
  } finally {
    ownerCode.value = ''
    saleConsent.value = false
    busy.value = false
  }
}
async function toggleArchive(j: Job) {
  try {
    await api('jobs', { id: j.id, action: 'auto', autoArchive: !j.nextCheck }, group.id)
    await refresh()
  } catch (e) {
    notify(e)
  }
}
function startOn(day: string, selection: string) {
  if (editing.value) {
    view.value = 'new'
    notify('One change is underway. Finish it before creating another mask.')
    return
  }
  if (pending.value || busy.value) {
    view.value = 'new'
    windowTop()
    notify('Check the current upload before choosing another date.')
    return
  }
  zone.value = selection
  second.value = false
  date.value = prepareOn(day, selection)
  schedule.value = true
  view.value = 'new'
  windowTop()
  notify('Date chosen · ' + day.split('-').reverse().join('/') + '. Check the time in the form.')
}
function open(mode: string, j?: Job, selection?: string) {
  target.value = j
  itemId.value = ''
  verified.value = undefined
  err.value = recover.value = ''
  confirm.value = false
  targetZone.value = selection || groupZone.value
  const proposed = j && j.due > Date.now() ? j.due : Date.now() + 3600000
  targetDate.value = localInput(proposed, targetZone.value)
  targetSecond.value =
    occurrences(targetDate.value, targetZone.value)[1] === Math.floor(proposed / 60000) * 60000
  action.value = mode
}
async function verify() {
  const id = robloxId(itemId.value)
  if (!id) {
    err.value = 'Enter an item ID or catalog link.'
    return
  }
  busy.value = true
  err.value = ''
  try {
    const x = await api<Product>(
      (action.value === 'archive' ? 'submitted' : 'item') + '?id=' + id,
      undefined,
      group.id,
    )
    if (x.kind !== 42 || x.group !== group.group)
      throw Error('Select a group face accessory ' + group.groupName + '.')
    if (action.value === 'market' && x.onSale !== false)
      throw Error('Roblox must confirm that the accessory is out of sale.')
    if (id === robloxId(itemId.value)) verified.value = x
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function act() {
  busy.value = true
  err.value = ''
  try {
    const planned =
      action.value === 'reschedule' ||
      action.value === 'market' ||
      (action.value === 'launch' && schedule.value)
    if (planned && !(appointment(targetDate.value, targetZone.value, targetSecond.value) > Date.now()))
      throw Error('Choose a future hour.')
    if (action.value === 'retry' && recover.value && !robloxId(recover.value))
      throw Error('Recovery ID is invalid.')
    if (action.value === 'market') {
      if (!confirm.value || !verified.value) throw Error('Check the form and confirm the scheduling.')
      await api('market', {
        confirm: group.group,
        id: verified.value.id,
        start: appointment(targetDate.value, targetZone.value, targetSecond.value),
      })
      notify('Request for scheduling accepted by Roblox.')
    } else {
      const data = {
        id: target.value!.id,
        action: action.value,
        expectedRevision: ['launch', 'cancel', 'reschedule'].includes(action.value)
          ? target.value?.revision || 0
          : undefined,
        version: target.value?.verifiedVersion,
        marketId: verified.value?.id,
        acceptName: verified.value?.name,
        confirm: confirm.value,
        image: !target.value?.image ? robloxId(recover.value) : undefined,
        mesh: target.value?.image ? robloxId(recover.value) : undefined,
        due: targetDate.value
          ? appointment(targetDate.value, targetZone.value, targetSecond.value)
          : undefined,
      }
      if (action.value === 'launch' && !schedule.value) data.due = undefined
      await api('jobs', data, group.id)
      await refresh()
      notify('File updated.')
    }
    action.value = ''
  } catch (e) {
    err.value = (e as Error).message
    if ((e as { status?: number }).status === 409) await refresh()
  } finally {
    busy.value = false
  }
}
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    notify('Copied.')
  } catch {
    notify('Select the text to copy it.', true)
  }
}
// Preserve a separate unsent form while editing a cloud job. Recreate local
// object URLs on return. Do not retain obsolete browser URLs or another job ID.
function captureForm(): FormState {
  return {
    name: name.value,
    description: description.value,
    autoName,
    texture: texture.value,
    image: imageId.value,
    blob: blob.value,
    filename: filename.value,
    preferred: preferredImage.value,
    prior: priorTexture.value,
    model: model.value,
    meshname: meshname.value,
    mesh: meshId.value,
    details: showOptions.value,
    archive: autoArchive.value,
    saleDraft:
      planEnabled.value && autoArchive.value
        ? {
            immediate: !saleLater.value,
            date: saleDate.value,
            zone: saleZone.value,
            second: saleSecond.value,
            price: salePrice.value,
            regional: regionalSale.value,
          }
        : undefined,
    schedule: schedule.value,
    date: date.value,
    zone: zone.value,
    second: second.value,
  }
}
function keepDraft() {
  const d = captureForm()
  return () => fillForm(d)
}
function fillForm(d: FormState) {
  resetSale()
  useRule.value = false
  custom.value = true
  clearTexture()
  resetModel()
  name.value = d.name
  description.value = d.description
  autoName = d.autoName
  filename.value = d.filename
  texture.value = d.texture
  if (d.blob) {
    blob.value = d.blob
    preview.value = URL.createObjectURL(d.blob)
    preferredImage.value = d.preferred || ''
  }
  imageId.value = d.image
  priorTexture.value = d.prior
  model.value = d.model
  meshname.value = d.meshname
  meshId.value = d.mesh
  showOptions.value = d.details
  autoArchive.value = d.archive
  schedule.value = d.schedule
  date.value = d.date
  zone.value = d.zone
  second.value = d.second
  if (d.saleDraft && d.archive) {
    planEnabled.value = true
    saleLater.value = !d.saleDraft.immediate
    saleDate.value = d.saleDraft.date
    saleZone.value = d.saleDraft.zone
    saleSecond.value = d.saleDraft.second
    salePrice.value = d.saleDraft.price
    regionalSale.value = d.saleDraft.regional
  }
}
function cancelEdit() {
  if (pending.value || !editing.value) return
  editCopies.clear()
  initialEdit = undefined
  editing.value.restore()
  editing.value = undefined
  editConflict.value = ''
  view.value = 'jobs'
  windowTop()
}
async function reuse(j: Job, edit = false) {
  if (editing.value) {
    view.value = 'new'
    windowTop()
    if (j.id !== editing.value.job.id || !edit)
      notify('A change is still open. Save it or cancel it before continuing.')
    return
  }
  if (pending.value) {
    view.value = 'new'
    return
  }
  if (busy.value) return
  busy.value = true
  try {
    const read = async (id: string) => {
      const response = await fetch(fileUrl(id))
      if (!response.ok) throw Error('This file is unavailable. Reload the preparation.')
      return response
    }
    const image = !j.image && j.texture ? await (await read(j.texture)).blob() : undefined
    const shape = j.geometry && !j.mesh ? await (await read(j.geometry)).arrayBuffer() : undefined
    if (!edit && filled(captureForm())) await keepAside()
    if (edit) {
      await local.flush()
      if (!editableJob(j)) throw Error('Preparation has already begun.')
      editing.value = { job: { ...j }, original: image, shape, restore: keepDraft() }
      editConflict.value = ''
    }
    resetModel()
    clearTexture()
    resetSale()
    useRule.value = false
    custom.value = true
    schedule.value = edit && j.step === 'scheduled'
    zone.value = groupZone.value
    date.value = localInput(schedule.value ? j.due : Date.now() + 3600000, zone.value)
    second.value =
      schedule.value && occurrences(date.value, zone.value)[1] === Math.floor(j.due / 60000) * 60000
    showOptions.value = false
    if (image) {
      blob.value = image
      preview.value = URL.createObjectURL(image)
      filename.value = j.name + '.png'
    } else if (j.image) {
      if (masks.value.some((x) => x.texture === j.image)) texture.value = j.image
      else {
        showOptions.value = true
        imageId.value = j.image
      }
    }
    if (shape) {
      model.value = shape
      meshname.value = 'Custom mesh'
      showOptions.value = true
    }
    meshId.value = j.mesh || ''
    if (meshId.value) showOptions.value = true
    autoName = ''
    name.value = j.name
    description.value = j.description
    autoArchive.value = j.autoArchive !== false
    if (edit) initialEdit = captureForm()
    view.value = 'new'
    windowTop()
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
const titles: Record<string, string> = {
  launch: 'Launch this draft',
  market: 'Schedule for sale',
  archive: 'Archive after submission',
  cancel: 'Cancel preparation',
  withdraw: 'Remove copy from UGC',
  reschedule: 'Edit Date',
  retry: 'Resume preparation',
}
watch(itemId, () => {
  verified.value = undefined
  confirm.value = false
})
</script>
<template>
  <div class="workshop">
    <AutoSaleDialog
      v-if="autoDialog"
      :profile="group"
      :rule="rule"
      @saved="savedRule"
      @close="autoDialog = false"
    />
    <TextureFit
      v-if="fitVisible"
      :src="stableSrc"
      :model="model || remoteModel"
      :title="name"
      :has-texture="hasTexture"
      @close="fitVisible = false"
      @apply="adjustTexture"
    />
    <BatchMasks
      v-if="bulk"
      :profile="group"
      :initial="bulk"
      :cache="seriesCopies"
      :resume="resuming"
      :description="description"
      :auto-archive="autoArchive"
      :rule="rule"
      :studio="studioAvailable && !returnToStudio"
      @close="closeSeries"
      @done="batchReady"
    />
    <RemoteStudio
      v-if="desktopItem"
      :profile="group"
      :item="desktopItem"
      :direct="immediateStudio"
      :more="moreMasks"
      :jobs="jobs"
      @close="hideStudio"
      @jobs="backToJobs"
    />
    <div class="heading">
      <div>
        <h1>UGC workshop</h1>
        <p>Masks · Face accessories for {{ group.groupName }}</p>
      </div>
      <div class="row tools">
        <button
          @click="
            () => {
              marketTarget = undefined
              marketVisible = true
            }
          "
        >
          <Store /> <span>Publish for sale</span>
        </button>
        <button v-if="group.id === JAPAN && group.keys.place" @click="desktopItem = 'template'">
          <Monitor /><span>Remote Studio</span>
        </button>
        <button class="primary" @click="view = view === 'new' ? 'jobs' : 'new'">
          <CalendarClock v-if="view === 'new'" /><Plus v-else /><span>{{
            view === 'new'
              ? 'Upload queue' + (ongoing ? ' (' + ongoing + ')' : '')
              : editing
                ? 'Resume edit'
                : 'New mask'
          }}</span>
        </button>
      </div>
    </div>
    <div
      class="note row wraprow section"
      v-if="
        view === 'new' &&
        !editing &&
        !pending &&
        (notes.length || corrupt || seriesNotes.length || seriesCorrupt)
      "
    >
      <Clock /><span class="grow">A saved draft needs review on this device.</span>
      <button
        :disabled="busy"
        @click="
          () => {
            recoverVisible = true
            local.refresh()
            seriesCopies.refresh()
          }
        "
      >
        View copies
      </button>
    </div>
    <Modal
      :title="seriesNotes.length ? 'Resuming in the workshop' : 'Take a mask again'"
      v-if="recoverVisible"
      @close="recoverVisible = false"
    >
      <LocalNotes
        :notes="seriesNotes"
        :corrupt="seriesCorrupt"
        :busy="busy"
        title="Series on this device"
        :hint="describeSeries"
        :preview="(s) => s.photos?.[0]?.()"
        :remove="seriesCopies.forget"
        :action="(d) => (d.pending ? 'Check the series' : 'Resume batch')"
        @restore="openSeries"
      />
      <LocalNotes
        :notes="notes"
        :concise="!!seriesNotes.length"
        :corrupt="corrupt"
        :busy="busy"
        :hint="hint"
        :preview="notePreview"
        :remove="local.forget"
        :action="(d) => (d.pending ? 'Check the file' : 'Resume draft')"
        @restore="recoverMask"
      />
      <p v-if="!notes.length && !corrupt && !seriesNotes.length && !seriesCorrupt" class="muted">
        No drafts to recover.
      </p>
      <p v-else class="note">Recovering a draft leaves scheduled uploads unchanged.</p>
    </Modal>
    <div v-if="view === 'new' && pending && !busy" class="warn stack tight section">
      <span
        >Connection interrupted for « {{ pending.name }} ». {{ purpose(pending) }}. Check the queue or resume
        the same upload to avoid a duplicate.
        <template v-if="unavailable && !storedHere">Keep this tab open.</template>
      </span>
      <div class="row wraprow">
        <button @click="checkPending"><Check />Check the file</button>
        <small v-if="pending.openStudio">The saved request includes one private Studio launch.</small>
        <small v-if="pending.autoSale"
          >This request includes auto-sale. Check the queue before retrying.</small
        >
        <button v-if="!pending.sale?.authorization" @click="finishSubmission">
          <RefreshCw />Retry this upload
        </button>
        <template v-else>
          <small
            >Check the queue first. If the job is missing, reauthorize the same sale for
            {{ pending.sale.price }} R$
            {{ pending.sale.start === null ? 'after approval' : 'on ' + stamp(pending.sale.start) }}.</small
          >
          <label class="row"
            ><input type="checkbox" v-model="saleConsent" />I authorize a fee of
            {{ pending.sale.authorization.fee }} R$ from user {{ pending.sale.authorization.payer }} for this
            mask.</label
          >
          <input type="password" placeholder="Rayro owner code" autocomplete="off" v-model="ownerCode" />
          <button @click="finishSubmission" :disabled="!saleConsent || !ownerCode">Retry this request</button>
        </template>
      </div>
    </div>
    <div v-if="view === 'new' && editing" class="edit-note row wraprow section">
      <Pencil />
      <div class="grow">
        <b>Editing “{{ editing.job.name }}”</b>
        <small v-if="editing.job.batch"
          >Mask {{ editing.job.batch.index }} on {{ editing.job.batch.count }} · Model common to the
          series</small
        >
        <small v-if="!outdated && !editConflict && editing.job.step === 'scheduled'"
          >Your upload is still scheduled for {{ zoneStamp(editing.job.due, groupZone, true) }} until you save
          your changes.</small
        >
        <small class="edit-conflict" v-if="outdated || editConflict" role="alert">{{
          editConflict ||
          'This mask has changed or its preparation has begun. Save your changes as a new draft.'
        }}</small>
      </div>
      <button :disabled="busy || !!pending" @click="cancelEdit"><X />Cancel modification</button>
    </div>
    <div v-if="view === 'new'" class="workspace" :inert="busy || !!pending">
      <section class="card pad stack left" ref="previewCard">
        <div class="row between">
          <div class="row">
            <span class="symbol"><Box /></span>
            <div>
              <h2>{{ name || 'UGC template' }}</h2>
              <small>{{
                meshname || (remoteModel ? 'Mesh · ' + robloxId(meshId) : 'template · Handle · Mesh')
              }}</small>
            </div>
          </div>
          <span v-if="!checking && !previewError" class="tag good"
            ><Check /> {{ model || remoteModel ? 'Imported' : 'Loaded' }}</span
          >
        </div>
        <div v-if="checking || previewError" class="waiting-preview">
          <LoaderCircle v-if="checking" class="spin" /><Box v-else />
          <p>{{ checking ? 'Loading from Roblox…' : previewError }}</p>
          <button
            v-if="!checking"
            @click="
              () => {
                imageError && (imageId = '')
                meshError && (meshId = '')
              }
            "
          >
            Clear invalid IDs
          </button>
        </div>
        <Viewer v-else :src="stableSrc" :model="model || remoteModel" :profile="group" :title="name" />
        <div class="row between textureActions">
          <small>Drag to rotate. Pinch or scroll to zoom.</small>
          <button type="button" class="primary pickTexture" @click="texturePicker?.click()">
            <ImagePlus />{{ filename || actualImage || texture ? 'Change' : 'Add' }} texture
          </button>
          <button class="plain" @click="showLibrary = true"><Images /> Library ({{ masks.length }})</button>
        </div>
        <div class="row filebox">
          <img v-if="!imageId || actualImage" :src="stableSrc" alt="" class="thumb" decoding="sync" />
          <div class="grow">
            <b>{{
              filename ||
              (actualImage ? 'Image ' + actualImage : imageId ? 'Roblox Texture' : 'Template texture')
            }}</b><small>{{
              actualImage || texture
                ? 'Existing image · no new upload'
                : filename
                  ? 'Ready to upload'
                  : imageError || (imageId ? 'Checking the image…' : 'Add a texture or choose a mask.')
            }}</small>
          </div>
          <button
            v-if="!checking && !previewError"
            class="fit-choice"
            @click="fitVisible = true"
            :aria-label="hasTexture ? 'Adjust texture' : 'Mask Template'"
          >
            <SlidersHorizontal v-if="hasTexture" /><Grid3X3 v-else />
            {{ hasTexture ? 'Adjust' : 'Template' }}
          </button>
          <button
            v-if="hasTexture || filename || imageId"
            class="icon"
            @click="clearTexture"
            title="Remove texture"
          >
            <X />
          </button>
        </div>
        <small v-if="finding" role="status" class="row"
          ><LoaderCircle class="spin" />Checking saved textures…</small
        >
        <ReuseTexture
          v-else-if="matches.length"
          :matches="matches"
          v-model="preferredImage"
          :disabled="busy || !!pending"
        />
        <button class="plain" v-if="priorTexture" @click="undoAdjustment">
          <RotateCcw />Restore original texture
        </button>
        <details
          v-if="!editing?.job.batch"
          :open="showOptions"
          @toggle="showOptions = ($event.target as HTMLDetailsElement).open"
        >
          <summary class="row"><Settings2 /> Custom model or Roblox ID <ChevronRight class="end" /></summary>
          <div class="stack tight">
            <label class="drop"
              ><FileBox /><strong>{{ meshname || 'Import OBJ or GLB with UV' }}</strong
              ><small>4 000 maximum triangles · adjusted to mask size</small>
              <input
                type="file"
                accept=".glb,.obj"
                @change="loadMesh(($event.target as HTMLInputElement).files?.[0])"
              />
            </label>
            <p v-if="model && !profile.keys.mesh" class="note">
              You can keep this model in draft and film it. To send it to UGC, add the key dedicated to new
              meshes or use the ID of an existing Roblox mesh.
            </p>
            <button v-if="model" @click="resetModel"><RotateCcw /> Restore the model mesh</button>
            <label v-else>Mesh ID<input v-model.trim="meshId" :placeholder="MESH" /></label>
            <label v-if="!blob && !texture"
              >Existing image ID<input
                placeholder="ID or link · Image, Decal or group mask"
                v-model.trim="imageId"
            /></label>
            <small v-if="remoteModel"
              >The 3D view is refocused. The R6 fitting and the thumbnail use the original mesh size.</small
            ><small v-if="actualImage && robloxId(imageId) !== actualImage"
              >Texture ID found · {{ actualImage }}</small
            >
          </div>
        </details>
      </section>
      <form
        :id="'prepare-' + group.id"
        class="stack card pad"
        @submit.prevent="submit(!!editing && !schedule)"
      >
        <div class="row between wraprow">
          <h2>{{ editing ? 'Edit Mask' : 'New accessory' }}</h2>
          <button v-if="!editing" type="button" class="plain bulk" :disabled="busy" @click="bulk = []">
            <Images />Multiple masks
          </button>
        </div>
        <label
          class="drop quick-drop"
          :class="{ over: drag }"
          @dragover.prevent="drag = true"
          @dragleave.prevent="drag = false"
          @drop.prevent="chooseTextures($event.dataTransfer?.files)"
        >
          <ImagePlus /><strong>{{ filename ? 'Change texture' : 'Add texture' }}</strong
          ><small>Select, drop or paste a PNG, JPG or WebP. Max 1,024 px after conversion.</small>
          <input
            type="file"
            ref="texturePicker"
            accept="image/png,image/jpeg,image/webp"
            :multiple="!editing"
            @change="
              ($event) => {
                chooseTextures(($event.target as HTMLInputElement).files)
                ;($event.target as HTMLInputElement).value = ''
              }
            "
          />
        </label>
        <label
          ><span class="row between"
            >Accessory name <small>{{ name.length }}/50</small></span
          ><input placeholder="Name displayed on Roblox" v-model="name" maxlength="50" required
        /></label>
        <div v-if="!editing" class="sale-card stack tight">
          <div class="row between">
            <div class="grow">
              <strong class="row"
                ><Store />Auto-sale
                <span v-if="withRule" class="tag good">On</span>
              </strong>
              <small v-if="ruleLoading">Checking this device…</small>
              <small v-else-if="rule && rule.remaining"
                >{{ rule.price }} R$ · Up to {{ rule.maxFee }} R$ in fees each ·
                {{ rule.remaining }} left</small
              >
              <small v-else-if="rule">Mask limit reached. Manage your authorization.</small>
              <small v-else>Off · Set a price and fee limit to sell automatically after approval.</small>
            </div>
            <button type="button" class="plain" :disabled="ruleLoading" @click="autoDialog = true">
              {{ rule ? 'Manage' : 'Set up' }}
            </button>
          </div>
          <template v-if="eligibleRule && !planEnabled">
            <label class="row"
              ><input type="checkbox" v-model="useRule" />Sell this mask after approval</label
            >
            <template v-if="withRule">
              <label class="row"
                ><input type="checkbox" v-model="saleLater" @change="suggestSaleTime" />Choose a specific sale
                time</label
              >
              <ScheduleField
                v-if="saleLater"
                label="Sale time"
                v-model="saleDate"
                v-model:zone="saleZone"
                v-model:second="saleSecond"
                :max-days="30"
                :disabled="busy"
                :preferred="group.timeZone"
              />
              <template v-if="saleLater && rule">
                <label class="row"
                  ><input type="checkbox" v-model="allowLateSale" />If approval is late, publish once
                  approved</label
                >
                <small
                  >{{
                    schedule
                      ? 'Studio confirmation is required after preparation.'
                      : 'Confirm in Studio now and leave your devices off for the sale.'
                  }}
                  {{
                    allowLateSale
                      ? 'Late publication allowed until ' + zoneStamp(rule.until, groupZone, true) + '.'
                      : 'Auto-sale stops one minute before launch if Roblox has not approved the mask.'
                  }}</small
                >
              </template>
            </template>
          </template>
          <small v-else-if="rule?.remaining && !planEnabled"
            >Auto-sale requires the default mesh and automatic archiving.</small
          >
        </div>
        <div v-if="launchChoice" class="stack tight launch-option">
          <label class="row"><input type="checkbox" v-model="openWhenReady" />Open Studio when ready</label>
          <small v-if="openWhenReady"
            >Rayro starts a private session even if you close this tab. Join within 3 min to sign in and
            confirm the 3D upload fee. Up to {{ studioMinutes }} min of Studio credit.</small
          >
          <small v-else>Your mask will wait in the queue for Studio confirmation.</small>
          <button v-if="openWhenReady" class="plain" type="button" @click="manageAlerts">
            <Bell />{{ studioAlerts ? 'Studio alerts on' : 'Get a Studio alert' }}
          </button>
        </div>
        <small v-else-if="beyondSession && !editing"
          >This date is after your sign-in expires. Rayro will prepare the mask and leave it in the
          queue.</small
        >
        <small v-else-if="!editing && !schedule"
          >Confirm the 3D upload and any fee in Studio once your mask is ready.</small
        >
        <details
          class="custom"
          :open="custom || !!editing"
          @toggle="custom = ($event.target as HTMLDetailsElement).open"
        >
          <summary class="row">
            <Settings2 />{{
              schedule
                ? 'Scheduled preparation'
                : description
                  ? 'Description and options'
                  : 'Description, schedule and options'
            }}<ChevronRight class="end" />
          </summary>
          <div class="stack">
            <label
              ><span class="row between"
                >Description <small>{{ description.length }}/1 000</small></span
              ><textarea rows="3" placeholder="Describe your mask…" v-model="description" maxlength="1000" />
            </label>
            <button type="button" class="groupchoice" @click="showProfile = true">
              <img v-if="group.icon" class="thumb" :src="group.icon" />
              <div class="grow">
                <small>Roblox group</small><b>{{ group.groupName }}</b>
              </div>
              <span class="tag gray">Face Accessory</span><ChevronRight />
            </button>
            <div class="stack tight">
              <h3>Prepare in UGC</h3>
              <div class="tabs timing">
                <button type="button" :class="{ active: !schedule }" @click="schedule = false">
                  <Pencil v-if="editing" /><Send v-else />{{ editing ? 'Draft' : 'Now' }}</button
                ><button type="button" :class="{ active: schedule }" @click="schedule = true">
                  <Clock />Schedule
                </button>
              </div>
              <ScheduleField
                v-if="schedule"
                v-model="date"
                v-model:zone="zone"
                v-model:second="second"
                :disabled="busy"
                :preferred="group.timeZone"
              />
            </div>
            <label class="row"
              ><input type="checkbox" v-model="autoArchive" />Move verified copies to old automatically</label
            >
            <div v-if="!editing && autoArchive && !withRule" class="sale-config stack tight">
              <label class="row"
                ><input type="checkbox" v-model="planEnabled" @change="suggestSaleTime" />Plan a Marketplace
                sale</label
              >
              <template v-if="planEnabled">
                <label class="row"
                  ><input type="checkbox" v-model="saleLater" @change="suggestSaleTime" />Choose a specific
                  sale time</label
                >
                <ScheduleField
                  v-if="saleLater"
                  label="Sale time"
                  v-model="saleDate"
                  v-model:zone="saleZone"
                  v-model:second="saleSecond"
                  :max-days="30"
                  :disabled="busy"
                  :preferred="group.timeZone"
                />
                <label
                  >Sale price in Robux<input
                    type="number"
                    inputmode="numeric"
                    min="1"
                    step="1"
                    v-model.number="salePrice"
                    placeholder="R$"
                /></label>
                <label class="row"><input type="checkbox" v-model="regionalSale" />Regional pricing</label>
                <label v-if="group.keys.market" class="row"
                  ><input type="checkbox" v-model="autoSale" />Publish automatically after approval</label
                >
                <div v-else class="note stack tight">
                  <span>This saves a target price only. Enable auto-sale to publish after moderation.</span>
                  <button type="button" class="plain" @click="autoDialog = true">Set up auto-sale</button>
                </div>
                <template v-if="autoSale && group.keys.market">
                  <label
                    >Paying Roblox user ID<input
                      v-model.trim="payer"
                      placeholder="User ID or profile link"
                      autocomplete="off"
                  /></label>
                  <label
                    >Exact publishing fee in Robux<input
                      type="number"
                      min="0"
                      step="1"
                      v-model.number="saleFee"
                      inputmode="numeric"
                      placeholder="R$"
                  /></label>
                  <p class="note">
                    Roblox still requires the initial Studio submission. After approval, Rayro will request a
                    non-limited sale on the Marketplace and in all experiences. Roblox may charge the fee
                    immediately. A different fee, late approval or unverified match stops publication.
                    {{
                      saleLater
                        ? ''
                        : 'Approval must arrive within seven days of preparation and within 30 days of this request.'
                    }}
                  </p>
                  <label class="row"
                    ><input type="checkbox" v-model="saleConsent" />I authorize publication of
                    {{ name || 'this mask' }} for {{ group.groupName }} at {{ salePrice || '—' }} R$ and a fee
                    of exactly {{ saleFee === '' ? '—' : saleFee }} R$ from user
                    {{ robloxId(payer, 'users') || '—' }}.</label
                  >
                  <label
                    >Rayro owner code<input v-model="ownerCode" type="password" autocomplete="off"
                  /></label>
                </template>
                <small v-else
                  >The sale is saved as a plan only. You will need to review and confirm publication after
                  moderation.</small
                >
              </template>
            </div>
          </div>
        </details>
        <small v-if="!editing && schedule" class="note">
          {{
            occurrences(date, zone)[second ? 1 : 0]
              ? 'Prepare ' + zoneStamp(occurrences(date, zone)[second ? 1 : 0], zone, true)
              : 'Check the preparation time'
          }}
          ·
          {{
            directLaunch
              ? 'Studio starts after verification. Join within 3 minutes.'
              : 'Open Studio later to confirm the upload.'
          }}
        </small>
        <small class="note" v-if="planEnabled && autoArchive && !editing"
          >{{ autoSale ? 'One-time auto-sale' : 'Sale plan only' }} · {{ salePrice || '—' }} R$ ·
          {{ saleLater ? saleDate : 'After approval' }}</small
        >
        <p class="note" v-if="editing && !schedule">
          {{
            editing.job.step === 'scheduled'
              ? 'Saving as a draft cancels the scheduled upload.'
              : 'The changes will remain in draft.'
          }}
          No requests will be sent to Roblox.
        </p>
        <details v-else-if="custom" class="flow-help">
          <summary class="row">How publishing works <ChevronRight class="end" /></summary>
          <ol class="upload-steps">
            <li>
              <b>Prepare in UGC</b>
              <small
                >Rayro
                {{
                  actualImage || texture || reuseImage
                    ? 'uses the existing Roblox image'
                    : 'uploads your texture'
                }}
                and saves a copy of <b>template</b>. You can turn off both devices.</small
              >
            </li>
            <li>
              <b>Submit in Studio</b>
              <small
                >Open the submission from your phone. Roblox requires you to confirm each new 3D accessory and
                any upload fee.</small
              >
            </li>
            <li>
              <b>{{
                withRule || (planEnabled && autoArchive && autoSale && group.keys.market)
                  ? 'Publish automatically after approval'
                  : 'Review the sale after approval'
              }}</b>
              <small v-if="autoArchive"
                >Rayro checks the listing, mesh and texture before moving your copy to <b>old</b>, three studs
                to the right.</small
              >
              <small v-else>Link the item ID in the queue to archive the copy.</small>
            </li>
          </ol>
        </details>
        <div v-if="editing" class="stack tight">
          <template v-if="outdated || editConflict">
            <p class="warn">The saved version has changed. Save your edits as a draft.</p>
            <button class="primary" type="button" :disabled="!ready" @click="submit(true, true)">
              <Copy />Keep a draft copy
            </button>
          </template>
          <button v-else-if="schedule && !available" type="button" @click="access">
            <Settings2 />Set up access
          </button>
          <button v-else class="primary" type="submit" :disabled="!ready">
            <LoaderCircle v-if="busy" class="spin" /><Check v-else />
            {{
              schedule
                ? 'Save and schedule'
                : editing.job.step === 'scheduled'
                  ? 'Move to drafts'
                  : 'Save Changes'
            }}
          </button>
          <button type="button" class="plain" @click="cancelEdit" :disabled="busy">Discard changes</button>
        </div>
        <div v-else class="row actions" :class="{ replaced: fastBar }">
          <button type="button" :disabled="!ready" @click="submit(true)">Draft</button>
          <button v-if="available" class="primary grow" :disabled="!ready || ruleLoading">
            <LoaderCircle v-if="busy" class="spin" /><CloudUpload v-else />{{ primaryText }}
          </button>
          <button v-else type="button" class="primary grow" @click="access">
            <Settings2 /> {{ model && !profile.keys.mesh ? 'Configure meshes' : 'Connect Roblox' }}
          </button>
        </div>
      </form>
      <div v-if="fastBar" class="phone-actions card">
        <div class="row between">
          <strong class="truncate">{{ name || 'Name your mask' }}</strong>
          <button type="button" class="plain" :disabled="ruleLoading" @click="autoDialog = true">
            <Store />{{ withRule && rule ? 'Auto · ' + rule.price + ' R$' : 'Auto-sale off' }}<ChevronRight />
          </button>
        </div>
        <small v-if="directLaunch">Cloud launch · Join within 3 min to confirm the upload fee</small>
        <small v-if="withRule && rule">After approval · Fee up to {{ rule.maxFee }} R$</small>
        <div class="row actions">
          <button type="button" :disabled="!ready" @click="submit(true)">Draft</button>
          <button
            :form="'prepare-' + group.id"
            type="submit"
            class="primary grow"
            :disabled="!ready || ruleLoading"
          >
            <LoaderCircle v-if="busy" class="spin" /><CloudUpload v-else />{{ primaryText }}
          </button>
        </div>
      </div>
    </div>
    <section v-else class="stack">
      <div v-if="launchingFor" class="note stack tight" role="status">
        <div class="row">
          <LoaderCircle class="spin" />
          <div class="grow">
            <b
              >Preparing
              {{ launchingFor.ids.length === 1 ? 'your mask' : launchingFor.ids.length + ' masks' }} for
              Studio</b
            >
            <small
              >You can close this tab. Join from this device within 3 min of launch to confirm the
              upload.</small
            >
          </div>
        </div>
        <div class="row wraprow">
          <button type="button" class="plain" @click="manageAlerts">
            <Bell />{{ studioAlerts ? 'Studio alerts on' : 'Get a Studio alert' }}
          </button>
          <button type="button" :disabled="stoppingPlan" @click="cancelLaunch(launchingFor.ids[0])">
            Keep in queue
          </button>
        </div>
      </div>
      <div v-else-if="readyGroup.length" class="note ready-group stack tight">
        <div class="row">
          <img v-if="thumb(readyGroup[0])" class="thumb" alt="" :src="thumb(readyGroup[0])" />
          <div class="grow">
            <b>{{ readyGroup.length === 1 ? readyGroup[0].name : readyGroup.length + ' masks ready' }}</b>
            <small v-if="readyGroup.length > 1">{{ readyGroup.map((j) => j.name).join(' · ') }}</small>
            <small>Private session up to 24 min. Confirm each upload and any fee in Studio.</small>
          </div>
        </div>
        <button type="button" class="primary" @click="openReadyGroup">
          <Play />{{ readyGroup.length > 1 ? 'Open together in Studio' : 'Open in Studio' }}
        </button>
      </div>
      <div class="row between wraprow">
        <div class="row wraprow">
          <h2>Upload queue</h2>
          <button type="button" v-if="rule" class="plain" @click="autoDialog = true">
            <Store />Auto-sale
          </button>
          <button class="icon" title="Refresh" @click="refresh">
            <RefreshCw :class="{ spin: historyBusy }" />
          </button>
          <button
            class="icon"
            title="Alerts on this device"
            aria-label="Alerts on this device"
            @click="manageAlerts"
          >
            <Bell />
          </button>
        </div>
        <label class="row"
          ><input type="checkbox" v-model="filters.past" /> See archives and cancellations</label
        >
      </div>
      <QueueTools
        :list="queue"
        :profile="group"
        :jobs="jobs"
        v-model="filters"
        @reload="refresh"
        @done="planned"
        @reschedule="(j, z) => open('reschedule', j, z)"
        @choose="startOn"
      />
      <div
        v-if="!visible.length && (filters.query || filters.state !== 'all' || filters.batch)"
        class="empty card"
      >
        <CalendarClock />
        <h2>No results</h2>
        <button @click="focusBatch()">Clear filters</button>
      </div>
      <div v-else-if="!visible.length" class="empty card">
        <CalendarClock />
        <h2>Your queue is empty</h2>
        <p>Your drafts, scheduled uploads and masks ready for submission will appear here.</p>
        <button @click="view = 'new'"><Plus />Create a Mask</button>
      </div>
      <div class="card pad stack entry" v-for="j in visible" :key="j.id">
        <div class="row between wraprow">
          <div class="row grow">
            <img v-if="thumb(j)" :src="thumb(j)" class="swatch" loading="lazy" decoding="async" alt="" />
            <div class="grow">
              <h2>{{ j.name }}</h2>
              <button
                type="button"
                class="plain batchLink"
                v-if="j.batch && filters.batch !== j.batch.id"
                @click="
                  () => {
                    focusBatch(j.batch?.id)
                    windowTop()
                  }
                "
              >
                View batch · {{ j.batch.index }} of {{ j.batch.count }} <ChevronRight />
              </button>
              <small v-else-if="j.batch">Batch · {{ j.batch.index }} of {{ j.batch.count }}</small>
              <small
                >{{
                  j.step === 'draft'
                    ? 'Created on ' + stamp(j.created)
                    : zoneStamp(j.due, groupZone, j.step === 'scheduled')
                }}
                · {{ group.groupName }} · Face Accessory</small
              >
            </div>
          </div>
          <span
            class="tag"
            :class="{ attention: j.step === 'error', good: j.step === 'archived' || j.step === 'ready' }"
            >{{
              j.sale?.confirmedAt
                ? 'On sale'
                : j.awaitingReview && j.step === 'ready'
                  ? j.nextCheck
                    ? 'In moderation'
                    : 'Check listing'
                  : states[j.step]
            }}</span
          >
        </div>
        <JobHistory :job="j" :states="states" />
        <div v-if="j.studio === 'queued' && !launchingFor?.ids.includes(j.id)" class="note stack tight">
          <strong class="row"><Monitor />Studio will open in the cloud</strong>
          <small
            >Join from this device within 3 minutes of launch. Confirm the 3D submission and fee in
            Roblox.</small
          >
          <div class="row wraprow">
            <button type="button" @click="manageAlerts"><Bell />Studio alerts</button>
            <button type="button" :disabled="stoppingPlan" @click="cancelLaunch(j.id)">
              {{ j.batch ? 'Cancel batch launch' : 'Cancel Studio launch' }}
            </button>
          </div>
        </div>
        <div v-else-if="j.studio === 'other'" class="note">Studio is reserved on another device.</div>
        <div v-else-if="j.studio === 'open' || j.studio === 'preparing'" class="note stack tight">
          <button type="button" class="primary" @click="resumeDesktop">
            <Monitor />{{ j.studio === 'open' ? 'Join Studio' : 'Studio is starting…' }}
          </button>
          <small>Confirm the upload in Roblox. Rayro checks for a matching listing automatically.</small>
        </div>
        <div class="note stack tight" v-if="j.sale && j.step !== 'cancelled'">
          <div class="row wraprow between">
            <b>{{ saleLabel(j) }}</b><span
              >{{ j.sale.price }} R$ ·
              {{ j.sale.start === null ? 'After approval' : zoneStamp(j.sale.start, groupZone, true) }}</span
            >
          </div>
          <small v-if="j.sale.authorization"
            >{{
              j.sale.chargedFee !== undefined ? 'Submitted fee' : j.sale.rule ? 'Fee limit' : 'Authorized fee'
            }}
            · {{ j.sale.chargedFee ?? j.sale.authorization.fee }} R$ · @{{ j.sale.username }}</small
          >
          <small v-if="j.sale.allowLate && j.sale.until && j.sale.state === 'waiting'"
            >Late publication allowed until {{ zoneStamp(j.sale.until, groupZone, true) }}</small
          >
          <small v-if="j.sale.note">{{ j.sale.note }}</small>
          <small v-if="j.sale.state === 'review'"
            >Target only. Confirm the price, date and fees once Roblox approves the listing.</small
          >
          <button v-if="j.sale.state === 'waiting'" class="danger" @click="stopSale(j)">
            Stop automatic publication
          </button>
        </div>
        <p
          v-if="j.verifiedVersion && (j.step === 'ready' || j.step === 'archived' || j.withdrew)"
          class="row wraprow"
        >
          <Check class="positive" /> {{ j.withdrew ? 'Verified withdrawal' : 'Place save verified' }} ·
          <a
            target="_blank"
            rel="noopener"
            :href="
              'https://create.roblox.com/dashboard/creations/experiences/' +
              j.universe +
              '/places/' +
              j.place +
              '/version-history'
            "
            >Version {{ j.verifiedVersion }} <ArrowUpRight
          /></a>
        </p>
        <AccessoryFile
          v-if="j.inspection && (j.step === 'ready' || j.step === 'archived')"
          :id="j.id"
          :profile="group.id"
          :report="j.inspection"
        />
        <div v-if="j.step === 'ready' && j.awaitingReview && j.autoArchive" class="note">
          Rayro found a matching listing{{ j.reviewId ? ' · ' + j.reviewId : '' }}. Avoid submitting it a
          second time.
          <span v-if="j.nextCheck">The server will verify its mesh and texture after approval.</span>
        </div>
        <div v-else-if="j.step === 'ready' && !j.studio" class="note">
          <div v-if="returnToStudio === group.id && group.id === JAPAN" class="openStudio">
            <button type="button" class="primary" @click="desktopItem = 'template'">
              <Monitor />Resume session
            </button>
            <small>Studio keeps the masks already open. Finish this session before selecting others.</small>
          </div>
          <div v-else-if="j.inspection?.bytes && group.id === JAPAN" class="openStudio">
            <div class="row wraprow">
              <button class="primary" @click="startSingle(j.id)"><Play /> Open submission in Studio</button>
              <button @click="desktopItem = j.id"><Monitor /> Options and other masks</button>
            </div>
            <small>Private session up to 24 min. Every minute started counts. No Robux on startup.</small>
          </div>
          <span v-if="j.inspection?.bytes && group.id === JAPAN"
            >For a single mask, Rayro tries to open the upload dialog in Studio. If needed, tap Open upload in
            the Rayro panel.</span
          >
          <span v-else>In UGC, select “{{ j.name }}” and choose “Save to Roblox”.</span>
          Choose <b>Avatar Asset → Face Accessory</b> for {{ group.groupName }}. Check the fee and thumbnail,
          <span v-if="!j.nextCheck">then link its ID to archive this copy.</span
          ><span v-else>then Rayro will look for the matching listing.</span>
        </div>
        <p v-if="j.reason && ['error', 'ready'].includes(j.step)" class="warn">{{ j.reason }}</p>
        <div v-if="j.step === 'ready'" class="row between wraprow">
          <small>{{
            j.nextCheck ? 'Next listing check · ' + stamp(j.nextCheck) : 'Link the listing ID manually'
          }}</small><button v-if="j.autoArchive" @click="checkListing(j)">Check listing now</button
          ><button v-if="j.sale?.state !== 'waiting'" @click="toggleArchive(j)">
            {{ j.nextCheck ? 'Stop matching' : 'Find automatically' }}
          </button>
        </div>
        <p v-if="j.step === 'archived'" class="positive">
          Workspace.old · Z = {{ j.archiveZ?.toFixed(2) }} ·
          <a target="_blank" rel="noopener" :href="'https://www.roblox.com/catalog/' + j.marketId"
            >Roblox listing <ArrowUpRight
          /></a>
        </p>
        <div class="row wraprow">
          <button
            v-if="j.step === 'draft'"
            class="primary"
            @click="
              () => {
                schedule = false
                open('launch', j)
              }
            "
          >
            <Send /> Start
          </button>
          <button
            v-if="j.step === 'ready' && j.sale?.state !== 'waiting'"
            class="primary"
            @click="open('archive', j)"
          >
            <Archive /> Archive at +3 studs
          </button>
          <button
            class="ghost danger"
            v-if="j.step === 'ready' && j.verifiedVersion && !j.marketId && j.sale?.state !== 'waiting'"
            @click="open('withdraw', j)"
          >
            <Trash2 /> Remove from UGC
          </button>
          <button v-if="editableJob(j) && !j.sale" @click="reuse(j, true)"><Pencil />Edit</button>
          <button v-if="j.step === 'scheduled' && !j.sale" @click="open('reschedule', j)">
            <Clock /> Reschedule
          </button>
          <button v-if="j.step === 'error'" @click="open('retry', j)"><RotateCcw /> Resume</button>
          <button
            class="primary"
            v-if="
              j.step === 'archived' &&
              j.marketId &&
              !['waiting', 'accepted', 'sending', 'pending', 'unknown'].includes(j.sale?.state || '')
            "
            @click="
              () => {
                marketTarget = j
                marketVisible = true
              }
            "
          >
            <Store />Publish for sale
          </button>
          <button v-if="j.step !== 'cancelled'" @click="editDesign(j)"><Clapperboard />Create a video</button>
          <button @click="reuse(j)"><Copy /> Duplicate</button>
          <button class="ghost" @click="copy(j.name)"><Copy /> Name</button>
          <button class="ghost" v-if="j.description" @click="copy(j.description)">
            <Copy /> Description
          </button>
          <button class="ghost" v-if="j.image" @click="copy(j.image)"><Copy /> Image {{ j.image }}</button>
          <button
            class="ghost danger"
            v-if="['scheduled', 'error', 'draft'].includes(j.step) && j.sale?.state !== 'waiting'"
            @click="open('cancel', j)"
          >
            <Trash2 /> Remove
          </button>
        </div>
      </div>
      <button v-if="queue.results.length > limit" @click="limit += 18">
        Show Next · {{ queue.results.length - limit }} remaining
      </button>
    </section>
    <Marketplace
      v-if="marketVisible"
      :job="marketTarget"
      @close="marketVisible = false"
      @schedule="
        () => {
          marketVisible = false
          open('market')
          itemId = marketTarget?.marketId || ''
        }
      "
    />
    <Modal title="UGC mask library" wide v-if="showLibrary" @close="showLibrary = false">
      <div class="stack">
        <input type="search" v-model="search" placeholder="Look for a mask…" />
        <div class="library">
          <button v-for="m in list" :key="m.texture" @click="selectMask(m)">
            <img
              loading="lazy"
              :src="catalog.find((x) => x.id === m.id)?.image || textureUrl(m.texture)"
              alt=""
            /><span>{{ m.name }}</span>
          </button>
        </div>
      </div>
    </Modal>
    <Modal v-if="action" :title="titles[action]" @close="!busy && (action = '')">
      <div class="stack">
        <b>{{ target?.name || group.groupName }}</b>
        <p v-if="action === 'cancel'">
          This will cancel the job. Any images already uploaded to Roblox will stay in your library.
        </p>
        <div v-if="action === 'withdraw'" class="stack">
          <p>
            Rayro will check the ID, texture, mesh and camera before removing this copy from Workspace. The
            <b>old</b> folder and Roblox image will stay intact.
          </p>
          <label class="row"
            ><input type="checkbox" v-model="confirm" /> I did not submit this copy and I want to remove it
            from UGC.</label
          >
        </div>
        <p v-if="action === 'archive'">
          Confirm the link to the accessory you just submitted. Rayro will move the matching copy to
          <b>old</b>, three studs to the right of the last mask.
        </p>
        <p class="note" v-if="action === 'market'">
          This action sends Roblox a sales date for an accessory already published and out of sale. It does
          not pay any first publication fees.
        </p>
        <div v-if="['archive', 'market'].includes(action)" class="stack tight">
          <label
            >Link or ID of the accessory on Roblox<input
              v-model.trim="itemId"
              placeholder="https://www.roblox.com/catalog/…"
          /></label>
          <button v-if="!verified" @click="verify" :disabled="busy || !itemId">Check the accessory</button>
          <div v-else class="row">
            <img :src="verified.image" class="swatch" />
            <div>
              <b>{{ verified.name }}</b><small>{{ verified.creator }} · {{ verified.id }}</small>
            </div>
          </div>
          <label class="row" v-if="verified"
            ><input type="checkbox" v-model="confirm" /> I confirm that it's the right accessory.</label
          >
        </div>
        <label class="row" v-if="action === 'launch'"
          ><input type="checkbox" v-model="schedule" /> Schedule for later</label
        >
        <ScheduleField
          v-if="action === 'market' || action === 'reschedule' || (action === 'launch' && schedule)"
          v-model="targetDate"
          v-model:zone="targetZone"
          v-model:second="targetSecond"
          :max-days="action === 'market' ? 30 : 366"
          :disabled="busy"
          :preferred="group.timeZone"
        />
        <div v-if="action === 'retry' && target?.unsafeRetry" class="stack">
          <label
            >{{ target.image ? 'Mesh ID' : 'Image ID' }} already created, if available<input
              v-model="recover"
              inputmode="numeric"
          /></label>
          <label class="row"
            ><input v-model="confirm" type="checkbox" /> I checked the Creator Hub before restarting.</label
          >
        </div>
        <p class="warn" v-if="err">{{ err }}</p>
        <button
          v-if="
            (action === 'market' && !profile.keys.market) ||
            (action === 'launch' &&
              (!profile.keys.place ||
                (target?.geometry && !target.mesh && !profile.keys.mesh) ||
                (target?.texture && !target.image && !profile.keys.assets)))
          "
          class="primary"
          @click="
            () => {
              const role =
                action === 'market'
                  ? 'market'
                  : !group.keys.place
                    ? 'place'
                    : target?.geometry && !target.mesh && !group.keys.mesh
                      ? 'mesh'
                      : 'assets'
              action = ''
              configureKey(role)
            }
          "
        >
          Set up access
        </button>
        <button
          v-else
          class="primary"
          @click="act"
          :disabled="
            busy ||
            ((['archive', 'market', 'withdraw'].includes(action) ||
              (action === 'retry' && target?.unsafeRetry)) &&
              !confirm)
          "
        >
          <LoaderCircle class="spin" v-if="busy" /><Check v-else />{{ titles[action] }}
        </button>
      </div>
    </Modal>
  </div>
</template>
<style scoped>
.upload-steps {
  margin: 0;
  padding: 14px 14px 14px 44px;
  list-style: none;
  counter-reset: step;
  background: var(--raised);
  border-radius: 14px;
  display: grid;
  gap: 12px;
}
.upload-steps li {
  position: relative;
  display: grid;
  gap: 3px;
  font-size: 13px;
  line-height: 1.45;
}
.upload-steps li::before {
  counter-increment: step;
  content: counter(step);
  position: absolute;
  left: -32px;
  top: 0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--light);
  color: var(--purple);
  font-weight: 800;
  display: grid;
  place-items: center;
}
.upload-steps small {
  font-size: 12px;
  color: var(--muted);
}
.sale-card {
  background: var(--raised);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 13px 15px;
}
.sale-card strong {
  font-size: 15px;
  gap: 7px;
}
.sale-card strong svg {
  color: var(--purple);
  width: 18px;
}
.sale-card small,
.launch-option small {
  display: block;
  line-height: 1.45;
  margin-top: 3px;
}
.sale-card button {
  font-size: 13px;
  color: var(--purple);
  padding: 6px;
  min-height: 34px;
}
.launch-option small {
  padding-left: 27px;
  font-size: 12px;
}
.custom {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}
.custom summary,
.flow-help summary {
  min-height: 36px;
  color: var(--muted);
}
.custom[open] summary {
  color: var(--ink);
}
.sale-config {
  padding-block: 12px;
  border-block: 1px solid var(--border);
}
.edit-note {
  background: var(--raised);
  border: 1px solid #54487c;
  border-radius: 15px;
  padding: 13px;
  color: var(--purple);
  overflow-wrap: anywhere;
  font-size: 14px;
}
.edit-note .grow {
  flex-basis: 185px;
}
.edit-note .edit-conflict {
  color: var(--danger);
}
.edit-note small {
  line-height: 1.55;
}
.edit-note button {
  justify-content: center;
  font-size: 13px;
}
.batchLink {
  padding: 2px 0;
  font-size: 12px;
  min-height: 32px;
}
.batchLink svg {
  width: 13px;
}
.entry img.swatch {
  object-fit: cover;
}
.entry .row.wraprow > button {
  max-width: 100%;
  overflow-wrap: anywhere;
}
.bulk {
  color: var(--purple);
  font-size: 13px;
  min-height: 30px;
}
.openStudio {
  display: grid;
  gap: 7px;
  margin-bottom: 12px;
}
.openStudio small {
  line-height: 1.45;
}
.openStudio button {
  justify-content: center;
  flex: 1 1 auto;
  min-height: 43px;
}
.waiting-preview {
  display: grid;
  align-content: center;
  justify-items: center;
  gap: 12px;
  min-height: 310px;
  border-radius: 14px;
  background: var(--raised);
  padding: 28px;
  text-align: center;
}
.workspace {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  gap: 22px;
  align-items: start;
}
.symbol {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: var(--light);
  color: var(--purple);
  display: grid;
  place-items: center;
  flex: none;
}
.symbol svg {
  width: 22px;
  height: 22px;
}
.left h2,
.left b,
.swatch + h2,
.workshop h2 {
  overflow-wrap: anywhere;
}
.left .plain {
  color: var(--purple);
}
.groupchoice,
.filebox {
  padding: 12px 14px;
  display: flex;
  align-items: center;
  text-align: left;
  background: var(--raised);
  border: 1px solid var(--border);
  border-radius: 12px;
}
.filebox img {
  width: 50px;
  height: 50px;
}
.filebox b {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.filebox small {
  overflow-wrap: anywhere;
}
.fit-choice {
  font-size: 12px;
  padding: 8px;
  gap: 6px;
  flex-shrink: 0;
}
@media (max-width: 440px) {
  .filebox {
    padding: 10px;
    gap: 7px;
    flex-wrap: wrap;
  }
  .filebox img {
    height: 40px;
    width: 40px;
  }
  .filebox .grow {
    min-width: 76px;
    font-size: 12px;
  }
  .filebox small {
    font-size: 11px;
  }
  .fit-choice {
    padding: 7px;
    font-size: 12px;
  }
  .fit-choice svg {
    display: none;
  }
}
.swatch {
  width: 62px;
  height: 62px;
  border-radius: 14px;
}
.timing {
  width: 100%;
}
.timing button {
  flex: 1;
  min-height: 37px;
  font-size: 13px;
}
.timing button.active {
  color: var(--purple);
}
.timing svg {
  width: 16px;
}
.actions button {
  min-height: 46px;
}
summary {
  font-size: 13px;
  cursor: pointer;
  font-weight: 650;
  list-style: none;
  padding: 6px 0;
}
summary::-webkit-details-marker {
  display: none;
}
details[open] summary {
  margin-bottom: 12px;
}
details[open] .end {
  transform: rotate(90deg);
}
.end {
  margin-left: auto;
}
.library {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 12px;
}
.library button {
  flex-direction: column;
  justify-content: flex-start;
  font-size: 12px;
  padding: 8px;
}
.library img {
  border-radius: 9px;
  width: 100%;
  aspect-ratio: 1;
  background: var(--raised);
}
.ready-group {
  overflow-wrap: anywhere;
}
.ready-group .grow small {
  display: block;
  margin-top: 3px;
}
.ready-group button {
  justify-content: center;
}
.phone-actions {
  display: none;
}
@media (max-width: 760px) {
  .phone-actions {
    display: flex;
    flex-direction: column;
    gap: 4px;
    position: sticky;
    bottom: calc(71px + env(safe-area-inset-bottom));
    width: 100%;
    padding: 8px 12px 12px;
    z-index: 5;
    box-shadow: 0 -6px 18px #0005;
    border-color: #51476b;
  }
  .phone-actions .actions {
    margin-top: 4px;
  }
  .phone-actions > .row:first-child {
    gap: 6px;
  }
  .phone-actions .plain {
    padding: 3px 0;
    color: var(--purple);
    gap: 4px;
    min-height: 28px;
    flex-shrink: 0;
    font-size: 12px;
  }
  .phone-actions .plain svg {
    width: 15px;
    height: 15px;
  }
  .phone-actions small {
    font-size: 11.5px;
  }
  .actions.replaced {
    display: none;
  }
}
.pickTexture {
  display: none;
}
@media (max-width: 850px) {
  .quick-drop {
    display: none;
  }
  .actions button {
    padding-inline: 10px;
    font-size: 13px;
  }
  .textureActions small {
    display: none;
  }
  .textureActions button {
    font-size: 12px;
    padding: 10px 8px;
    gap: 6px;
    min-height: 42px;
  }
  .pickTexture {
    display: inline-flex;
    flex: 1;
  }
  .heading .tools {
    width: 100%;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
  }
  .heading .tools button {
    padding: 9px 3px;
    flex-direction: column;
    gap: 4px;
    line-height: 1.15;
    min-width: 0;
    height: 100%;
    font-size: 12px;
  }
  .heading .tools button span {
    white-space: normal;
  }
  .workspace {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .workspace > section,
  .workspace > form {
    width: 100%;
  }
  .left .row.between {
    flex-wrap: wrap;
  }
  .left .row.between .row {
    max-width: 100%;
  }
  .left .tag {
    display: none;
  }
  .workspace .left {
    scroll-margin-top: 12px;
    gap: 12px;
  }
  .library {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .workshop .row.grow {
    flex-basis: 100%;
  }
}
@media (max-width: 370px) {
  .textureActions button {
    font-size: 11px;
    padding-inline: 5px;
  }
  .textureActions .plain {
    flex: 1;
  }
  .heading .tools button {
    font-size: 11px;
  }
}
</style>
