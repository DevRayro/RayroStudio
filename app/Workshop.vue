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
import { JAPAN, editableJob } from '../shared/model'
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
  else if (editing.value) notify('Choisis une seule texture pour modifier ce masque.')
  else bulk.value = Array.from(files)
}
async function batchReady(added: Job[], received = false) {
  closeSeries()
  jobs.value = [...added, ...jobs.value.filter((x) => !added.some((y) => y.id === x.id))]
  focusBatch(added[0].batch?.id)
  if (received && added.some(archived)) filters.value.past = true
  view.value = 'jobs'
  const many = added.length > 1
  notify(
    received
      ? 'Série déjà reçue. Aucune nouvelle préparation.'
      : added[0].step === 'draft'
        ? many
          ? added.length + ' brouillons enregistrés.'
          : 'Brouillon enregistré.'
        : many
          ? added.length + ' masques dans la file.'
          : 'Masque dans la file.',
  )
  await refresh()
}
const desktopItem = ref('')
const immediateStudio = ref(false)
function startSingle(id: string) {
  immediateStudio.value = true
  desktopItem.value = id
}
function hideStudio() {
  immediateStudio.value = false
  desktopItem.value = ''
}
const texturePicker = ref<HTMLInputElement>()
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
      imageError.value = 'Lien ou ID d’image invalide.'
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
      meshError.value = 'Lien ou ID de maillage invalide.'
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
  notify('Calendrier de la série actualisé.')
  await refresh()
}
const states: Record<Step, string> = {
  draft: 'Brouillon',
  scheduled: 'Programmé',
  checking: 'Vérification du modèle',
  upload: 'Envoi de l’image',
  texture: 'Traitement de l’image',
  mesh: 'Envoi du maillage',
  assemble: 'Copie dans UGC',
  verifying: 'Vérification de la sauvegarde',
  withdrawing: 'Retrait de la copie',
  ready: 'À soumettre dans Studio',
  archiving: 'Archivage en cours',
  archived: 'Dans old',
  error: 'À vérifier',
  cancelled: 'Annulé',
}
let timer = 0,
  live = true,
  readRevision = 0,
  refreshedAt = 0
function resumeQueue() {
  if (live && !document.hidden && !historyBusy.value && Date.now() - refreshedAt > 3000) void refresh()
}
watch(view, (v) => {
  if (v === 'jobs') resumeQueue()
})
async function refresh() {
  const revision = ++readRevision
  historyBusy.value = true
  try {
    const data = await api<Job[]>('jobs', undefined, group.id)
    if (revision === readRevision) {
      jobs.value = data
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
  filters.value = { ...initialQueue(), state: alert.kind, past: alert.kind === 'archived', order: 'recent' }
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
      ((view.value === 'jobs' && Date.now() - refreshedAt >= 60000) ||
        jobs.value.some(
          (x) =>
            !['ready', 'error', 'draft', 'cancelled', 'archived', 'scheduled'].includes(x.step) ||
            (x.step === 'scheduled' && x.due <= Date.now()) ||
            (x.nextCheck && Date.now() >= x.nextCheck),
        ))
    )
      void refresh()
  }, 7000)
})
onActivated(() => {
  live = true
  goToAlert()
  sharedTextures()
  if (!historyBusy.value) void refresh()
})
onDeactivated(() => (live = false))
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
    (original.filename || name.value || 'Texture').replace(/\.(png|jpe?g|webp)$/i, '') + '-ajustée.png'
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
    ? 'Brouillon'
    : s.due
      ? 'Préparation prévue le ' + zoneStamp(s.due, groupZone.value, true)
      : 'Préparation immédiate'
}
function hint(doc: MaskDraft) {
  if (doc.pending) return 'Réception à vérifier · ' + purpose(doc.pending)
  const kind = doc.edit ? 'Modification' : 'Nouveau masque'
  return kind + (doc.schedule ? ' · ' + doc.date.replace('T', ' ') + ' · ' + doc.zone : '')
}
function notePreview(note: LocalCopy<MaskDraft>) {
  if (note.parts[0]?.byteLength) return new Blob([note.parts[0]], { type: 'image/png' })
  const image = note.doc.texture || robloxId(note.doc.image)
  if (image && (image === template.value || masks.value.some((m) => m.texture === image)))
    return textureUrl(image)
}
async function keepAside() {
  if (!(await local.park()))
    throw Error('Impossible de mettre la saisie de côté. Enregistre-la en brouillon avant de continuer.')
}
function reveal(job: Job) {
  readRevision++
  historyBusy.value = false
  jobs.value = [job, ...jobs.value.filter((j) => j.id !== job.id)]
  filters.value = { ...initialQueue(), query: job.id, past: archived(job) }
  view.value = 'jobs'
  windowTop()
  notify('Déjà reçu. Voici la préparation enregistrée dans la file.')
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
    throw Error('Impossible de vérifier la réception. Réessaie.')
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
        throw Error('Ce masque ne se trouve plus dans la file. La copie reste sur cet appareil.')
      await local.flush()
      jobs.value = [job, ...jobs.value.filter((j) => j.id !== job.id)]
      const conflict = (job.revision || 0) !== edit.revision || !editableJob(job)
      if (conflict) retry = undefined
      editing.value = { job: { ...job, revision: edit.revision }, restore: keepDraft() }
      editConflict.value = conflict ? 'Cette préparation a changé.' : ''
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
    if (!retry) notify('Saisie récupérée sur cet appareil. Vérifie le masque et la date.')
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
      notify('Envoi non confirmé. Tu peux reprendre le même envoi.')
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
    if (schedule.value && !draft && (!due || due <= Date.now()))
      throw Error('Choisis une heure future valide.')
    const image = texture.value || actualImage.value || reuseImage.value || ''
    if (!blob.value && !image) throw Error('ID d’image Roblox invalide.')
    if (meshId.value && !robloxId(meshId.value)) throw Error('ID de maillage Roblox invalide.')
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
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
  if (pending.value) await finishSubmission()
}
async function finishSubmission() {
  const request = pending.value
  if (busy.value || !request) return
  busy.value = true
  try {
    // Put the exact identifiers on this device before dispatch. If local
    // storage is disabled, a normal server submission must still work.
    await nextTick()
    await Promise.race([activeWriter().flush(), new Promise((resolve) => window.setTimeout(resolve, 2200))])
    const job = await api<Job>('jobs', request, group.id)
    if (job.id !== request.id || job.profile !== group.id) throw Error('Vérification de la file incomplète.')
    activeWriter().clear()
    pending.value = undefined
    jobs.value = [job, ...jobs.value.filter((x) => x.id !== job.id)]
    if (editing.value) {
      cancelEdit()
      if (request.action === 'create' || !queue.value.results.some((j) => j.id === job.id)) focusBatch()
      await refresh()
      notify(
        request.action === 'create'
          ? 'Copie enregistrée en brouillon.'
          : job.step === 'draft'
            ? 'Brouillon mis à jour.'
            : 'Préparation mise à jour.',
      )
      return
    }
    clearNewForm()
    focusBatch()
    view.value = 'jobs'
    await refresh()
    notify(
      request.draft
        ? 'Brouillon enregistré dans le cloud.'
        : request.due
          ? 'Préparation programmée.'
          : 'Préparation envoyée au serveur.',
    )
  } catch (e) {
    const status = (e as Error & { status?: number }).status
    if (status && status >= 400 && status < 500) {
      pending.value = undefined
      if (status === 409 && request.action === 'edit') {
        editConflict.value = (e as Error).message
        await refresh()
      } else notify(e)
    } else void refresh()
  } finally {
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
    notify('Une modification est en cours. Termine-la avant de créer un autre masque.')
    return
  }
  if (pending.value || busy.value) {
    view.value = 'new'
    windowTop()
    notify('Vérifie l’envoi en cours avant de choisir une autre date.')
    return
  }
  zone.value = selection
  second.value = false
  date.value = prepareOn(day, selection)
  schedule.value = true
  view.value = 'new'
  windowTop()
  notify('Date choisie · ' + day.split('-').reverse().join('/') + '. Vérifie l’heure dans le formulaire.')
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
    err.value = 'Indique un ID ou un lien de catalogue.'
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
      throw Error('Sélectionne un accessoire de visage du groupe ' + group.groupName + '.')
    if (action.value === 'market' && x.onSale !== false)
      throw Error('Roblox doit confirmer que l’accessoire est hors vente.')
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
      throw Error('Choisis une heure future.')
    if (action.value === 'retry' && recover.value && !robloxId(recover.value))
      throw Error('L’identifiant de récupération est invalide.')
    if (action.value === 'market') {
      if (!confirm.value || !verified.value) throw Error('Vérifie la fiche et confirme la programmation.')
      await api('market', {
        confirm: group.group,
        id: verified.value.id,
        start: appointment(targetDate.value, targetZone.value, targetSecond.value),
      })
      notify('Demande de programmation acceptée par Roblox.')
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
      notify('File mise à jour.')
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
    notify('Copié.')
  } catch {
    notify('Sélectionne le texte pour le copier.', true)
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
      notify('Une modification est encore ouverte. Enregistre-la ou annule-la avant de continuer.')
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
      if (!response.ok) throw Error('Ce fichier est indisponible. Recharge la préparation.')
      return response
    }
    const image = !j.image && j.texture ? await (await read(j.texture)).blob() : undefined
    const shape = j.geometry && !j.mesh ? await (await read(j.geometry)).arrayBuffer() : undefined
    if (!edit && filled(captureForm())) await keepAside()
    if (edit) {
      await local.flush()
      if (!editableJob(j)) throw Error('La préparation a déjà commencé.')
      editing.value = { job: { ...j }, original: image, shape, restore: keepDraft() }
      editConflict.value = ''
    }
    resetModel()
    clearTexture()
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
      meshname.value = 'Maillage personnalisé'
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
  launch: 'Lancer ce brouillon',
  market: 'Programmer la remise en vente',
  archive: 'Archiver après soumission',
  cancel: 'Annuler la préparation',
  withdraw: 'Retirer la copie de la place',
  reschedule: 'Modifier la date',
  retry: 'Reprendre la préparation',
}
watch(itemId, () => {
  verified.value = undefined
  confirm.value = false
})
</script>
<template>
  <div class="workshop">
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
      @close="closeSeries"
      @done="batchReady"
    />
    <RemoteStudio
      v-if="desktopItem"
      :profile="group"
      :item="desktopItem"
      :direct="immediateStudio"
      :jobs="jobs"
      @close="hideStudio"
      @jobs="backToJobs"
    />
    <div class="heading">
      <div>
        <h1>Atelier UGC</h1>
        <p>Masques · Accessoires de visage pour {{ group.groupName }}</p>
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
          <Store /> <span>Mise en vente</span>
        </button>
        <button v-if="group.id === JAPAN && group.keys.place" @click="desktopItem = 'template'">
          <Monitor /><span>Studio distant</span>
        </button>
        <button class="primary" @click="view = view === 'new' ? 'jobs' : 'new'">
          <CalendarClock v-if="view === 'new'" /><Plus v-else /><span>{{
            view === 'new'
              ? 'File d’envoi' + (ongoing ? ' (' + ongoing + ')' : '')
              : editing
                ? 'Reprendre la modification'
                : 'Nouveau masque'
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
      <Clock /><span class="grow">Une saisie reste à vérifier sur cet appareil.</span>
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
        Voir les copies
      </button>
    </div>
    <Modal
      :title="seriesNotes.length ? 'Reprendre dans l’atelier' : 'Reprendre un masque'"
      v-if="recoverVisible"
      @close="recoverVisible = false"
    >
      <LocalNotes
        :notes="seriesNotes"
        :corrupt="seriesCorrupt"
        :busy="busy"
        title="Séries sur cet appareil"
        :hint="describeSeries"
        :preview="(s) => s.photos?.[0]?.()"
        :remove="seriesCopies.forget"
        :action="(d) => (d.pending ? 'Vérifier la série' : 'Reprendre la série')"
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
        :action="(d) => (d.pending ? 'Vérifier la file' : 'Reprendre la saisie')"
        @restore="recoverMask"
      />
      <p v-if="!notes.length && !corrupt && !seriesNotes.length && !seriesCorrupt" class="muted">
        Aucune saisie à reprendre.
      </p>
      <p v-else class="note">
        La reprise ne lance aucune préparation. Une programmation déjà enregistrée reste active.
      </p>
    </Modal>
    <div v-if="view === 'new' && pending && !busy" class="warn stack tight section">
      <span
        >Connexion interrompue pour « {{ pending.name }} ». {{ purpose(pending) }}. Vérifie la file ou
        reprends le même envoi pour éviter un doublon.
        <template v-if="unavailable && !storedHere">Garde cet onglet ouvert.</template>
      </span>
      <div class="row wraprow">
        <button @click="checkPending"><Check />Vérifier la file</button>
        <button @click="finishSubmission"><RefreshCw />Reprendre cet envoi</button>
      </div>
    </div>
    <div v-if="view === 'new' && editing" class="edit-note row wraprow section">
      <Pencil />
      <div class="grow">
        <b>Modification de « {{ editing.job.name }} »</b>
        <small v-if="editing.job.batch"
          >Masque {{ editing.job.batch.index }} sur {{ editing.job.batch.count }} · Modèle commun à la
          série</small
        >
        <small v-if="!outdated && !editConflict && editing.job.step === 'scheduled'"
          >Le départ du {{ zoneStamp(editing.job.due, groupZone, true) }} reste actif jusqu’à
          l’enregistrement.</small
        >
        <small class="edit-conflict" v-if="outdated || editConflict" role="alert">{{
          editConflict ||
          'Ce masque a changé ou sa préparation a commencé. Tu peux conserver ta saisie dans un nouveau brouillon.'
        }}</small>
      </div>
      <button :disabled="busy || !!pending" @click="cancelEdit"><X />Annuler la modification</button>
    </div>
    <div v-if="view === 'new'" class="workspace" :inert="busy || !!pending">
      <section class="card pad stack left">
        <div class="row between">
          <div class="row">
            <span class="symbol"><Box /></span>
            <div>
              <h2>{{ name || 'Modèle de la place UGC' }}</h2>
              <small>{{
                meshname || (remoteModel ? 'Mesh · ' + robloxId(meshId) : 'template · Handle · Mesh')
              }}</small>
            </div>
          </div>
          <span v-if="!checking && !previewError" class="tag good"
            ><Check /> {{ model || remoteModel ? 'Importé' : 'Chargé' }}</span
          >
        </div>
        <div v-if="checking || previewError" class="waiting-preview">
          <LoaderCircle v-if="checking" class="spin" /><Box v-else />
          <p>{{ checking ? 'Chargement depuis Roblox…' : previewError }}</p>
          <button
            v-if="!checking"
            @click="
              () => {
                imageError && (imageId = '')
                meshError && (meshId = '')
              }
            "
          >
            Retirer les ID en erreur
          </button>
        </div>
        <Viewer v-else :src="stableSrc" :model="model || remoteModel" :profile="group" :title="name" />
        <div class="row between textureActions">
          <small>Fais glisser pour tourner. Pince pour zoomer.</small>
          <button type="button" class="primary pickTexture" @click="texturePicker?.click()">
            <ImagePlus />{{ filename || actualImage || texture ? 'Changer' : 'Ajouter' }} la texture
          </button>
          <button class="plain" @click="showLibrary = true">
            <Images /> Bibliothèque ({{ masks.length }})
          </button>
        </div>
        <div class="row filebox">
          <img v-if="!imageId || actualImage" :src="stableSrc" alt="" class="thumb" decoding="sync" />
          <div class="grow">
            <b>{{
              filename ||
              (actualImage ? 'Image ' + actualImage : imageId ? 'Texture Roblox' : 'Texture du modèle')
            }}</b><small>{{
              actualImage || texture
                ? 'Image existante · aucun nouvel envoi'
                : filename
                  ? 'Appliquée à l’aperçu'
                  : imageError ||
                    (imageId ? 'Vérification de l’image…' : 'Ajoute une texture ou choisis un masque.')
            }}</small>
          </div>
          <button
            v-if="!checking && !previewError"
            class="fit-choice"
            @click="fitVisible = true"
            :aria-label="hasTexture ? 'Ajuster la texture' : 'Gabarit du masque'"
          >
            <SlidersHorizontal v-if="hasTexture" /><Grid3X3 v-else />
            {{ hasTexture ? 'Ajuster' : 'Gabarit' }}
          </button>
          <button
            v-if="hasTexture || filename || imageId"
            class="icon"
            @click="clearTexture"
            title="Retirer la texture"
          >
            <X />
          </button>
        </div>
        <small v-if="finding" role="status" class="row"
          ><LoaderCircle class="spin" />Recherche dans les images enregistrées…</small
        >
        <ReuseTexture
          v-else-if="matches.length"
          :matches="matches"
          v-model="preferredImage"
          :disabled="busy || !!pending"
        />
        <button class="plain" v-if="priorTexture" @click="undoAdjustment">
          <RotateCcw />Rétablir la texture d’origine
        </button>
        <details
          v-if="!editing?.job.batch"
          :open="showOptions"
          @toggle="showOptions = ($event.target as HTMLDetailsElement).open"
        >
          <summary class="row"><Settings2 /> Autre modèle ou ID Roblox <ChevronRight class="end" /></summary>
          <div class="stack tight">
            <label class="drop"
              ><FileBox /><strong>{{ meshname || 'Importer un OBJ ou GLB avec UV' }}</strong
              ><small>4 000 triangles maximum · ajusté à la taille du masque</small>
              <input
                type="file"
                accept=".glb,.obj"
                @change="loadMesh(($event.target as HTMLInputElement).files?.[0])"
              />
            </label>
            <p v-if="model && !profile.keys.mesh" class="note">
              Tu peux garder ce modèle en brouillon et le filmer. Pour l’envoyer dans UGC, ajoute la clé
              dédiée aux nouveaux maillages ou utilise l’ID d’un maillage Roblox existant.
            </p>
            <button v-if="model" @click="resetModel"><RotateCcw /> Rétablir le maillage du modèle</button>
            <label v-else>ID du maillage<input v-model.trim="meshId" :placeholder="MESH" /></label>
            <label v-if="!blob && !texture"
              >ID de l’image existante<input
                placeholder="ID ou lien · Image, Decal ou masque du groupe"
                v-model.trim="imageId"
            /></label>
            <small v-if="remoteModel"
              >La vue 3D est recentrée. L’essayage R6 et la vignette utilisent la taille d’origine du
              maillage.</small
            ><small v-if="actualImage && robloxId(imageId) !== actualImage"
              >Texture résolue automatiquement · {{ actualImage }}</small
            >
          </div>
        </details>
      </section>
      <form class="stack card pad" @submit.prevent="submit(!!editing && !schedule)">
        <div class="row between wraprow">
          <h2>{{ editing ? 'Modifier le masque' : 'Nouvel accessoire' }}</h2>
          <button v-if="!editing" type="button" class="plain bulk" :disabled="busy" @click="bulk = []">
            <Images />Plusieurs masques
          </button>
        </div>
        <label
          class="drop"
          :class="{ over: drag }"
          @dragover.prevent="drag = true"
          @dragleave.prevent="drag = false"
          @drop.prevent="chooseTextures($event.dataTransfer?.files)"
        >
          <ImagePlus /><strong>{{ filename ? 'Changer la texture' : 'Ajouter une texture' }}</strong
          ><small
            >Choisis, glisse ou colle une image PNG, JPG ou WebP · 1 024 px après conversion au maximum</small
          >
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
            >Nom de l’accessoire <small>{{ name.length }}/50</small></span
          ><input placeholder="Nom affiché sur Roblox" v-model="name" maxlength="50" required
        /></label>
        <label
          ><span class="row between"
            >Description <small>{{ description.length }}/1 000</small></span
          ><textarea rows="3" placeholder="Décris ton masque…" v-model="description" maxlength="1000" />
        </label>
        <button type="button" class="groupchoice" @click="showProfile = true">
          <img v-if="group.icon" class="thumb" :src="group.icon" />
          <div class="grow">
            <small>Groupe Roblox</small><b>{{ group.groupName }}</b>
          </div>
          <span class="tag gray">Face Accessory</span><ChevronRight />
        </button>
        <div class="stack tight">
          <h3>Préparer dans la place</h3>
          <div class="tabs timing">
            <button type="button" :class="{ active: !schedule }" @click="schedule = false">
              <Pencil v-if="editing" /><Send v-else />{{ editing ? 'Brouillon' : 'Maintenant' }}</button
            ><button type="button" :class="{ active: schedule }" @click="schedule = true">
              <Clock />Programmer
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
          ><input type="checkbox" v-model="autoArchive" />Archiver dans old après détection de la fiche</label
        >
        <p class="note" v-if="editing && !schedule">
          {{
            editing.job.step === 'scheduled'
              ? 'Enregistrer remet ce masque en brouillon et annule son départ programmé.'
              : 'Les modifications resteront en brouillon.'
          }}
          Aucune demande ne sera envoyée à Roblox.
        </p>
        <p class="note" v-else>
          Le serveur teste <b>template</b>,
          {{ actualImage || texture || reuseImage ? 'réutilise l’image Roblox' : 'envoie la texture' }} et
          sauvegarde la copie dans UGC. La première soumission et les éventuels frais se valident dans Studio.
          <span v-if="autoArchive"
            >Après vérification de la fiche et de la texture, la copie rejoint <b>old</b> à +3 studs.</span
          >
        </p>
        <div v-if="editing" class="stack tight">
          <template v-if="outdated || editConflict">
            <p class="warn">La version enregistrée a changé. Ta saisie peut être copiée en brouillon.</p>
            <button class="primary" type="button" :disabled="!ready" @click="submit(true, true)">
              <Copy />Garder une copie en brouillon
            </button>
          </template>
          <button v-else-if="schedule && !available" type="button" @click="access">
            <Settings2 />Configurer les accès
          </button>
          <button v-else class="primary" type="submit" :disabled="!ready">
            <LoaderCircle v-if="busy" class="spin" /><Check v-else />
            {{
              schedule
                ? 'Enregistrer et programmer'
                : editing.job.step === 'scheduled'
                  ? 'Remettre en brouillon'
                  : 'Enregistrer les modifications'
            }}
          </button>
          <button type="button" class="plain" @click="cancelEdit" :disabled="busy">
            Retour sans enregistrer
          </button>
        </div>
        <div v-else class="row actions">
          <button type="button" :disabled="!ready" @click="submit(true)">Brouillon</button>
          <button v-if="available" class="primary grow" :disabled="!ready">
            <LoaderCircle v-if="busy" class="spin" /><CloudUpload v-else />{{
              schedule ? 'Programmer' : 'Préparer dans UGC'
            }}
          </button>
          <button v-else type="button" class="primary grow" @click="access">
            <Settings2 /> {{ model && !profile.keys.mesh ? 'Configurer les maillages' : 'Connecter Roblox' }}
          </button>
        </div>
      </form>
    </div>
    <section v-else class="stack">
      <div class="row between wraprow">
        <div class="row">
          <h2>File d’envoi</h2>
          <button class="icon" title="Actualiser" @click="refresh">
            <RefreshCw :class="{ spin: historyBusy }" />
          </button>
          <button
            class="icon"
            title="Alertes sur cet appareil"
            aria-label="Alertes sur cet appareil"
            @click="manageAlerts"
          >
            <Bell />
          </button>
        </div>
        <label class="row"
          ><input type="checkbox" v-model="filters.past" /> Voir les archives et annulations</label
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
        <h2>Aucun résultat</h2>
        <button @click="focusBatch()">Réinitialiser la file</button>
      </div>
      <div v-else-if="!visible.length" class="empty card">
        <CalendarClock />
        <h2>Aucun masque en attente</h2>
        <p>Retrouve ici les brouillons, les préparations planifiées et les copies à soumettre.</p>
        <button @click="view = 'new'"><Plus />Créer un masque</button>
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
                Voir la série · {{ j.batch.index }} sur {{ j.batch.count }} <ChevronRight />
              </button>
              <small v-else-if="j.batch">Série · {{ j.batch.index }} sur {{ j.batch.count }}</small>
              <small
                >{{
                  j.step === 'draft'
                    ? 'Créé le ' + stamp(j.created)
                    : zoneStamp(j.due, groupZone, j.step === 'scheduled')
                }}
                · {{ group.groupName }} · Face Accessory</small
              >
            </div>
          </div>
          <span
            class="tag"
            :class="{ attention: j.step === 'error', good: j.step === 'archived' || j.step === 'ready' }"
            >{{ states[j.step] }}</span
          >
        </div>
        <JobHistory :job="j" :states="states" />
        <p
          v-if="j.verifiedVersion && (j.step === 'ready' || j.step === 'archived' || j.withdrew)"
          class="row wraprow"
        >
          <Check class="positive" /> {{ j.withdrew ? 'Retrait vérifié' : 'Sauvegarde vérifiée' }} ·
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
        <div v-if="j.step === 'ready'" class="note">
          <div v-if="returnToStudio === group.id && group.id === JAPAN" class="openStudio">
            <button type="button" class="primary" @click="desktopItem = 'template'">
              <Monitor />Reprendre la session
            </button>
            <small
              >Studio garde les masques déjà ouverts. Termine cette session avant d’en choisir
              d’autres.</small
            >
          </div>
          <div v-else-if="j.inspection?.bytes && group.id === JAPAN" class="openStudio">
            <div class="row wraprow">
              <button class="primary" @click="startSingle(j.id)"><Play /> Démarrer Studio</button>
              <button @click="desktopItem = j.id"><Monitor /> Options et autres masques</button>
            </div>
            <small
              >Session privée de 24 min maximum. Chaque minute entamée compte. Aucun Robux au
              démarrage.</small
            >
          </div>
          <span v-if="j.inspection?.bytes && group.id === JAPAN"
            >Dans le panneau Rayro, touche « Ouvrir l’envoi ». Tu peux aussi passer par Plugins → Envoi.</span
          >
          <span v-else>Dans la place UGC, sélectionne « {{ j.name }} » et ouvre « Save to Roblox ».</span>
          Choisis <b>Avatar Asset → Face Accessory</b> pour {{ group.groupName }}. Vérifie les frais et la
          miniature, <span v-if="!j.nextCheck">puis associe l’ID obtenu pour ranger cette copie.</span
          ><span v-else>puis laisse la recherche automatique vérifier la fiche.</span>
        </div>
        <p v-if="j.reason && ['error', 'ready'].includes(j.step)" class="warn">{{ j.reason }}</p>
        <div v-if="j.step === 'ready'" class="row between wraprow">
          <small>{{
            j.nextCheck
              ? 'Recherche pendant 7 jours · prochain contrôle ' + stamp(j.nextCheck)
              : 'Association manuelle de l’ID'
          }}</small><button @click="toggleArchive(j)">
            {{ j.nextCheck ? 'Arrêter la recherche' : 'Détecter automatiquement' }}
          </button>
        </div>
        <p v-if="j.step === 'archived'" class="positive">
          Workspace.old · Z = {{ j.archiveZ?.toFixed(2) }} ·
          <a target="_blank" rel="noopener" :href="'https://www.roblox.com/catalog/' + j.marketId"
            >Fiche Roblox <ArrowUpRight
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
            <Send /> Lancer
          </button>
          <button v-if="j.step === 'ready'" class="primary" @click="open('archive', j)">
            <Archive /> Archiver à +3 studs
          </button>
          <button
            class="ghost danger"
            v-if="j.step === 'ready' && j.verifiedVersion && !j.marketId"
            @click="open('withdraw', j)"
          >
            <Trash2 /> Retirer de la place
          </button>
          <button v-if="editableJob(j)" @click="reuse(j, true)"><Pencil />Modifier</button>
          <button v-if="j.step === 'scheduled'" @click="open('reschedule', j)"><Clock /> Reprogrammer</button>
          <button v-if="j.step === 'error'" @click="open('retry', j)"><RotateCcw /> Reprendre</button>
          <button
            class="primary"
            v-if="j.step === 'archived' && j.marketId"
            @click="
              () => {
                marketTarget = j
                marketVisible = true
              }
            "
          >
            <Store />Mise en vente
          </button>
          <button v-if="j.step !== 'cancelled'" @click="editDesign(j)">
            <Clapperboard />Créer une vidéo
          </button>
          <button @click="reuse(j)"><Copy /> Dupliquer</button>
          <button class="ghost" @click="copy(j.name)"><Copy /> Nom</button>
          <button class="ghost" v-if="j.description" @click="copy(j.description)">
            <Copy /> Description
          </button>
          <button class="ghost" v-if="j.image" @click="copy(j.image)"><Copy /> Image {{ j.image }}</button>
          <button
            class="ghost danger"
            v-if="['scheduled', 'error', 'draft'].includes(j.step)"
            @click="open('cancel', j)"
          >
            <Trash2 /> Retirer
          </button>
        </div>
      </div>
      <button v-if="queue.results.length > limit" @click="limit += 18">
        Afficher la suite · {{ queue.results.length - limit }} restants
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
    <Modal title="Masques de la place UGC" wide v-if="showLibrary" @close="showLibrary = false">
      <div class="stack">
        <input type="search" v-model="search" placeholder="Rechercher un masque…" />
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
          Cette entrée passera dans les annulations. Les images déjà envoyées à Roblox seront conservées.
        </p>
        <div v-if="action === 'withdraw'" class="stack">
          <p>
            Rayro retirera la copie préparée de Workspace après avoir vérifié son identifiant, sa texture, son
            maillage et sa caméra. Le modèle, les masques de <b>old</b> et l’image Roblox seront conservés.
          </p>
          <label class="row"
            ><input type="checkbox" v-model="confirm" /> Je n’ai pas soumis cette copie et je veux la retirer
            de la place UGC.</label
          >
        </div>
        <p v-if="action === 'archive'">
          Confirme le lien de l’accessoire que tu viens de soumettre. Le serveur déplacera la copie
          correspondante dans <b>old</b>, à 3 studs à droite du dernier masque.
        </p>
        <p class="note" v-if="action === 'market'">
          Cette action envoie à Roblox une date de vente pour un accessoire déjà publié et hors vente. Elle ne
          paie aucun frais de première publication.
        </p>
        <div v-if="['archive', 'market'].includes(action)" class="stack tight">
          <label
            >Lien ou ID de l’accessoire sur Roblox<input
              v-model.trim="itemId"
              placeholder="https://www.roblox.com/catalog/…"
          /></label>
          <button v-if="!verified" @click="verify" :disabled="busy || !itemId">Vérifier l’accessoire</button>
          <div v-else class="row">
            <img :src="verified.image" class="swatch" />
            <div>
              <b>{{ verified.name }}</b><small>{{ verified.creator }} · {{ verified.id }}</small>
            </div>
          </div>
          <label class="row" v-if="verified"
            ><input type="checkbox" v-model="confirm" /> Je confirme que c’est le bon accessoire.</label
          >
        </div>
        <label class="row" v-if="action === 'launch'"
          ><input type="checkbox" v-model="schedule" /> Programmer pour plus tard</label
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
            >{{ target.image ? 'ID du maillage' : 'ID de l’image' }} déjà créé, si disponible<input
              v-model="recover"
              inputmode="numeric"
          /></label>
          <label class="row"
            ><input v-model="confirm" type="checkbox" /> J’ai vérifié le Creator Hub avant de relancer.</label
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
          Configurer les accès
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
.edit-note {
  background: #f0edff;
  border: 1px solid #dcd7ff;
  border-radius: 15px;
  padding: 13px;
  color: #412e9c;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.edit-note .grow {
  flex-basis: 185px;
}
.edit-note .edit-conflict {
  color: #972d28;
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
  background: #f5f4fc;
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
  background: #f7f8fb;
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
  background: #f5f6fa;
}
.pickTexture {
  display: none;
}
@media (max-width: 850px) {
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
