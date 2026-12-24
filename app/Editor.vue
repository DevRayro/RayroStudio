<script setup lang="ts">
import {
  ref,
  shallowRef,
  computed,
  watch,
  onMounted,
  onUnmounted,
  onActivated,
  onDeactivated,
  nextTick,
} from 'vue'
import {
  Play,
  Pause,
  Plus,
  Clapperboard,
  LayoutGrid,
  Trash2,
  Copy,
  Save,
  FolderOpen,
  Music2,
  Camera,
  Shirt,
  Box,
  Type,
  ArrowLeft,
  ArrowRight,
  Undo2,
  Redo2,
  Download,
  LoaderCircle,
  Search,
  Check,
  X,
  ChevronRight,
  History,
  Link2,
  Scissors,
  RotateCcw,
  Expand,
  Shrink,
  CloudCheck,
  CloudDownload,
  CloudUpload,
  MonitorSmartphone,
  Settings2,
  Sparkles,
  Image as ImageIcon,
  ArrowUpRight,
  SkipBack,
  Share2,
  RefreshCw,
  SlidersHorizontal,
} from '@lucide/vue'
import {
  api,
  profile,
  catalog,
  catalogLoading,
  catalogError,
  loadCatalog,
  masks,
  template,
  pendingDesign,
  pendingBatch,
  pendingItem,
  pendingAlert,
  sharedMedia,
  showProfile,
  configureKey,
  textureUrl,
  notify,
  message,
  stamp,
  fileUrl,
  file,
  download,
  navigate,
} from './state'
import { commonLink } from './receive'
import { videoNotice } from '../shared/alerts'
import { MESH, type Job, type Product, type DocumentItem, type Mask } from '../shared/model'
import {
  clip,
  card,
  priceFor,
  attach,
  looks,
  size,
  total,
  seconds,
  position,
  removeClip,
  type Film,
  type Clip,
  type EditItem,
  type Layer,
} from './film'
import { png, disposeTree, loadImage } from './mesh'
import { sources, torsoById, rigidKinds, r6Layer } from './imports'
import type { Wardrobe } from '../worker/library'
import { Renderer, encode } from './renderer'
import Modal from './Modal.vue'
import MaskSeries from './MaskSeries.vue'
import Finder from './Finder.vue'
import Tempo from './Tempo.vue'
import Board from './Board.vue'
import CameraControls from './CameraControls.vue'
import ProjectVersions from './ProjectVersions.vue'
import LocalNotes from './LocalNotes.vue'
import { useLocalCopies } from './localCopies'
import type { Copy as LocalCopy } from './scratch'
import BackdropControls from './BackdropControls.vue'
import { copyBackdrop } from '../shared/backdrop'
import { divideShot, copyCamera } from '../shared/motion'
import CloudVideos from './CloudVideos.vue'
import { useCloudVideo } from './cloudVideo'
import { videoProblem, exportLimit } from '../shared/renders'
import type { MaskShot } from './sequence'

const group = profile.value
const cloud = useCloudVideo(group.id)
const {
  list: videos,
  entries: exportsList,
  active: activeVideo,
  changing: submitting,
  error: cloudError,
  pending: unconfirmed,
} = cloud
const background = ref(false)
const project = ref<Film>({ format: '9:16', clips: [clip()] })
const id = ref<string>(crypto.randomUUID()),
  name = ref('Nouveau montage'),
  version = ref(0)
const index = ref(0),
  time = ref(0),
  current = computed(() => project.value.clips[index.value] || project.value.clips[0])
const length = computed(() => total(project.value))
const linkField = ref<HTMLInputElement>()
const stage = ref<HTMLCanvasElement>(),
  playing = ref(false),
  failure = ref(''),
  buffering = ref(false)
const expanded = ref(false)
const cameraEdge = ref<'start' | 'end' | null>(null)
const previewClip = ref(false)
let previewUntil = 0
const cameraPoint = computed(() =>
  cameraEdge.value === 'end' && current.value.destination ? current.value.destination : current.value,
)
const previewDialog = ref<HTMLDialogElement>()
const expandButton = ref<HTMLButtonElement>()
async function togglePreview() {
  if (expanded.value) {
    previewDialog.value?.close()
    return
  }
  expanded.value = true
  await nextTick()
  if (!editing || !expanded.value) return
  previewDialog.value?.showModal()
  expandButton.value?.focus({ preventScroll: true })
  if (!playing.value) void repaint()
}
async function closePreview() {
  expanded.value = false
  await nextTick()
  if (!editing) return
  expandButton.value?.focus({ preventScroll: true })
  if (!playing.value) void repaint()
}
const modal = ref(''),
  panel = ref('style'),
  mobile = ref('style'),
  search = ref(''),
  link = ref(''),
  source = ref('catalog')
const adding = ref(false),
  editorErr = ref(''),
  mode = ref('auto')
const designs = ref<Job[]>([]),
  designLoading = ref(false)
const projects = ref<DocumentItem[]>([]),
  saving = ref(false),
  synced = ref(''),
  saveIssue = ref(''),
  removeId = ref('')
const previousProject = ref<DocumentItem>()
const recovered = ref(0)
const local = useLocalCopies<DocumentItem>(group.id, 'montage')
const localSource = shallowRef<LocalCopy<DocumentItem>>()
const { notes, unavailable, stored, corrupt } = local
const loadIssue = ref(''),
  waitingForNetwork = ref(false)
let retryTimer = 0,
  retries = 0,
  disposed = false
const removeBusy = ref(false)
watch(modal, (value) => {
  if (value === 'projects') void local.refresh()
  if (value !== 'projects') {
    previousProject.value = undefined
    removeId.value = ''
  }
})
const undoStack = shallowRef<string[]>([]),
  redoStack = shallowRef<string[]>([])
const moving = ref(-1),
  selectedObject = ref(''),
  slotOptions: EditItem['slot'][] = ['Tête', 'Visage', 'Torse', 'Dos', 'Taille', 'Épaules', 'Main']
const track = ref<HTMLAudioElement>(),
  audioBusy = ref(false)
const quality = ref(720),
  fps = ref(30),
  progress = ref(0),
  rendering = ref(false),
  outputUrl = ref(''),
  outputFile = shallowRef<File>(),
  exportError = ref('')
const tabs = [
  { key: 'style', label: 'Tenue', icon: Shirt },
  { key: 'camera', label: 'Caméra', icon: Camera },
  { key: 'text', label: 'Texte', icon: Type },
  { key: 'sound', label: 'Son', icon: Music2 },
]
const colors = [
  ['top', 'Haut'],
  ['pants', 'Bas'],
  ['skin', 'Tête'],
  ['arms', 'Bras'],
] as const
const options = [
  ['cut', 'Coupe'],
  ['fade', 'Fondu noir'],
  ['flash', 'Flash'],
  ['push', 'Balayage'],
]
const angles = [
  ['static', 'Fixe'],
  ['idle', 'Repos'],
  ['walk', 'Marche'],
  ['wave', 'Salut'],
  ['spin', 'Rotation'],
  ['float', 'Flottement'],
]
const torsos = [
  ['classic', 'Normal'],
  ['woman', 'Woman'],
  ['girl', 'Girl'],
] as const
const layers = [
  ['shirt', 'Chemise'],
  ['pants', 'Pantalon'],
  ['graphic', 'T-shirt'],
] as const
const wearBusy = ref('')
async function dress(layer: Layer, input: HTMLInputElement) {
  const upload = input.files?.[0]
  if (!upload) return
  const c = current.value
  const previous = c.clothing?.[layer]
  input.value = ''
  wearBusy.value = layer
  pause()
  try {
    const image = await png(upload)
    const header = new DataView(await image.slice(0, 24).arrayBuffer())
    if (layer !== 'graphic' && Math.abs(header.getUint32(16) / header.getUint32(20) - 585 / 559) > 0.01)
      throw Error('Choisis un gabarit Roblox classique de 585 × 559 px.')
    const attachment = { file: await file(image, 'image', group.id), name: upload.name.slice(0, 100) }
    if (disposed || !project.value.clips.includes(c) || c.clothing?.[layer] !== previous)
      throw Error('La tenue a changé pendant le chargement. Choisis à nouveau le vêtement.')
    remember()
    c.clothing = { ...c.clothing, [layer]: attachment }
    remember()
  } catch (e) {
    notify(e)
  } finally {
    wearBusy.value = ''
  }
}
function undress(layer: Layer) {
  remember()
  if (current.value.clothing) delete current.value.clothing[layer]
  remember()
}
function changeTorso(value: Clip['torso']) {
  remember()
  current.value.torso = value
  current.value.classicArms = false
  remember()
}
const json = computed(() => JSON.stringify(project.value))
const normalizedName = computed(() => name.value.trim() || 'Nouveau montage')
const dirty = computed(() => synced.value !== json.value + normalizedName.value)
const savedClips = computed(() =>
  projects.value.flatMap((p) =>
    p.data.clips.filter((x: Clip) => !x.card).map((c: Clip) => ({ clip: c, name: p.name })),
  ),
)
const editable = computed(() =>
  current.value.items.find(
    (x) => (x.mode === 'object' || x.mode === 'rigid') && selectedObject.value === x.id,
  ),
)
const allItems = computed(() => {
  const items: Array<Product & { texture?: string }> = catalog.value.map((x) => ({
    ...x,
    texture: masks.value.find((m) => m.id === x.id)?.texture,
  }))
  for (const m of masks.value)
    if (!items.find((x) => x.texture === m.texture))
      items.push({
        id: m.id || 'mask-' + m.texture,
        name: m.name,
        image: textureUrl(m.texture),
        texture: m.texture,
        kind: 42,
        price: null,
      })
  return items
})
const available = computed(() => {
  const q = search.value.toLowerCase().trim()
  return allItems.value.filter((x) => !q || (x.name + ' ' + x.id).toLowerCase().includes(q))
})
const strip = ref<HTMLDivElement>()
watch(
  [index, () => current.value?.id],
  () => {
    const container = strip.value
    const tile = container?.querySelector<HTMLElement>('button.selected')
    if (!container || !tile) return
    const bounds = container.getBoundingClientRect()
    const { left, right } = tile.getBoundingClientRect()
    if (left < bounds.left) container.scrollLeft += left - bounds.left - 10
    if (right > bounds.right) container.scrollLeft += right - bounds.right + 10
  },
  { flush: 'post' },
)
let renderer: Renderer | undefined,
  revision = 0,
  raf = 0,
  startTime = 0,
  lastRefresh = 0,
  controller: AbortController | undefined
let playRun = 0,
  editing = true,
  dragOrigin = 0,
  dragAngle = 0,
  autosave = 0,
  snapshotTimer = 0,
  prev = '',
  suppress = false

function snapshot() {
  if (!prev || prev === json.value) return
  undoStack.value = [...undoStack.value.slice(-34), prev]
  redoStack.value = []
  prev = json.value
}
function remember() {
  clearTimeout(snapshotTimer)
  snapshot()
}
function restore(back: boolean) {
  remember()
  const from = back ? undoStack : redoStack,
    to = back ? redoStack : undoStack
  if (!from.value.length) return
  const next = from.value.at(-1)!
  to.value = [...to.value, json.value]
  from.value = from.value.slice(0, -1)
  prev = next
  project.value = JSON.parse(next)
  choose(Math.min(index.value, project.value.clips.length - 1))
}
watch(json, () => {
  clearTimeout(snapshotTimer)
  if (!suppress) snapshotTimer = window.setTimeout(snapshot, 300)
  if (editing && !playing.value) void repaint()
})
watch([json, name], () => {
  clearTimeout(autosave)
  if (dirty.value && message.value === 'Montage enregistré dans le cloud.') message.value = ''
  if (!suppress) {
    if (dirty.value)
      local.update(() => ({
        doc: {
          id: id.value,
          version: version.value,
          name: normalizedName.value,
          modified: Date.now(),
          data: JSON.parse(json.value),
        },
      }))
    else if (!saving.value) local.clear()
  }
  if (dirty.value && !suppress && !saveIssue.value && name.value.trim())
    autosave = window.setTimeout(() => save(false), version.value ? 1200 : 2200)
})
async function repaint() {
  if (!renderer || rendering.value || !editing) return
  const rev = ++revision
  try {
    const [w, h] = size(
      project.value.format,
      expanded.value ? 900 : project.value.format === '9:16' ? 450 : 640,
    )
    renderer.resize(w, h)
    const pos = position(project.value, time.value)
    await renderer.prepare(pos.c)
    if (rev !== revision) return
    const edge = !playing.value && cameraEdge.value
    const initial = !playing.value && pos.fraction * pos.c.duration < 0.01
    const previewTitle = initial && pos.c.card && pos.c.transition !== 'cut'
    const fraction = edge
      ? edge === 'end'
        ? 1
        : 0
      : previewTitle
        ? Math.min(0.5, 0.52 / pos.c.duration)
        : pos.fraction
    renderer.render(pos.c, fraction, time.value, !!edge || (initial && !pos.c.card))
    failure.value = ''
  } catch (e) {
    if (rev === revision) {
      failure.value = (e as Error).message
      pause()
    }
  }
}
function pause() {
  previewClip.value = false
  playRun++
  buffering.value = false
  playing.value = false
  cancelAnimationFrame(raf)
  track.value?.pause()
}
function audioSync(start = false) {
  if (!track.value || !project.value.audio) return
  const audio = track.value
  const fade = project.value.audio.fade ?? 0.3
  const factor = fade ? Math.min(1, time.value / fade, (length.value - time.value) / fade) : 1
  audio.volume = project.value.audio.volume * Math.max(0, factor)
  if (Number.isFinite(audio.duration))
    audio.currentTime = (time.value + project.value.audio.offset) % audio.duration
  if (start) audio.play().catch(() => notify('Lecture audio bloquée par le navigateur.', true))
}
async function tick(t: number) {
  if (!playing.value) return
  if (t - lastRefresh < 1000 / 32) {
    raf = requestAnimationFrame(tick)
    return
  }
  lastRefresh = t
  time.value = Math.min(length.value, Math.max(0, (t - startTime) / 1000))
  if (previewClip.value && time.value >= previewUntil) {
    showCamera('end')
    return
  }
  const pos = position(project.value, time.value)
  index.value = pos.index
  const mix = project.value.audio
  if (mix && track.value) {
    const fade = mix.fade ?? 0.3
    track.value.volume =
      mix.volume *
      (fade ? Math.max(0, Math.min(1, time.value / fade, (length.value - time.value) / fade)) : 1)
  }
  const run = playRun
  // Pause the clock and soundtrack while the next outfit downloads on a slow connection.
  const loading = renderer && !renderer.has(pos.c)
  const before = performance.now()
  if (loading) {
    buffering.value = true
    track.value?.pause()
  }
  await repaint()
  if (run !== playRun || !playing.value) return
  if (loading) {
    buffering.value = false
    startTime += performance.now() - before
    audioSync(true)
  }
  if (time.value >= length.value) {
    pause()
    return
  }
  if (playing.value) raf = requestAnimationFrame(tick)
}
function play() {
  if (playing.value) {
    pause()
    return
  }
  if (cameraEdge.value === 'end') choose(index.value)
  cameraEdge.value = null
  if (time.value >= length.value - 0.01) {
    time.value = 0
    index.value = 0
  }
  startTime = performance.now() - time.value * 1000
  playing.value = true
  audioSync(true)
  raf = requestAnimationFrame(tick)
}
function seek(t: number) {
  pause()
  cameraEdge.value = null
  time.value = Math.max(0, Math.min(t, length.value))
  index.value = position(project.value, time.value).index
  audioSync()
  void repaint()
}
function choose(i: number) {
  selectedObject.value = ''
  seek(project.value.clips.slice(0, i).reduce((a, c) => a + c.duration, 0) + 0.001)
}
function openBoard() {
  pause()
  modal.value = 'board'
}
function applyBoard(clips: Clip[], focus: string, changed: boolean) {
  if (changed) {
    remember()
    project.value.clips = clips
    remember()
  }
  choose(
    Math.max(
      0,
      project.value.clips.findIndex((c) => c.id === focus),
    ),
  )
  modal.value = ''
  if (changed) notify('Montage mis à jour. Annuler rétablit les plans précédents.')
}
function showCamera(edge: 'start' | 'end') {
  pause()
  cameraEdge.value = edge
  const start = project.value.clips.slice(0, index.value).reduce((s, c) => s + c.duration, 0)
  time.value = start + (edge === 'end' ? current.value.duration - 0.0001 : 0)
  audioSync()
  void repaint()
}
function previewMotion() {
  if (previewClip.value) {
    pause()
    return
  }
  showCamera('start')
  previewUntil = time.value + current.value.duration
  play()
  previewClip.value = true
}
function resetCamera() {
  if (current.value.card) return
  remember()
  const c = current.value
  Object.assign(c, { angle: 0, zoom: 1, tilt: 0, focus: 'body', turns: 0, movement: 'still' })
  delete c.destination
  delete c.segment
  showCamera('start')
  remember()
}
const severalOutfits = computed(() => project.value.clips.filter((c) => !c.card).length > 1)
function applyBackdrops() {
  pause()
  remember()
  for (const c of project.value.clips) if (c !== current.value && !c.card) copyBackdrop(c, current.value)
  remember()
  notify('Fond appliqué aux tenues. Les cadrages restent identiques.')
}
function applyCameras() {
  remember()
  for (const c of project.value.clips) copyCamera(c, current.value)
  remember()
  notify('Cadrage appliqué à toutes les tenues.')
}
function add(c?: Clip) {
  if (project.value.clips.length >= 60) {
    notify('Maximum de 60 tenues par montage.', true)
    return
  }
  remember()
  const n = project.value.clips.length
  const next: Clip = c ? JSON.parse(JSON.stringify(c)) : clip(n)
  next.id = crypto.randomUUID()
  if (c) next.title = (next.title + ' · copie').slice(0, 44)
  project.value.clips.splice(index.value + 1, 0, next)
  choose(index.value + 1)
  remember()
}
function erase() {
  remember()
  removeClip(project.value, index.value)
  choose(Math.min(index.value, project.value.clips.length - 1))
  remember()
  notify('Tenue supprimée. Utilise Annuler pour la récupérer.')
}
function move(from: number, to: number) {
  if (from < 0 || to < 0 || to >= project.value.clips.length || from === to) return
  remember()
  const [m] = project.value.clips.splice(from, 1)
  project.value.clips.splice(to, 0, m)
  choose(to)
  remember()
}
function split() {
  const { c, fraction } = position(project.value, time.value)
  if (
    fraction * c.duration < 0.49 ||
    (1 - fraction) * c.duration < 0.49 ||
    project.value.clips.length >= 60
  ) {
    notify('Place le curseur à au moins 0,5 s de chaque extrémité.', true)
    return
  }
  remember()
  let rest: Clip
  try {
    rest = divideShot(c, fraction)
  } catch (e) {
    notify(e)
    return
  }
  project.value.clips.splice(index.value + 1, 0, rest)
  choose(index.value + 1)
  remember()
}
function down(e: PointerEvent) {
  pause()
  stage.value!.setPointerCapture(e.pointerId)
  dragOrigin = e.clientX
  if (current.value.destination && !cameraEdge.value) showCamera('start')
  dragAngle = cameraPoint.value.angle
}
function turn(e: PointerEvent) {
  if (!stage.value?.hasPointerCapture(e.pointerId)) return
  const deg = dragAngle + (e.clientX - dragOrigin) * 1.1
  cameraPoint.value.angle = Math.round(((((deg + 180) % 360) + 360) % 360) - 180)
}
function preset(n: number) {
  const { name, ...data } = looks[n]
  Object.assign(current.value, data, { arms: data.skin })
}
function openPanel(p: string) {
  mobile.value = p
  if (p !== 'library') panel.value = p
  if (p === 'camera' && !current.value.card && !playing.value && !cameraEdge.value) showCamera('start')
  if (innerWidth <= 860)
    nextTick(() =>
      document.querySelector('.mobiletools')?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    )
}
type Picked = Product & { texture?: string; privateFile?: string; modelFile?: string }
function displayItem(c: Clip) {
  return c.card
    ? c.picture
    : c.items.find((x) => x.mode === 'mask')?.image || c.items[0]?.image || c.clothing?.shirt?.thumb || ''
}
const progressImport = ref('')
const autoPrice = computed(() => priceFor({ ...current.value, price: '' }))
const skinTones = ['#fce5d2', '#ffcf9f', '#e9ae83', '#c28c68', '#8d583b', '#54382e', '#e5e4df']
function skinTone(hex: string) {
  const c = current.value
  remember()
  if (c.pants === c.skin) c.pants = hex
  if (c.top === c.skin) c.top = hex
  c.skin = hex
  c.arms = hex
  remember()
}
async function matchSkin() {
  const m = current.value.items.find((x) => x.mode === 'mask')
  if (!m) return
  try {
    const img = await loadImage(m.privateFile ? fileUrl(m.privateFile) : textureUrl(m.texture!))
    const sample = document.createElement('canvas')
    sample.width = sample.height = 64
    const ctx = sample.getContext('2d')!
    ctx.drawImage(img, 0, 0, 64, 64)
    const pixels = ctx.getImageData(0, 0, 64, 64).data
    const bins = new Map<number, number[]>()
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b, a] = pixels.subarray(i, i + 4)
      if (a < 200 || r + g + b < 42) continue
      const k = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
      const bin = bins.get(k) || [0, 0, 0, 0]
      bin[0] += r
      bin[1] += g
      bin[2] += b
      bin[3]++
      bins.set(k, bin)
    }
    const best = [...bins.values()].sort((a, b) => b[3] - a[3])[0]
    if (!best) throw Error('Aucune couleur dominante.')
    if (current.value.items.includes(m))
      skinTone(
        '#' +
          best
            .slice(0, 3)
            .map((n) =>
              Math.round(n / best[3])
                .toString(16)
                .padStart(2, '0'),
            )
            .join(''),
      )
  } catch (e) {
    notify(e)
  }
}
function titleCard(type: 'intro' | 'outro') {
  if (project.value.clips.length >= 60) {
    notify('Maximum de 60 plans par montage.', true)
    return
  }
  remember()
  const at = type === 'intro' ? 0 : project.value.clips.length
  project.value.clips.splice(at, 0, card(type, group.groupName, group.icon))
  choose(at)
  remember()
  openPanel('text')
}
let pictureRevision = 0
async function picture(input: HTMLInputElement) {
  const f = input.files?.[0],
    c = current.value
  input.value = ''
  if (!f) return
  const request = ++pictureRevision
  const original = c.picture
  try {
    const url = fileUrl(await file(await png(f), 'image', group.id))
    if (request !== pictureRevision || disposed) return
    if (c.picture !== original || !project.value.clips.includes(c))
      throw Error('La carte a changé pendant le chargement de la photo.')
    c.picture = url
  } catch (e) {
    notify(e)
  }
}
function duplicateToAll() {
  remember()
  const { pose, duration, transition } = current.value
  for (const c of project.value.clips) if (!c.card) Object.assign(c, { pose, duration, transition })
  choose(index.value)
  remember()
}

const failures = ref<string[]>([])
function baseItem(p: Picked, kind: EditItem['mode']): EditItem {
  return {
    id: p.id,
    name: p.name,
    image: p.image || '',
    kind: p.kind,
    price: p.price,
    mode: kind,
    texture: p.texture,
    privateFile: p.privateFile,
    modelFile: p.modelFile,
    slot: attach(p.kind),
    y: 0,
    z: 0,
    scale: 1,
    angle: 0,
  }
}
async function checkWearable(p: Product) {
  if (!editing || profile.value.id !== group.id) throw Error('Profil modifié. Rouvre la recherche.')
  const probe = JSON.parse(JSON.stringify(current.value)) as Clip
  await applyTo(probe, allItems.value.find((x) => x.id === p.id) || p, 'auto', true)
}
async function applyTo(c: Clip, p: Picked, method: string, previewOnly = false) {
  const torso = torsoById.get(p.id)
  if (torso && method !== 'poster') {
    c.torso = torso
    c.classicArms = false
    return
  }
  if (p.kind === 27 && method !== 'poster')
    throw Error('Ce torse ne fait pas partie des modèles R6 disponibles.')
  const layer = r6Layer[p.kind]
  if (layer && method !== 'poster') {
    const { clothing, clothingPng } = await import('./wardrobe')
    if (previewOnly) {
      await clothingPng(p)
      return
    }
    const entry = await clothing(p, group.id)
    if (layer === 'face') {
      c.face = entry
      c.items = c.items.filter((i) => i.mode !== 'mask')
    } else c.clothing = { ...c.clothing, [layer]: entry }
    return
  }
  const texture = p.texture || masks.value.find((m) => m.id === p.id)?.texture
  let entry: EditItem
  if (method === 'poster') {
    if (!p.image) throw Error('Cet objet ne propose pas de vignette.')
    entry = baseItem(p, 'poster')
  } else if (texture || p.privateFile) {
    entry = baseItem({ ...p, texture }, 'mask')
    if (!entry.image) entry.image = texture ? textureUrl(texture) : fileUrl(p.privateFile!)
    c.face = undefined
  } else {
    if (!rigidKinds.has(p.kind)) throw Error('Type incompatible avec le mannequin R6.')
    try {
      const { inspect, mounted } = await import('./wardrobe')
      entry = { ...baseItem(p, 'rigid'), mount: await inspect(p.id) }
      const test = await mounted(entry)
      disposeTree(test)
    } catch (error) {
      if (!group.keys.catalog) throw error
      entry = baseItem(p, 'object')
      if (renderer) {
        await renderer.prepare({ ...c, items: [entry] })
        void repaint()
      }
    }
  }
  const items = c.items.filter(
    (it) => it.id !== entry.id && (!['poster', 'mask'].includes(entry.mode) || it.mode !== entry.mode),
  )
  if (items.length >= 24) throw Error('Il y a déjà 24 objets sur cette tenue.')
  c.items = [...items, entry]
}
async function importItem(chosen?: Picked | Picked[], forceEquip = false) {
  if (adding.value) return
  if (current.value.card) {
    notify('Choisis une tenue dans la timeline pour équiper un objet.', true)
    return
  }
  pause()
  remember()
  adding.value = true
  editorErr.value = ''
  failures.value = []
  const target = current.value,
    method = forceEquip ? 'auto' : mode.value
  const next = JSON.parse(JSON.stringify(target)) as Clip
  const original = JSON.stringify(target)
  const problems: string[] = []
  let count = 0,
    skipped = 0
  async function addItem(p: Picked) {
    try {
      progressImport.value = p.name
      await applyTo(next, p, method)
      count++
    } catch (e) {
      problems.push(p.name + ' · ' + (e as Error).message)
    }
  }
  try {
    if (Array.isArray(chosen)) {
      for (const piece of chosen) {
        if (!editing || profile.value.id !== group.id)
          throw Error('Ajout interrompu après le changement de page.')
        await addItem(allItems.value.find((x) => x.id === piece.id) || piece)
      }
    } else if (chosen) await addItem(chosen)
    else
      for (const input of sources(link.value)) {
        if (!editing || profile.value.id !== group.id)
          throw Error('Import interrompu après le changement de page.')
        progressImport.value = input.id
        try {
          if (input.type !== 'item') {
            const outfit = await api<Wardrobe>(
              'wardrobe?type=' + input.type + '&id=' + input.id,
              undefined,
              group.id,
            )
            const ids = outfit.assets.map((x) => x.id)
            if (!ids.length && !Object.keys(outfit.colors).length)
              throw Error('Cette tenue ne contient aucun élément compatible R6.')
            Object.assign(next, outfit.colors, { title: outfit.name })
            skipped += outfit.skipped
            for (const piece of outfit.assets) {
              if (!editing || profile.value.id !== group.id) break
              await addItem(catalog.value.find((x) => x.id === piece.id) || piece)
            }
            if (!ids.length) count++
          } else {
            const id = input.id
            const design = designs.value.find((j) => j.marketId === id)
            if (
              design &&
              method === 'auto' &&
              (design.texture || installedImage(design)) &&
              (!design.mesh || design.mesh === MESH || design.geometry)
            ) {
              const pic = previewDesign(design)
              await addItem({
                id,
                name: design.name,
                kind: 42,
                price: catalog.value.find((x) => x.id === id)?.price ?? null,
                image: pic || '',
                privateFile: design.texture,
                texture: installedImage(design) || undefined,
                modelFile: design.geometry,
              })
              continue
            }
            const local = allItems.value.find((x) => x.id === id)
            if (torsoById.has(id) && method !== 'poster')
              await addItem({ id, name: 'Torse R6', kind: 27, price: null, image: '' })
            else await addItem(local || (await api<Product>('item?id=' + id, undefined, group.id)))
          }
        } catch (e) {
          problems.push(input.id + ' · ' + (e as Error).message)
        }
      }
    if (
      !editing ||
      profile.value.id !== group.id ||
      current.value.id !== target.id ||
      JSON.stringify(target) !== original
    )
      throw Error('La tenue a changé. Relance l’ajout sur la tenue voulue.')
    if (count) {
      Object.assign(target, next)
      selectedObject.value = ''
      if (!chosen && !problems.length) link.value = ''
      remember()
      if (innerWidth <= 860 && !problems.length)
        document.querySelector('.monitor')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      notify(
        count === 1
          ? method === 'poster'
            ? 'Vignette ajoutée.'
            : 'Tenue mise à jour.'
          : count + ' éléments ajoutés.',
      )
    }
    if (skipped) problems.push(skipped + ' éléments du profil ne sont pas repris sur ce R6.')
    failures.value = problems
    if (problems.length) editorErr.value = count ? 'Import partiel' : 'Ajout impossible'
  } catch (e) {
    editorErr.value = (e as Error).message
  } finally {
    progressImport.value = ''
    adding.value = false
  }
}
async function privateMask(input: HTMLInputElement) {
  const img = input.files?.[0]
  if (!img) return
  input.value = ''
  const target = current.value
  try {
    const id = await file(await png(img), 'image', group.id)
    if (disposed || !editing || profile.value.id !== group.id || target !== current.value)
      throw Error('La tenue active a changé. Choisis à nouveau le masque.')
    mode.value = 'auto'
    await importItem({
      id,
      name: img.name.slice(0, 100),
      kind: 42,
      price: null,
      image: fileUrl(id),
      privateFile: id,
    })
  } catch (e) {
    notify(e)
  }
}

function installedImage(j: Job) {
  return j.image && (j.image === template.value || masks.value.some((m) => m.texture === j.image))
    ? j.image
    : ''
}
function previewDesign(j: Job) {
  return j.texture
    ? fileUrl(j.texture)
    : installedImage(j)
      ? textureUrl(j.image!)
      : catalog.value.find((x) => x.id === j.marketId)?.image
}
const maskChoices = computed(() => {
  const choices: MaskShot[] = []
  for (const product of allItems.value) {
    if (!product.texture) continue
    const item = baseItem(product, 'mask')
    if (!item.image) item.image = textureUrl(product.texture)
    choices.push({ source: 'collection', item })
  }
  for (const j of designs.value) {
    const texture = installedImage(j) || undefined
    if ((!j.texture && !texture) || (j.mesh && j.mesh !== MESH && !j.geometry)) continue
    const product = catalog.value.find((p) => p.id === j.marketId)
    choices.push({
      source: 'workshop',
      jobId: j.id,
      item: baseItem(
        {
          id: j.marketId || j.id,
          kind: 42,
          name: j.name,
          image: product?.image || previewDesign(j) || '',
          price: product?.price ?? null,
          texture,
          privateFile: j.texture,
          modelFile: j.geometry,
        },
        'mask',
      ),
    })
  }
  return choices
})
const initialSeries = ref<string[]>([])
function openSeries() {
  initialSeries.value = []
  pause()
  void loadDesigns()
  modal.value = 'series'
}
function insertSeries(clips: Clip[], start: number) {
  remember()
  project.value.clips = clips
  modal.value = ''
  choose(start)
  remember()
  if (innerWidth <= 860)
    nextTick(() => document.querySelector('.monitor')?.scrollIntoView({ block: 'start' }))
  notify('Série ajoutée. Chaque plan reste modifiable.')
}
async function loadDesigns() {
  if (designLoading.value) return
  designLoading.value = true
  try {
    const list = await api<Job[]>('jobs', undefined, group.id)
    designs.value = list.filter((j) => j.step !== 'cancelled' && (j.texture || j.image))
  } catch (e) {
    notify(e)
  } finally {
    designLoading.value = false
  }
}
async function useDesign(j: Job) {
  if (adding.value || j.profile !== group.id || !editing) return
  if (current.value.card) add()
  const target = current.value.id
  adding.value = true
  editorErr.value = ''
  progressImport.value = j.name
  failures.value = []
  try {
    let privateFile = j.texture,
      modelFile = j.geometry
    const texture = installedImage(j) || undefined
    if (!privateFile && !texture) {
      const { resolveTexture } = await import('./asset-preview')
      const data = await resolveTexture(j.image!)
      try {
        const blob = await fetch(data.src).then((r) => r.blob())
        privateFile = await file(
          await png(new File([blob], 'texture', { type: blob.type })),
          'image',
          group.id,
        )
      } finally {
        URL.revokeObjectURL(data.src)
      }
    }
    if (!modelFile && j.mesh && j.mesh !== MESH) {
      const { resolveGeometry } = await import('./asset-preview')
      modelFile = await file(await resolveGeometry(j.mesh), 'mesh', group.id)
    }
    if (!editing || profile.value.id !== group.id || target !== current.value.id)
      throw Error('Choisis à nouveau la tenue à habiller.')
    mode.value = 'auto'
    const catalogItem = catalog.value.find((x) => x.id === j.marketId)
    adding.value = false
    await importItem({
      id: j.marketId || j.id,
      name: j.name,
      kind: 42,
      price: catalogItem?.price ?? null,
      texture,
      privateFile,
      modelFile,
      image: catalogItem?.image || (privateFile ? fileUrl(privateFile) : textureUrl(texture!)),
    })
  } catch (e) {
    editorErr.value = (e as Error).message
  } finally {
    adding.value = false
    progressImport.value = ''
  }
}
function pasteRoblox(e: ClipboardEvent) {
  if (!e.clipboardData || adding.value) return
  const raw = e.clipboardData.getData('text/plain')
  const cooked = commonLink(raw)
  const input = e.target as HTMLInputElement
  if (!cooked || raw === cooked || !input) return
  const start = input.selectionStart ?? input.value.length,
    end = input.selectionEnd ?? start
  e.preventDefault()
  input.setRangeText(
    (start && !/\s$/.test(input.value.slice(0, start)) ? ' ' : '') +
      cooked +
      (end < input.value.length && !/^\s/.test(input.value.slice(end)) ? ' ' : ''),
    start,
    end,
    'end',
  )
  link.value = input.value
  editorErr.value = ''
}
async function fromAnalytics() {
  if (!editing || profile.value.id !== group.id || !renderer) return
  if (sharedMedia.value?.input) {
    link.value = sharedMedia.value.input
    sharedMedia.value = undefined
    mode.value = 'auto'
    source.value = 'catalog'
    openPanel('library')
    notify('Lien reçu. Touche + pour l’ajouter à la tenue.')
    return
  }
  const batch = pendingBatch.value
  if (batch?.length && batch.every((j) => j.profile === group.id)) {
    pendingBatch.value = undefined
    pause()
    initialSeries.value = batch.map((j) => j.id)
    designs.value = [...batch, ...designs.value.filter((j) => !initialSeries.value.includes(j.id))]
    modal.value = 'series'
    return
  }
  const job = pendingDesign.value
  if (job && job.profile === group.id) {
    pendingDesign.value = undefined
    source.value = 'designs'
    void loadDesigns()
    openPanel('library')
    await useDesign(job)
    return
  }
  if (!pendingItem.value) return
  link.value = pendingItem.value
  pendingItem.value = ''
  mode.value = 'auto'
  source.value = 'catalog'
  openPanel('library')
  if (current.value.card) add()
  await importItem()
}
watch([pendingItem, pendingDesign, pendingBatch, sharedMedia], () => void fromAnalytics())
let revisionDocs = 0
async function refresh() {
  const rev = ++revisionDocs
  try {
    const list = await api<DocumentItem[]>('projects', undefined, group.id)
    if (rev === revisionDocs) {
      projects.value = list
      loadIssue.value = ''
    }
  } catch (e) {
    if (rev === revisionDocs) loadIssue.value = (e as Error).message
  }
}
function resumeSave() {
  if (!disposed && !saving.value && dirty.value && waitingForNetwork.value && navigator.onLine)
    void save(false)
}
function reconnect() {
  retries = 0
  resumeSave()
  if (loadIssue.value && editing) void refresh()
}
async function writeProject(doc: Record<string, unknown>) {
  const payload = { ...doc, safeRetry: true }
  try {
    return await api<DocumentItem>('projects', payload, group.id)
  } catch (e) {
    const status = (e as { status?: number }).status
    if (document.hidden || !navigator.onLine || (status && status < 500)) throw e
    await new Promise<void>((resolve) => window.setTimeout(resolve, 750))
    return api<DocumentItem>('projects', payload, group.id)
  }
}
async function save(explicit = true, copy = false) {
  if (saving.value || (!explicit && !dirty.value)) return
  clearTimeout(autosave)
  clearTimeout(retryTimer)
  if (explicit) retries = 0
  waitingForNetwork.value = false
  void local.flush()
  saving.value = true
  saveIssue.value = ''
  const snapshot = json.value,
    title = normalizedName.value,
    original = id.value
  try {
    const saved = await writeProject({
      id: copy ? crypto.randomUUID() : original,
      name: title,
      data: JSON.parse(snapshot),
      version: copy ? 0 : version.value,
    })
    if (original !== id.value) return
    revisionDocs++
    id.value = saved.id
    version.value = saved.version
    recovered.value = 0
    synced.value = snapshot + title
    retries = 0
    if (!dirty.value) local.clear()
    if (localSource.value) {
      void local.forget(localSource.value)
      localSource.value = undefined
    }
    projects.value = [saved, ...projects.value.filter((x) => x.id !== saved.id)]
    if (explicit && !dirty.value) notify('Montage enregistré dans le cloud.')
  } catch (e) {
    const status = (e as { status?: number }).status
    // Never replay a copy under a fresh id or retry stale versions. The server
    // accepts a lost acknowledgement only for an identical document.
    waitingForNetwork.value = !copy && dirty.value && (!status || status >= 500)
    if (waitingForNetwork.value) {
      saveIssue.value = 'Enregistrement en ligne interrompu.'
      if (!disposed && !document.hidden && navigator.onLine && retries < 3)
        retryTimer = window.setTimeout(resumeSave, [5000, 15000, 30000][retries++])
    } else saveIssue.value = (e as Error).message
  } finally {
    saving.value = false
    if (!disposed && dirty.value && version.value && !saveIssue.value && name.value.trim())
      autosave = window.setTimeout(() => save(false), 1500)
  }
}
async function openDoc(doc?: DocumentItem, source = 0) {
  pause()
  if (saving.value) return
  if (dirty.value) {
    await save(false)
    if (saveIssue.value || saving.value || dirty.value) return
  }
  if (doc) doc = projects.value.find((d) => d.id === doc!.id) || doc
  clearTimeout(autosave)
  clearTimeout(snapshotTimer)
  clearTimeout(retryTimer)
  waitingForNetwork.value = false
  localSource.value = undefined
  local.clear()
  removeId.value = ''
  saveIssue.value = ''
  suppress = true
  recovered.value = source
  project.value = doc ? JSON.parse(JSON.stringify(doc.data)) : { format: '9:16', clips: [clip()] }
  id.value = doc?.id || crypto.randomUUID()
  name.value = doc?.name || 'Nouveau montage'
  version.value = doc?.version || 0
  synced.value = json.value + normalizedName.value
  prev = json.value
  undoStack.value = []
  redoStack.value = []
  choose(0)
  modal.value = ''
  await nextTick()
  suppress = false
  return true
}
async function recoverLocal(note: LocalCopy<DocumentItem>) {
  const suffix = ' · reprise'
  if (
    await openDoc({
      ...note.doc,
      id: crypto.randomUUID(),
      version: 0,
      name: note.doc.name.slice(0, 70 - suffix.length) + suffix,
    })
  )
    localSource.value = note
}
function noteLength(d: DocumentItem) {
  const n = d.data.clips.length
  return n + (n === 1 ? ' plan · ' : ' plans · ') + seconds(total(d.data)) + ' s'
}
function recoverFilm(doc: DocumentItem) {
  const suffix = ' · v' + doc.version
  return openDoc(
    { ...doc, version: 0, id: crypto.randomUUID(), name: doc.name.slice(0, 70 - suffix.length) + suffix },
    doc.version,
  )
}
function recoverClip(c: Clip) {
  if (project.value.clips.length >= 60 || saving.value) return
  add(c)
  modal.value = ''
  notify('Plan récupéré. Annuler retire uniquement la copie.')
}
async function removeDoc(d: DocumentItem) {
  if (saving.value || removeBusy.value) return
  if (removeId.value !== d.id) {
    removeId.value = d.id
    return
  }
  if (d.id === id.value) clearTimeout(autosave)
  removeBusy.value = true
  try {
    await writeProject({ id: d.id, version: d.version, remove: true })
    if (d.id === id.value) {
      clearTimeout(autosave)
      synced.value = json.value + normalizedName.value
      await openDoc()
    }
    await refresh()
  } catch (e) {
    saveIssue.value = (e as Error).message
  } finally {
    removeBusy.value = false
  }
}
async function music(f?: File) {
  if (!f || audioBusy.value) return
  const destination = project.value,
    prior = destination.audio
  audioBusy.value = true
  try {
    if (f.size > 6000000 || !f.type.startsWith('audio/'))
      throw Error('Choisis un fichier audio de 6 Mo maximum.')
    pause()
    const ctx = new OfflineAudioContext(1, 1, 44100)
    await ctx.decodeAudioData(await f.arrayBuffer()).catch(() => {
      throw Error('Utilise un MP3, AAC ou WAV lisible de 6 Mo maximum.')
    })
    const audio = await file(f, 'audio', group.id)
    if (disposed || project.value !== destination || destination.audio !== prior)
      throw Error('Le montage ou la piste a changé. Choisis à nouveau le son.')
    destination.audio = { name: f.name.slice(0, 150), file: audio, volume: 0.7, offset: 0, fade: 0.3 }
  } catch (e) {
    notify(e)
  } finally {
    audioBusy.value = false
  }
}
function applyTiming(durations: number[]) {
  if (
    !project.value.audio ||
    durations.length !== project.value.clips.length ||
    !durations.every((n) => Number.isFinite(n) && n >= 0.49 && n <= 12)
  )
    return
  pause()
  remember()
  project.value.clips.forEach((c, i) => {
    c.duration = durations[i]
  })
  modal.value = ''
  choose(0)
  remember()
  if (innerWidth <= 860)
    nextTick(() => document.querySelector('.monitor')?.scrollIntoView({ block: 'start' }))
  notify('Durées calées sur le rythme. Annuler rétablit le montage précédent.')
}
const exportPlan = computed(() => ({ film: project.value, quality: quality.value, fps: fps.value }))
const cloudProblem = computed(() => videoProblem(exportPlan.value))
function showVideos() {
  pause()
  modal.value = 'videos'
  void cloud.refresh()
}
function resumeExports() {
  const alert = pendingAlert.value
  if (!editing || !alert || alert.group !== group.group || !videoNotice(alert.kind)) return
  pendingAlert.value = undefined
  if (modal.value && modal.value !== 'videos') {
    notify('La liste de tes vidéos est à jour dans Mes exports.')
    void cloud.refresh()
    return
  }
  showVideos()
}
watch(pendingAlert, resumeExports)
async function submitVideo() {
  if (submitting.value || cloudProblem.value || unconfirmed.value) return
  const ok = await cloud.start(exportPlan.value, normalizedName.value)
  if ((ok || unconfirmed.value) && editing && modal.value === 'export') showVideos()
}
function startExport() {
  pause()
  background.value = false
  void cloud.refresh()
  modal.value = 'export'
  exportError.value = ''
  progress.value = 0
  if (outputUrl.value) URL.revokeObjectURL(outputUrl.value)
  outputUrl.value = ''
  outputFile.value = undefined
}
function anotherVideo() {
  startExport()
  background.value = true
}
async function render() {
  rendering.value = true
  progress.value = 0
  exportError.value = ''
  controller = new AbortController()
  try {
    const output = await encode(
      JSON.parse(json.value),
      quality.value,
      fps.value,
      (n) => (progress.value = n),
      controller.signal,
    )
    const fileName = (name.value.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Rayro') + '.' + output.ext
    outputFile.value = new File([output.blob], fileName, { type: output.blob.type })
    outputUrl.value = URL.createObjectURL(outputFile.value)
  } catch (e) {
    exportError.value = controller.signal.aborted ? 'Export arrêté.' : (e as Error).message
  } finally {
    rendering.value = false
    controller = undefined
  }
}
async function share() {
  if (!outputFile.value) return
  try {
    await navigator.share({ files: [outputFile.value] })
  } catch {}
}
function shortcut(e: KeyboardEvent) {
  if (
    !editing ||
    modal.value ||
    showProfile.value ||
    ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes((e.target as HTMLElement)?.tagName)
  )
    return
  if (e.code === 'Space') {
    e.preventDefault()
    play()
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    restore(!e.shiftKey)
  }
}
function close() {
  if (!rendering.value) modal.value = ''
}
const shareable = computed(() => !!outputFile.value && !!navigator.canShare?.({ files: [outputFile.value] }))
function visibility() {
  if (!editing) return
  if (document.hidden) {
    pause()
    if (dirty.value && !saveIssue.value) void save(false)
  } else if (!saving.value) {
    resumeSave()
    void refresh()
  }
}
onMounted(async () => {
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('online', reconnect)
  prev = json.value
  synced.value = json.value + normalizedName.value
  window.addEventListener('keydown', shortcut)
  try {
    renderer = new Renderer(stage.value!)
    await repaint()
  } catch {
    failure.value = 'Le rendu WebGL est indisponible sur cet appareil.'
  }
  await Promise.all([refresh(), loadDesigns()])
  await fromAnalytics()
})
onActivated(() => {
  editing = true
  resumeExports()
  void repaint()
  if (renderer) void fromAnalytics()
})
onDeactivated(() => {
  editing = false
  previewDialog.value?.close()
  expanded.value = false
  pause()
  if (dirty.value && !saveIssue.value) void save(false)
})
onUnmounted(() => {
  disposed = true
  pause()
  clearTimeout(retryTimer)
  window.removeEventListener('online', reconnect)
  clearTimeout(autosave)
  clearTimeout(snapshotTimer)
  controller?.abort()
  renderer?.release()
  if (outputUrl.value) URL.revokeObjectURL(outputUrl.value)
  window.removeEventListener('keydown', shortcut)
  document.removeEventListener('visibilitychange', visibility)
})
</script>
<template>
  <div class="editor">
    <div class="heading">
      <div>
        <div class="row">
          <h1>Montage</h1>
          <span class="tag gray">{{ seconds(length) }} s</span>
          <button
            v-if="exportsList.length || unconfirmed"
            class="tag video-access"
            @click="showVideos"
            aria-label="Mes exports"
          >
            <LoaderCircle v-if="activeVideo" class="spin" /><CloudDownload v-else />
            {{ activeVideo ? 'Export ' + activeVideo.percent + ' %' : 'Mes exports' }}
          </button>
        </div>
        <div class="row projectTitle">
          <input
            maxlength="70"
            v-model="name"
            aria-label="Nom du montage"
            @blur="name = name.trim() || 'Nouveau montage'"
          /><small v-if="(dirty || saving) && !saveIssue" class="row"
            ><LoaderCircle class="spin" v-if="saving" />{{ saving ? 'Enregistrement…' : 'En attente' }}</small
          ><small v-else-if="version && !dirty" class="row positive"><CloudCheck /> Enregistré</small>
        </div>
      </div>
      <div class="row wraprow">
        <button
          @click="
            () => {
              pause()
              refresh()
              modal = 'projects'
            }
          "
        >
          <FolderOpen />Projets
        </button>
        <button @click="save()" :disabled="saving">
          <LoaderCircle v-if="saving" class="spin" /><Save v-else />Enregistrer
        </button>
        <button class="primary" @click="startExport" :disabled="!!failure || adding">
          <Download />Exporter
        </button>
      </div>
    </div>
    <div v-if="(recovered || localSource) && !saveIssue" class="note row wraprow section">
      <History /><span class="grow" v-if="localSource"
        >Reprise de cet appareil. Enregistre pour garder cette copie en ligne.</span
      >
      <span class="grow" v-else>Copie de la version {{ recovered }}. Le montage d’origine est conservé.</span>
      <button :disabled="saving" @click="save()">Enregistrer cette copie</button>
    </div>
    <div class="note row wraprow section" v-else-if="notes.length && !saveIssue">
      <MonitorSmartphone /><span class="grow">Une modification reste à vérifier sur cet appareil.</span>
      <button
        @click="
          () => {
            pause()
            refresh()
            modal = 'projects'
          }
        "
      >
        Voir les copies
      </button>
    </div>
    <div class="warn row wraprow section" v-if="saveIssue" role="status">
      <span class="grow"
        >{{ saveIssue }}
        <template v-if="dirty && stored">Copie chiffrée sur cet appareil pour cette session.</template>
        <template v-else-if="dirty && unavailable"
          >Copie locale indisponible. Garde cet onglet ouvert.</template
        >
      </span>
      <button v-if="waitingForNetwork" :disabled="saving" @click="save()">Réessayer</button>
      <button v-else :disabled="saving" @click="save(true, true)">Sauver une copie</button>
    </div>
    <div class="editgrid">
      <section class="library card stack" :class="{ isMobile: mobile === 'library' }">
        <div class="row between">
          <h2>Objets Roblox</h2>
          <button class="icon" title="Actualiser le catalogue" @click="loadCatalog(true)">
            <RefreshCw :class="{ spin: catalogLoading }" />
          </button>
        </div>
        <form class="row url" @submit.prevent="importItem()">
          <input
            v-model="link"
            ref="linkField"
            aria-label="Lien ou ID Roblox"
            placeholder="Liens, ID ou @pseudo"
            maxlength="4096"
            :disabled="adding"
            @paste="pasteRoblox"
            @input="editorErr = ''"
          />
          <button class="primary" title="Ajouter l’objet" :disabled="!link.trim() || adding">
            <LoaderCircle v-if="adding" class="spin" /><Plus v-else />
          </button>
        </form>
        <div class="row between as">
          <small>Ajouter comme</small
          ><select v-model="mode" aria-label="Mode d’insertion">
            <option value="auto">Sur le R6</option>
            <option value="poster">Vignette</option>
          </select>
        </div>
        <small v-if="adding" role="status" class="truncate">Chargement · {{ progressImport }}</small>
        <div class="warn issues" v-if="editorErr">
          <div class="row between">
            <b>{{ editorErr }}</b><button class="plain" @click="editorErr = ''"><X /></button>
          </div>
          <div v-for="(fail, i) in failures" :key="i">{{ fail }}</div>
          <button v-if="failures.length && !profile.keys.catalog" @click="configureKey('catalog')">
            Accès Roblox
          </button>
        </div>
        <div class="tabs sources">
          <button :class="{ active: source === 'catalog' }" @click="source = 'catalog'">Catalogue</button
          ><button
            :class="{ active: source === 'designs' }"
            @click="
              () => {
                source = 'designs'
                loadDesigns()
              }
            "
          >
            Atelier</button
          ><button
            :class="{ active: source === 'saved' }"
            @click="
              () => {
                source = 'saved'
                refresh()
              }
            "
          >
            Tenues
          </button>
        </div>
        <button
          v-if="source === 'catalog'"
          class="finder"
          :disabled="adding || !!current.card"
          @click="
            () => {
              pause()
              modal = 'finder'
            }
          "
        >
          <Search />Rechercher sur Roblox
        </button>
        <div class="searchBox" v-if="source === 'catalog'">
          <Search /><input
            placeholder="Filtrer ma collection…"
            v-model="search"
            type="search"
            aria-label="Chercher un objet"
          />
        </div>
        <div class="items" v-if="source === 'catalog'">
          <button
            v-for="it in available"
            :key="it.id"
            :disabled="adding"
            @click="importItem(it)"
            :title="it.name"
            :class="{ picked: current.items.some((x) => x.id === it.id) }"
          >
            <img :src="it.image || textureUrl(it.texture || '')" loading="lazy" alt="" />
            <span class="truncate">{{ it.name }}</span>
            <i v-if="current.items.some((x) => x.id === it.id)"><Check /></i>
          </button>
          <div class="empty" v-if="!available.length">
            {{ catalogLoading ? 'Chargement…' : catalogError || 'Aucun résultat.' }}
          </div>
        </div>
        <div class="saved stack tight" v-else-if="source === 'designs'">
          <button class="row" v-for="j in designs" :key="j.id" @click="useDesign(j)" :disabled="adding">
            <img class="thumb" v-if="previewDesign(j)" :src="previewDesign(j)" loading="lazy" alt="" /><Box
              v-else
            />
            <span class="grow truncate"
              >{{ j.name
              }}<small
                >{{ j.step === 'draft' ? 'Brouillon' : j.marketId ? 'Fiche · ' + j.marketId : 'Atelier' }} ·
                {{ stamp(j.created) }}</small
              ></span
            ><Plus />
          </button>
          <small v-if="!designs.length">{{
            designLoading
              ? 'Chargement…'
              : 'Enregistre un premier masque dans l’atelier pour l’essayer sur le R6.'
          }}</small>
          <button @click="navigate('ugc')">Ouvrir l’atelier <ArrowRight /></button>
        </div>
        <div class="saved stack tight" v-else>
          <button class="row" v-for="(row, i) in savedClips" :key="i" @click="add(row.clip)">
            <img v-if="displayItem(row.clip)" class="thumb" :src="displayItem(row.clip)" />
            <div v-else class="thumb" :style="{ background: row.clip.top }" />
            <span class="grow truncate"
              >{{ row.clip.title }}<small>{{ row.name }}</small></span
            ><Plus />
          </button>
          <p v-if="!savedClips.length" class="muted">
            Les tenues de tes montages enregistrés apparaîtront ici.
          </p>
        </div>
      </section>
      <dialog
        v-if="expanded"
        id="fullview"
        ref="previewDialog"
        aria-label="Aperçu du montage"
        @close="closePreview"
      ></dialog>
      <div v-if="expanded" class="monitor placeholder" aria-hidden="true" />
      <Teleport :to="expanded ? '#fullview' : 'body'" :disabled="!expanded">
        <section class="monitor card" :class="{ expanded }">
          <div class="monitorTop row between">
            <div class="row">
              <button title="Annuler" class="icon" :disabled="!undoStack.length" @click="restore(true)">
                <Undo2 /></button
              ><button title="Rétablir" class="icon" :disabled="!redoStack.length" @click="restore(false)">
                <Redo2 />
              </button>
            </div>
            <div class="tabs formats">
              <button
                v-for="f in ['9:16', '1:1', '16:9'] as const"
                :key="f"
                :class="{ active: project.format === f }"
                @click="project.format = f"
              >
                {{ f }}
              </button>
            </div>
            <div class="row">
              <button
                class="icon"
                title="Réinitialiser la caméra"
                :disabled="!!current.card"
                @click="resetCamera"
              >
                <RotateCcw />
              </button>
              <button
                ref="expandButton"
                class="icon"
                :title="expanded ? 'Réduire l’aperçu' : 'Agrandir l’aperçu'"
                :aria-pressed="expanded"
                @click="togglePreview"
              >
                <Shrink v-if="expanded" /><Expand v-else />
              </button>
            </div>
          </div>
          <div class="stage">
            <canvas
              ref="stage"
              @pointerdown="down"
              @pointermove="turn"
              aria-label="Prévisualisation 3D du montage"
            />
            <div class="warn" v-if="failure">{{ failure }}</div>
            <div role="status" v-else-if="buffering" class="loadingFrame row">
              <LoaderCircle class="spin" />Chargement de la tenue…
            </div>
          </div>
          <div class="playbar row">
            <button class="icon" title="Revenir au début" @click="seek(0)"><SkipBack /></button>
            <button class="dark" :title="playing ? 'Pause' : 'Lecture'" @click="play">
              <Pause v-if="playing" /><Play v-else fill="currentColor" />
            </button>
            <input
              type="range"
              min="0"
              :max="length"
              step=".001"
              :value="time"
              aria-label="Position de lecture"
              @input="seek(+($event.target as HTMLInputElement).value)"
            />
            <span
              >{{ seconds(cameraEdge === 'end' ? time + 0.0001 : time) }}
              <small>/ {{ seconds(length) }}</small></span
            >
          </div>
          <audio
            v-if="project.audio"
            ref="track"
            :src="fileUrl(project.audio.file)"
            loop
            preload="auto"
            @loadedmetadata="audioSync()"
          />
        </section>
      </Teleport>
      <section class="inspector card stack" :class="{ isMobile: mobile !== 'library' }">
        <div class="toolsnav">
          <button
            v-for="t in tabs"
            :key="t.key"
            :class="{ active: panel === t.key }"
            @click="openPanel(t.key)"
          >
            <component :is="t.icon" />{{ t.label }}
          </button>
        </div>
        <div class="stack" v-if="current.card && panel !== 'sound'">
          <h3>{{ current.card === 'intro' ? 'Introduction' : 'Écran de fin' }}</h3>
          <label>Titre<input maxlength="60" v-model="current.text" /></label>
          <label>Sous-titre<input maxlength="90" v-model="current.subtitle" /></label>
          <label>Texte<input type="color" v-model="current.ink" /></label>
          <BackdropControls
            :clip="current"
            :format="project.format"
            :multiple="false"
            @mark="remember"
            @pause="pause"
          />
          <label class="drop"
            ><ImageIcon />Importer une image<input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change="picture($event.target as HTMLInputElement)"
          /></label>
          <div class="row">
            <button v-if="group.icon" @click="current.picture = group.icon">Logo du groupe</button
            ><button v-if="current.picture" @click="current.picture = ''">Sans image</button>
          </div>
          <label
            >Transition<select v-model="current.transition">
              <option v-for="a in options" :key="a[0]" :value="a[0]">{{ a[1] }}</option>
            </select></label
          >
          <button @click="erase"><Trash2 />Supprimer cet écran</button>
        </div>
        <div class="stack" v-else-if="panel === 'style'">
          <div class="row between">
            <h3>Style de la tenue</h3>
            <span class="tag gray">{{ index + 1 }} / {{ project.clips.length }}</span>
          </div>
          <div class="row torso">
            <strong>Torse R6</strong>
            <div class="tabs grow" role="group" aria-label="Torse R6">
              <button
                v-for="[key, title] in torsos"
                :key="key"
                :class="{ active: current.torso === key }"
                :aria-pressed="current.torso === key"
                @click="changeTorso(key)"
              >
                {{ title }}
              </button>
            </div>
          </div>
          <div class="row wraprow" v-if="current.torso === 'woman' || current.torso === 'robloxGirl'">
            <span v-if="current.torso === 'robloxGirl'" class="tag">ROBLOX Girl · 376547767</span>
            <label class="row"><input type="checkbox" v-model="current.classicArms" />Bras classiques</label>
          </div>
          <div class="styles">
            <button
              v-for="(l, i) in looks"
              :key="l.name"
              :style="{ background: l.bg }"
              :class="{ picked: current.top === l.top }"
              :title="l.name"
              @click="preset(i)"
            >
              <Shirt :fill="l.top" :color="l.top" />
            </button>
          </div>
          <div class="row skin">
            <b>Peau</b
            ><button
              v-for="tone in skinTones"
              class="tone"
              :key="tone"
              :style="{ background: tone }"
              :aria-label="'Couleur ' + tone"
              :aria-pressed="current.skin === tone"
              @click="skinTone(tone)"
            />
          </div>
          <button v-if="current.items.some((i) => i.mode === 'mask')" @click="matchSkin">
            Reprendre la teinte du masque
          </button>
          <div class="palette">
            <label v-for="[key, title] in colors" :key="key"
              ><input type="color" v-model="current[key]" />{{ title }}</label
            >
          </div>
          <div class="fields">
            <label
              >Animation<select v-model="current.pose">
                <option v-for="a in angles" :key="a[0]" :value="a[0]">{{ a[1] }}</option>
              </select></label
            >
            <label
              >Transition<select v-model="current.transition">
                <option v-for="a in options" :key="a[0]" :value="a[0]">{{ a[1] }}</option>
              </select></label
            >
          </div>
          <button v-if="project.clips.length > 1" @click="duplicateToAll">
            Même durée et animation pour tout
          </button>
          <div class="stack tight">
            <h3>Vêtements classiques</h3>
            <div class="clothes">
              <div v-for="[key, title] in layers" :key="key">
                <label :class="{ set: current.clothing?.[key] }" :title="current.clothing?.[key]?.name">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    :aria-label="title"
                    @change="dress(key, $event.target as HTMLInputElement)"
                    :disabled="!!wearBusy"
                  />
                  <LoaderCircle v-if="wearBusy === key" class="spin" /><img
                    v-else-if="current.clothing?.[key]"
                    :src="fileUrl(current.clothing[key]!.file)"
                  /><Plus v-else />{{ title }}
                </label>
                <button
                  v-if="current.clothing?.[key]"
                  @click="undress(key)"
                  class="icon danger"
                  :aria-label="'Retirer ' + title"
                >
                  <X />
                </button>
              </div>
            </div>
            <small>Gabarits de 585 × 559 px ou image libre pour le t-shirt.</small>
          </div>
          <div class="stack tight">
            <div class="row between">
              <h3>Objets ajoutés</h3>
              <label class="maskUpload"
                ><Plus /> Mon masque<input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Texture du masque"
                  :disabled="adding"
                  @change="privateMask($event.target as HTMLInputElement)"
              /></label>
            </div>
            <div v-if="current.face" class="row worn">
              <img class="thumb" :src="fileUrl(current.face.file)" /><span class="grow truncate"
                >{{ current.face.name }}<small>Visage</small></span
              ><button class="icon danger" @click="current.face = undefined" title="Retirer le visage">
                <X />
              </button>
            </div>
            <button
              class="pickmore"
              v-if="!current.items.length && !current.face"
              @click="
                () => {
                  openPanel('library')
                  link = ''
                  search = ''
                  nextTick(() => linkField?.focus())
                }
              "
            >
              <Box />Choisir un objet
            </button>
            <div class="row worn" v-for="(it, i) in current.items" :key="it.id">
              <img :src="it.image" class="thumb" /><span class="grow truncate"
                >{{ it.name
                }}<small>{{
                  it.mode === 'poster' ? 'Vignette' : it.mode === 'mask' ? 'Masque 3D' : it.slot
                }}</small></span
              >
              <button
                v-if="it.mode === 'object' || it.mode === 'rigid'"
                class="icon"
                title="Ajuster l’objet"
                @click="selectedObject = selectedObject === it.id ? '' : it.id"
              >
                <SlidersHorizontal />
              </button>
              <button
                @click="
                  () => {
                    current.items.splice(i, 1)
                    remember()
                  }
                "
                class="icon danger"
                title="Retirer l’objet"
              >
                <X />
              </button>
            </div>
            <div v-if="editable" class="stack tight">
              <label v-if="editable.mode === 'object'"
                >Position<select v-model="editable.slot">
                  <option v-for="s in slotOptions" :key="s">{{ s }}</option>
                </select></label
              >
              <label v-for="k in ['scale', 'y', 'z', 'angle'] as const" :key="k"
                >{{ { scale: 'Échelle', y: 'Hauteur', z: 'Profondeur', angle: 'Rotation' }[k] }} ·
                {{ editable[k] }}
                <input
                  type="range"
                  v-model.number="editable[k]"
                  :min="k === 'scale' ? 0.15 : k === 'angle' ? -180 : -3"
                  :max="k === 'angle' ? 180 : 3"
                  :step="k === 'angle' ? 1 : 0.05"
                />
              </label>
            </div>
          </div>
        </div>
        <CameraControls
          v-else-if="panel === 'camera'"
          :clip="current"
          :edge="cameraEdge"
          :preview="previewClip"
          @mark="remember"
          @show="showCamera"
          @play="previewMotion"
          @copy="applyCameras"
        >
          <BackdropControls
            :clip="current"
            :format="project.format"
            :multiple="severalOutfits"
            @mark="remember"
            @pause="pause"
            @batch="applyBackdrops"
          />
        </CameraControls>
        <div class="stack" v-else-if="panel === 'text'">
          <div class="fields">
            <label
              >Code CAC<input v-model.trim="current.code" maxlength="24" placeholder="Code de la tenue"
            /></label>
            <label
              >Prix en Robux<input
                type="number"
                min="0"
                max="99999999"
                v-model.number="current.price"
                :placeholder="autoPrice === null ? 'Prix manuel' : 'Auto · ' + autoPrice"
                @input="current.showPrice = true"
            /></label>
          </div>
          <label class="row"
            ><input type="checkbox" v-model="current.showPrice" />Afficher le prix
            <small v-if="priceFor(current) !== null">{{ priceFor(current) }} R$</small></label
          >
          <small v-if="priceFor(current) === null && current.showPrice"
            >Indique le prix, il manque au moins un tarif catalogue.</small
          >
          <h3>Texte à l’écran</h3>
          <label
            >Pour cette tenue<input
              v-model="current.text"
              maxlength="60"
              placeholder="Titre ou ID de l’objet"
          /></label>
          <div class="row">
            <label class="grow"
              >Position<select v-model="current.textPos">
                <option value="top">En haut</option>
                <option value="center">Centré</option>
                <option value="bottom">En bas</option>
              </select></label
            >
            <label>Couleur<input type="color" v-model="current.ink" /></label>
          </div>
          <button v-if="current.items.length" @click="current.text = current.items[0].name">
            Utiliser le nom de l’objet
          </button>
          <button
            v-if="current.items[0]?.id && /^\d+$/.test(current.items[0].id)"
            @click="current.text = current.items[0].id"
          >
            Inscrire l’ID
          </button>
          <button class="ghost danger" v-if="current.text" @click="current.text = ''">
            <Trash2 /> Effacer le texte
          </button>
          <div class="fields">
            <button @click="titleCard('intro')"><Plus />Intro</button
            ><button @click="titleCard('outro')"><Plus />Écran de fin</button>
          </div>
        </div>
        <div class="stack" v-else>
          <h3>Piste audio</h3>
          <label class="drop"
            ><LoaderCircle v-if="audioBusy" class="spin" /><Music2 v-else />{{
              project.audio ? 'Remplacer' : 'Importer un son'
            }}<small>MP3, AAC ou WAV · 6 Mo maximum</small
            ><input
              type="file"
              accept="audio/*"
              :disabled="audioBusy"
              @change="music(($event.target as HTMLInputElement).files?.[0])"
          /></label>
          <template v-if="project.audio">
            <b class="truncate">{{ project.audio.name }}</b>
            <label
              >Volume · {{ Math.round(project.audio.volume * 100) }} %<input
                type="range"
                min="0"
                max="1"
                step=".01"
                v-model.number="project.audio.volume"
                @input="audioSync()"
            /></label>
            <label
              >Début du son (s)<input
                type="number"
                step=".1"
                min="0"
                max="600"
                v-model.number="project.audio.offset"
                @change="
                  () => {
                    if (!project.audio) return
                    project.audio.offset = Math.min(600, Math.max(0, Number(project.audio.offset) || 0))
                    audioSync()
                  }
                "
            /></label>
            <label
              >Fondu audio · {{ project.audio.fade ?? 0.3 }} s<input
                type="range"
                min="0"
                max="3"
                step=".1"
                v-model.number="project.audio.fade"
                @input="audioSync()"
            /></label>
            <small>La piste boucle si elle est plus courte que le montage.</small>
            <button
              :disabled="audioBusy"
              @click="
                () => {
                  pause()
                  modal = 'tempo'
                }
              "
            >
              <Music2 /> Caler au rythme
            </button>
            <button
              class="ghost danger"
              @click="
                () => {
                  pause()
                  project.audio = undefined
                }
              "
            >
              <Trash2 />Supprimer la piste
            </button>
          </template>
        </div>
      </section>
      <div class="mobiletools toolsnav card">
        <button :class="{ active: mobile === 'library' }" @click="openPanel('library')"><Box />Objets</button>
        <button
          v-for="t in tabs"
          :key="t.key"
          :class="{ active: mobile === t.key }"
          @click="openPanel(t.key)"
        >
          <component :is="t.icon" />{{ t.label }}
        </button>
      </div>
      <section class="timeline card stack">
        <div class="row between wraprow">
          <h2>
            <button
              type="button"
              class="plain arrange"
              title="Organiser les plans"
              aria-label="Organiser les plans"
              :disabled="adding || !!wearBusy || rendering"
              @click="openBoard"
            >
              <LayoutGrid />Tenues <span class="tag gray">{{ project.clips.length }}</span>
            </button>
          </h2>
          <div class="row controls">
            <button
              type="button"
              class="series"
              title="Série de masques"
              @click="openSeries"
              :disabled="adding || !!wearBusy"
            >
              <Clapperboard /><span>Série</span>
            </button>
            <button
              title="Déplacer à gauche"
              class="icon"
              :disabled="index === 0"
              @click="move(index, index - 1)"
            >
              <ArrowLeft />
            </button>
            <button
              title="Déplacer à droite"
              class="icon"
              :disabled="index === project.clips.length - 1"
              @click="move(index, index + 1)"
            >
              <ArrowRight />
            </button>
            <button title="Dupliquer la tenue" class="icon" @click="add(current)"><Copy /></button>
            <button title="Supprimer la tenue" class="icon danger" @click="erase"><Trash2 /></button>
            <button class="primary" title="Nouvelle tenue" @click="add()">
              <Plus /><span>Ajouter</span>
            </button>
          </div>
        </div>
        <div class="strip" ref="strip">
          <button
            v-for="(c, i) in project.clips"
            :class="{ selected: index === i }"
            :key="c.id"
            draggable="true"
            @dragstart="moving = i"
            @dragend="moving = -1"
            @dragover.prevent
            @drop.prevent="move(moving, i)"
            @click="choose(i)"
            :style="{ '--tint': c.bg, width: Math.min(270, 148 + 12 * c.duration) + 'px' }"
          >
            <img v-if="displayItem(c)" class="thumb" :src="displayItem(c)" /><span v-else class="shirt"
              ><Shirt :fill="c.top" :color="c.top"
            /></span>
            <span class="grow truncate"
              >{{ c.title
              }}<small
                >{{ c.duration }} s ·
                {{
                  c.card
                    ? 'Titre'
                    : c.movement === 'path'
                      ? 'Trajet'
                      : angles.find((a) => a[0] === c.pose)?.[1]
                }}</small
              ></span
            >
            <i
              v-if="index === i"
              class="cursor"
              :style="{ left: position(project, time).fraction * 100 + '%' }"
            />
          </button>
          <button class="plustile" @click="add()" title="Ajouter une tenue"><Plus /></button>
        </div>
        <div class="row duration">
          <input
            aria-label="Nom de la tenue"
            v-model="current.title"
            maxlength="44"
            placeholder="Nom de la tenue"
          />
          <label class="row"
            >Durée<input
              type="range"
              aria-label="Durée de la tenue"
              min=".5"
              max="12"
              step=".1"
              v-model.number="current.duration"
              @input="cameraEdge === 'end' ? showCamera('end') : choose(index)"
            /><b>{{ current.duration }} s</b></label
          >
          <button class="icon" title="Scinder ici" @click="split"><Scissors /></button>
        </div>
      </section>
    </div>
    <Board
      v-if="modal === 'board'"
      :film="project"
      :initial="current.id"
      :caption="displayItem"
      :transitions="options"
      :poses="angles"
      @close="close"
      @apply="applyBoard"
    />
    <Tempo v-if="modal === 'tempo' && project.audio" :film="project" @close="close" @apply="applyTiming" />
    <Finder
      v-if="modal === 'finder'"
      :verify="checkWearable"
      :initial="search"
      @close="close"
      @pick="
        (items) => {
          close()
          mode = 'auto'
          importItem(items, true)
        }
      "
    />
    <MaskSeries
      v-if="modal === 'series'"
      :initial="initialSeries"
      :at="index"
      :film="project"
      :loading="catalogLoading || designLoading"
      :choices="maskChoices"
      @close="close"
      @insert="insertSeries"
    />
    <Modal
      :title="previousProject ? 'Historique du montage' : 'Mes projets'"
      v-if="modal === 'projects'"
      @close="close"
    >
      <ProjectVersions
        v-if="previousProject"
        :project="previousProject"
        :pid="group.id"
        :image="displayItem"
        :busy="saving"
        :target="normalizedName"
        :full="project.clips.length >= 60"
        @back="previousProject = undefined"
        @copy="recoverFilm"
        @insert="recoverClip"
      />
      <div class="stack" v-else>
        <button class="primary" @click="openDoc()" :disabled="saving || removeBusy">
          <Plus />Nouveau montage
        </button>
        <LocalNotes
          :notes="notes"
          :corrupt="corrupt"
          :busy="saving || removeBusy"
          :hint="noteLength"
          :preview="(note) => displayItem(note.doc.data.clips[0])"
          :remove="local.forget"
          @restore="recoverLocal"
        />
        <p v-if="loadIssue" class="warn">
          Liste des projets indisponible. <button @click="refresh">Actualiser</button>
        </p>
        <div class="row doc" v-for="d in projects" :key="d.id">
          <button class="row grow" @click="openDoc(d)" :disabled="saving || removeBusy">
            <img
              v-if="displayItem(d.data.clips[0])"
              :src="displayItem(d.data.clips[0])"
              alt=""
              class="thumb"
              loading="lazy"
            /><Clapperboard v-else /><span class="grow truncate"
              >{{ d.name
              }}<small
                >{{ d.data.clips.length }} {{ d.data.clips.length === 1 ? 'plan' : 'plans' }} ·
                {{ seconds(total(d.data)) }} · {{ stamp(d.modified) }}</small
              ></span
            ><ChevronRight />
          </button>
          <button
            class="icon"
            title="Historique du montage"
            :aria-label="'Historique de ' + d.name"
            :disabled="removeBusy"
            @click="
              () => {
                removeId = ''
                previousProject = d
              }
            "
          >
            <History />
          </button>
          <button
            class="ghost danger"
            :disabled="saving || removeBusy"
            :aria-label="'Supprimer ' + d.name"
            @click="removeDoc(d)"
          >
            <Trash2 />{{ removeId === d.id ? 'Confirmer' : '' }}
          </button>
          <small v-if="removeId === d.id" class="remove-info"
            >Confirmer efface aussi les versions de ce projet.
            <button class="plain" :disabled="removeBusy" @click="removeId = ''">Annuler</button></small
          >
        </div>
        <p v-if="!projects.length" class="note">
          Les modifications sont enregistrées automatiquement pour retrouver tes montages sur tes autres
          appareils.
        </p>
      </div>
      <p class="warn" v-if="saveIssue">{{ saveIssue }}</p>
    </Modal>
    <CloudVideos
      v-if="modal === 'videos'"
      :cloud="cloud"
      :group="group.id"
      @close="close"
      @create="anotherVideo"
    />
    <Modal title="Exporter la vidéo" v-if="modal === 'export'" @close="close">
      <div class="stack">
        <template v-if="!outputUrl">
          <div class="tabs export-tabs" v-if="videos?.available || background">
            <button
              :disabled="rendering || submitting"
              :aria-pressed="!background"
              :class="{ active: !background }"
              @click="background = false"
            >
              <MonitorSmartphone />Cet appareil
            </button>
            <button
              :disabled="rendering || submitting"
              :aria-pressed="background"
              :class="{ active: background }"
              @click="background = true"
            >
              <CloudUpload />En arrière-plan
            </button>
          </div>
          <div class="row between">
            <b class="truncate">{{ name }}</b><span class="tag"
              >{{ project.format }} · {{ seconds(length) }} s</span
            >
          </div>
          <div class="fields">
            <label
              >Résolution<select v-model.number="quality" :disabled="rendering || submitting">
                <option :value="540">540p</option>
                <option :value="720">720p HD</option>
                <option :value="1080">1080p Full HD</option>
              </select></label
            >
            <label
              >Images par seconde<select v-model.number="fps" :disabled="rendering || submitting">
                <option :value="24">24</option>
                <option :value="30">30</option>
                <option :value="60">60</option>
              </select></label
            >
          </div>
          <p class="muted">
            {{ size(project.format, quality).join(' × ') }} pixels ·
            {{ project.audio ? 'Avec piste audio' : 'Sans piste audio' }}
          </p>
          <template v-if="background && videos">
            <p class="note">
              Une machine privée chez Modal calcule le MP4. Une fois l’export lancé, tu peux fermer l’onglet.
              La vidéo reste disponible 24 h dans Mes exports.
            </p>
            <div class="stack tight">
              <div class="row between">
                <b>Temps de calcul</b><span class="tag">{{ videos.remaining }} / {{ videos.limit }} min</span>
              </div>
              <small
                >Sur 30 jours glissants. Chaque export réserve {{ videos.minutes }} min. Après confirmation,
                seules les minutes entamées sont décomptées.</small
              >
            </div>
            <p v-if="cloudError" class="warn" role="alert">{{ cloudError }}</p>
            <p v-if="videos.busy" class="muted">
              Un export est en cours. Tu pourras en lancer un autre dès qu’il sera terminé.
            </p>
            <p v-else-if="exportsList.length >= exportLimit" class="muted">
              Supprime une vidéo pour libérer une place.
            </p>
            <p v-else-if="videos.remaining < videos.minutes" class="warn">
              Temps insuffisant. Prochain créneau prévu le {{ videos.next ? stamp(videos.next) : '—' }}.
            </p>
            <p v-else-if="cloudProblem" class="warn">{{ cloudProblem }}</p>
            <button
              v-else-if="!unconfirmed"
              class="primary"
              :disabled="submitting || adding"
              @click="submitVideo"
            >
              <LoaderCircle class="spin" v-if="submitting" /><CloudUpload v-else />
              {{ submitting ? 'Envoi en cours…' : 'Lancer le MP4' }}
            </button>
            <button v-if="exportsList.length || unconfirmed" @click="showVideos" :disabled="submitting">
              <CloudDownload />Mes exports · {{ exportsList.length }}
            </button>
            <button v-else-if="cloudError" @click="cloud.refresh"><RefreshCw />Actualiser</button>
          </template>
          <template v-else>
            <p class="note">
              L’export s’effectue sur cet appareil. Garde cet onglet ouvert. Le format sera MP4 ou WebM selon
              les codecs disponibles.
            </p>
            <template v-if="rendering"
              ><progress :value="progress" max="1" />
              <div class="row between">
                <b>{{ Math.round(progress * 100) }} %</b><button @click="controller?.abort()">Arrêter</button>
              </div></template
            >
            <button v-else class="primary" @click="render"><Download />Générer la vidéo</button>
            <p class="warn" v-if="exportError">{{ exportError }}</p>
            <button v-if="!videos && cloudError && !rendering" @click="cloud.refresh">
              <RefreshCw />Vérifier l’export à distance
            </button>
          </template>
        </template>
        <template v-else>
          <video :src="outputUrl" controls playsinline />
          <div class="row">
            <a class="btn primary grow" :href="outputUrl" :download="outputFile?.name"
              ><Download />Télécharger {{ outputFile?.type === 'video/mp4' ? 'MP4' : 'WebM' }}</a
            >
            <button v-if="shareable" @click="share"><Share2 />Partager</button>
          </div>
          <button @click="startExport">Changer la qualité</button>
        </template>
      </div>
    </Modal>
  </div>
</template>
<style scoped>
.video-access {
  min-height: 30px;
  border: 0;
  max-width: 142px;
  box-shadow: none;
}
.export-tabs {
  width: 100%;
}
.export-tabs button {
  flex: 1;
  min-height: 37px;
  gap: 6px;
  padding: 4px 8px;
}
@media (max-width: 390px) {
  .export-tabs button svg {
    display: none;
  }
  .video-access {
    padding: 4px 6px;
  }
}
.editor .heading {
  margin-bottom: 20px;
}
.projectTitle {
  margin-top: 5px;
}
.projectTitle input {
  border: 0;
  background: transparent;
  padding: 0;
  width: 165px;
  font-size: 14px;
  color: var(--muted);
}
.projectTitle small {
  gap: 4px;
  font-size: 11px;
}
.editgrid {
  display: grid;
  grid-template-columns: minmax(255px, 0.86fr) minmax(340px, 1.58fr) minmax(280px, 0.94fr);
  grid-template-areas: 'library monitor inspector' 'timeline timeline timeline';
  gap: 16px;
  --h: clamp(540px, 61vh, 760px);
}
.library {
  grid-area: library;
  gap: 12px;
  padding: 18px;
  height: var(--h);
  overflow: hidden;
}
.library .url button {
  padding: 10px;
}
.library .finder {
  color: var(--purple);
  background: var(--light);
  border-color: transparent;
  min-height: 39px;
}
.library .finder:hover {
  border-color: #b9abfa;
}
.issues {
  overflow-y: auto;
  overflow-wrap: anywhere;
  max-height: 154px;
  flex-shrink: 0;
  font-size: 12px;
}
.issues > div + div {
  margin-top: 5px;
}
.clothes label,
.maskUpload {
  overflow: hidden;
}
.maskUpload:focus-within {
  outline: 2px solid var(--purple);
  outline-offset: 3px;
}
.maskUpload {
  position: relative;
  cursor: pointer;
  flex-direction: row;
  align-items: center;
  color: var(--purple);
}
.maskUpload input {
  opacity: 0;
  width: 100%;
  height: 100%;
  position: absolute;
  inset: 0;
  cursor: pointer;
}
.as select {
  min-height: 28px;
  padding: 4px 7px;
  font-size: 12px;
}
.searchBox {
  position: relative;
}
.searchBox input {
  padding: 8px 8px 8px 34px;
  font-size: 13px;
  border: 0;
  background: #f5f6fa;
}
.searchBox svg {
  position: absolute;
  left: 9px;
  top: 10px;
  color: var(--muted);
  width: 16px;
  height: 16px;
}
.sources,
.wideTabs {
  width: 100%;
}
.sources button {
  padding-inline: 6px;
}
.sources button,
.wideTabs button {
  flex: 1;
}
.items {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 13px 10px;
  overflow: auto;
  grid-auto-rows: max-content;
  align-content: start;
  scrollbar-width: thin;
  padding: 2px 6px 8px 2px;
}
.items button {
  padding: 0;
  min-width: 0;
  display: block;
  text-align: left;
  background: transparent;
  box-shadow: none;
  border: 0;
  position: relative;
  height: max-content;
}
.items .truncate {
  display: block;
  width: 100%;
  font-size: 11px;
  line-height: 1.55;
}
.items button img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  border-radius: 12px;
  background: #f4f4f8;
  border: 1px solid #eeeff5;
  object-fit: contain;
}
.items button.picked img,
.items button:hover img {
  border: 1px solid var(--purple);
  background: #f1eeff;
}
.items i {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--purple);
  color: white;
}
.items i svg {
  width: 13px;
  height: 13px;
}
.items .empty {
  grid-column: 1/-1;
}
.saved {
  overflow: auto;
}
.doc {
  flex-wrap: wrap;
  gap: 8px;
}
.doc button:first-child {
  min-width: 100px;
  flex-basis: 0;
}
.remove-info {
  width: 100%;
  line-height: 1.55;
}
.doc:has(.remove-info) button:first-child {
  flex-basis: 100%;
}
.saved button,
.doc button {
  text-align: left;
}
.monitor {
  grid-area: monitor;
  display: grid;
  min-width: 0;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: var(--h);
  background: linear-gradient(115deg, #e8e8f1, #f0f1f8);
  padding: 11px 18px 15px;
}
.monitorTop {
  margin-bottom: 10px;
}
.monitorTop .row {
  gap: 1px;
}

.formats {
  background: #dcdfea;
}
.formats button {
  min-width: 48px;
}
.stage {
  display: grid;
  place-items: center;
  min-height: 0;
  position: relative;
}
.stage canvas {
  position: absolute;
  max-height: 100%;
  max-width: 100%;
  border-radius: 8px;
  box-shadow: 0 6px 26px #3e406427;
  cursor: grab;
  touch-action: none;
}
.stage canvas:active {
  cursor: grabbing;
}
.stage .warn {
  z-index: 2;
  max-width: 82%;
}
.playbar {
  margin-top: 15px;
  gap: 12px;
  font-variant-numeric: tabular-nums;
}
.playbar .dark {
  border-radius: 100%;
  min-height: 36px;
  width: 36px;
  height: 36px;
  padding: 6px;
}
.playbar .dark svg {
  width: 15px;
}
.playbar span {
  white-space: nowrap;
  font-size: 12px;
}
.playbar small {
  display: inline;
}
.inspector {
  grid-area: inspector;
  overflow: auto;
  height: var(--h);
  padding: 18px 19px 24px;
  scrollbar-width: thin;
}
.toolsnav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 12px;
}
.toolsnav button {
  flex: 1;
  flex-direction: column;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  box-shadow: none;
  border: 0;
  padding: 9px 5px;
}
.toolsnav button.active {
  background: var(--light);
  color: var(--purple);
}
.mobiletools {
  display: none;
}
.torso strong {
  font-size: 12px;
  white-space: nowrap;
}
.torso .tabs button {
  flex: 1;
  padding: 7px 4px;
  font-size: 12px;
}
.clothes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}
.clothes > div {
  position: relative;
}
.clothes label {
  cursor: pointer;
  position: relative;
  border: 1px dashed #cccddb;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 62px;
  border-radius: 10px;
  font-size: 11px;
  color: var(--muted);
}
.clothes label input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
  width: 100%;
  height: 100%;
}
.clothes label:hover,
.clothes label:focus-within,
.clothes label.set {
  border-color: var(--purple);
  background: var(--light);
  color: var(--purple);
}
.clothes img {
  height: 31px;
  object-fit: contain;
}
.clothes button {
  position: absolute;
  right: -4px;
  top: -5px;
  padding: 3px;
  min-height: 23px;
  width: 23px;
  height: 23px;
  box-shadow: 0 1px 5px #34305929;
  border-radius: 50%;
  background: white;
}
.clothes button svg {
  width: 13px;
}
.styles {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 9px;
}
.styles button {
  aspect-ratio: 1;
  padding: 3px;
  border: 0;
}
.styles button.picked {
  outline: 2px solid var(--purple);
  outline-offset: 2px;
}
.styles svg {
  width: 66%;
  height: 66%;
}
.inspector label {
  font-size: 12px;
}
.inspector select {
  font-size: 13px;
  font-weight: 530;
  max-width: 100%;
}
.skin {
  justify-content: space-between;
  font-size: 12px;
  gap: 4px;
}
.tone {
  height: 25px;
  min-height: 0;
  width: 25px;
  min-width: 0;
  padding: 0;
  border-radius: 100%;
  border: 1px solid #0001;
}
.tone[aria-pressed='true'] {
  outline: 2px solid var(--purple);
  outline-offset: 2px;
}
.palette {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 9px;
}
.palette label {
  text-align: center;
  color: #646777;
  font-weight: 520;
  align-items: center;
  font-size: 11px;
}
.palette input {
  width: 100%;
  height: 32px;
  padding: 1px 3px;
}
.worn {
  font-size: 13px;
  font-weight: 630;
  line-height: 1.5;
}
.pickmore {
  color: var(--muted);
  border-style: dashed;
  font-weight: 500;
  min-height: 50px;
}
.timeline {
  grid-area: timeline;
  padding: 15px 20px;
  gap: 13px;
}
.timeline .controls {
  gap: 5px;
}
.timeline .arrange {
  color: var(--ink);
  font: inherit;
  letter-spacing: inherit;
  min-height: 34px;
  gap: 6px;
}
.timeline .arrange svg,
.timeline .arrange:hover {
  color: var(--purple);
}
@media (max-width: 480px) {
  .timeline .arrange {
    gap: 4px;
    font-size: 14px;
  }
  .timeline .arrange .tag {
    padding: 2px 6px;
  }
}
@media (max-width: 385px) {
  .timeline .arrange .tag {
    display: none;
  }
}
.timeline .series {
  background: var(--light);
  color: var(--purple);
  border-color: transparent;
  min-height: 34px;
  margin-right: 5px;
  padding: 7px 12px;
}
.timeline .series:hover {
  border-color: #c3b4ff;
}
.timeline .primary {
  padding: 8px 11px;
  min-height: 34px;
}
.strip {
  display: flex;
  align-items: stretch;
  gap: 9px;
  max-width: 100%;
  overflow: auto;
  scrollbar-width: thin;
  padding: 4px 2px 8px;
}
.strip button {
  justify-content: flex-start;
  position: relative;
  min-width: 120px;
  padding: 10px 12px;
  gap: 10px;
  min-height: 64px;
  border: 1px solid #0001;
  background: color-mix(in srgb, var(--tint), white 47%);
  text-align: left;
}
.strip .thumb,
.strip .shirt {
  width: 42px;
  height: 42px;
  object-fit: contain;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: var(--tint);
  flex: none;
}
.strip .shirt svg {
  width: 25px;
  height: 25px;
}
.strip button.selected {
  border-color: var(--purple);
  box-shadow: 0 0 0 1px var(--purple);
}
.strip button.plustile {
  min-width: 58px;
  justify-content: center;
  box-shadow: none;
  background: #fafaff;
  border: 1px dashed #c3bddc;
  color: var(--purple);
}
.cursor {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  background: #6845ef;
  pointer-events: none;
}
.cursor:before {
  content: '';
  position: absolute;
  top: 0;
  left: -3px;
  border-top: 6px solid #6845ef;
  border-inline: 4px solid transparent;
}
.duration > input {
  width: 170px;
  padding: 7px 10px;
  font-size: 13px;
}
.duration label {
  margin-left: 9px;
  min-width: 0;
  color: var(--muted);
  font-weight: 550;
  font-size: 12px;
}
.duration input[type='range'] {
  width: 135px;
}
.duration b {
  color: var(--ink);
  white-space: nowrap;
}
progress {
  width: 100%;
  height: 10px;
  accent-color: var(--purple);
}
video {
  background: #191a26;
  border-radius: 12px;
  width: 100%;
  max-height: 58vh;
}
@media (min-width: 1440px) {
  .items {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1050px) {
  .editgrid {
    grid-template-columns: minmax(232px, 0.83fr) minmax(302px, 1.45fr) minmax(247px, 0.86fr);
    gap: 10px;
  }
  .library,
  .inspector {
    padding: 13px;
  }
  .monitor {
    padding-inline: 10px;
  }

  .inspector .fields {
    gap: 8px;
  }
  .inspector select {
    font-size: 12px;
    padding: 7px;
  }
}
@media (max-width: 860px) {
  .editgrid {
    --preview: clamp(224px, 37svh, 380px);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .monitor {
    order: 1;
    height: var(--preview);
    position: sticky;
    top: 0;
    z-index: 6;
    box-shadow: 0 6px 0 var(--bg);
  }
  .stage canvas {
    touch-action: pan-y;
  }
  .timeline {
    order: 2;
    padding: 10px 12px;
    gap: 7px;
  }
  .mobiletools {
    display: flex;
    order: 3;
    padding: 5px;
    position: sticky;
    top: calc(var(--preview) + 5px);
    scroll-margin-top: calc(var(--preview) + 5px);
    z-index: 5;
    box-shadow: 0 4px 12px #19183416;
  }
  .library,
  .inspector {
    order: 4;
    display: none;
    height: auto;
    overflow: visible;
  }
  .inspector :is(input, textarea, select),
  .library :is(input, select) {
    scroll-margin-block: calc(var(--preview) + 78px) 140px;
  }
  .inspector input[type='range'] {
    scroll-margin-block: 0;
  }
  .timeline,
  .library,
  .inspector {
    min-width: 0;
  }
  .library.isMobile,
  .inspector.isMobile {
    display: flex;
  }
  .inspector .toolsnav {
    display: none;
  }
  .items {
    max-height: 420px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .saved {
    max-height: 350px;
  }
  .inspector select {
    font-size: 15px;
  }
  .styles button {
    aspect-ratio: auto;
    height: 52px;
  }
  .heading .row {
    gap: 5px;
  }
  .editor .heading {
    margin-bottom: 12px;
  }
  .timeline .controls {
    gap: 0;
  }
  .timeline .series {
    padding: 6px 9px;
    font-size: 12px;
    gap: 4px;
  }
  .timeline .controls .primary span {
    display: none;
  }
  .strip {
    padding-bottom: 4px;
  }
  .strip button {
    padding: 7px 10px;
    min-height: 51px;
  }
  .strip .thumb,
  .strip .shirt {
    width: 36px;
    height: 36px;
  }
  .duration > input {
    width: 33%;
  }
  .duration label {
    flex: 1;
    margin: 0;
  }
  .duration input[type='range'] {
    width: 100%;
    min-width: 35px;
  }
  .formats button {
    min-width: 36px;
    padding: 6px 10px;
  }
  .monitorTop {
    margin-bottom: 6px;
  }
  .playbar {
    margin-top: 8px;
    gap: 7px;
  }
  .monitor {
    padding-block: 7px 9px;
  }
  .toolsnav button {
    font-size: 11px;
    padding: 5px;
    gap: 3px;
  }
}
@media (max-width: 860px) and (max-height: 590px) {
  .monitor {
    position: relative;
    top: 0;
    z-index: 0;
    height: 260px;
  }
  .mobiletools {
    top: 0;
    scroll-margin-top: 0;
  }
}
@media (max-width: 462px) {
  .editor .heading button {
    font-size: 11px;
    padding: 9px 8px;
    gap: 5px;
  }
  .timeline .controls .icon {
    width: 30px;
  }
  .timeline .row {
    gap: 3px;
  }
  .timeline .row.controls {
    gap: 0;
  }
  .timeline .series {
    padding: 6px 7px;
    margin-right: 1px;
  }
  .timeline .controls .primary {
    padding: 7px;
  }
  .timeline .wraprow h2 {
    font-size: 15px;
  }
  .duration > input {
    font-size: 12px;
  }
  .duration label {
    font-size: 11px;
  }
  .monitorTop .icon {
    width: 30px;
  }
}
#fullview {
  margin: 0;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  max-height: none;
  max-width: none;
  border-radius: 0;
  overflow: hidden;
}
.monitor.expanded {
  position: relative;
  height: 100%;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  padding-block: max(8px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-bottom));
}
.expanded .stage canvas {
  touch-action: none;
}
.expanded .playbar,
.expanded .monitorTop {
  width: min(100%, 760px);
  justify-self: center;
}
.loadingFrame {
  z-index: 2;
  background: #201e32d6;
  color: white;
  font-size: 12px;
  padding: 8px 13px;
  border-radius: 20px;
  animation: showLoader 0.15s 0.18s backwards;
}
@keyframes showLoader {
  from {
    opacity: 0;
  }
}
@media (max-width: 375px) {
  .timeline .controls .primary {
    display: none;
  }
  .timeline .series {
    padding: 6px 7px;
    margin-right: 0;
  }
  .formats button {
    min-width: 30px;
    padding: 6px;
  }
  .monitorTop {
    gap: 4px;
  }
  .playbar .icon {
    width: 26px;
  }
}
@media (max-width: 344px) {
  .timeline .series span {
    display: none;
  }
  .editor .heading button {
    padding-inline: 6px;
  }
  .editor .heading .wraprow {
    gap: 4px;
  }
}
</style>
