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
  Activity,
  Film as FilmIcon,
  Box,
  Type,
  ArrowLeft,
  ArrowRight,
  Undo2,
  Redo2,
  Download,
  LoaderCircle,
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
  masks,
  template,
  pendingDesign,
  pendingBatch,
  pendingItem,
  pendingAlert,
  sharedMedia,
  showProfile,
  textureUrl,
  notify,
  message,
  stamp,
  fileUrl,
  file,
  download,
} from './state'
import { commonLink } from './receive'
import { videoNotice } from '../shared/alerts'
import { MESH, type Job, type Product, type DocumentItem, type Mask } from '../shared/model'
import {
  outfit,
  intro,
  leadOutfit,
  card,
  priceFor,
  bodyIndex,
  bodyLabels,
  attach,
  slotNames,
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
import { png } from './mesh'
import { sources, torsoById, rigidKinds, r6Layer } from './imports'
import { originals, savedOriginal, type Original, type Originals } from './originals'
import type { Wardrobe } from '../worker/library'
import { Renderer, encode } from './renderer'
import Modal from './Modal.vue'
import MaskSeries from './MaskSeries.vue'
import HexField from './HexField.vue'
import MotionPicker from './MotionPicker.vue'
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
const project = ref<Film>({ format: '9:16', clips: [outfit()] })
const id = ref<string>(crypto.randomUUID()),
  name = ref('New project'),
  version = ref(0)
const index = ref(0),
  time = ref(0),
  current = computed(() => project.value.clips[index.value] || project.value.clips[0])
const length = computed(() => total(project.value))
const linkField = ref<HTMLInputElement>()
const originalInput = ref<HTMLInputElement>()
const stage = ref<HTMLCanvasElement>(),
  playing = ref(false),
  failure = ref(''),
  buffering = ref(false)
const expanded = ref(false)
const cameraEdge = ref<'start' | 'end' | null>(null)
const previewClip = ref(false)
let openingCover = false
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
  mobile = ref('library'),
  link = ref('')
const adding = ref(false),
  editorErr = ref('')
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
  { key: 'style', label: 'Avatar', icon: Shirt },
  { key: 'motion', label: 'Motion', icon: Activity },
  { key: 'camera', label: 'Scene', icon: Camera },
  { key: 'text', label: 'Text', icon: Type },
  { key: 'sound', label: 'Audio', icon: Music2 },
]
const options = [
  ['cut', 'Instant'],
  ['fade', 'Fade to black'],
  ['flash', 'Flash'],
  ['push', 'Wipe'],
]
const angles = [
  ['static', 'Still'],
  ['idle', 'R6 idle'],
  ['walk', 'Walk'],
  ['wave', 'Wave'],
  ['spin', 'Spin'],
  ['float', 'Float'],
]
const torsos = [
  ['classic', 'Normal'],
  ['woman', 'Girl'],
  ['girl', 'Woman'],
] as const
const layers = [
  ['shirt', 'Shirt'],
  ['pants', 'Pants'],
  ['graphic', 'T-shirt'],
] as const
function undress(layer: Layer) {
  remember()
  if (current.value.clothing) delete current.value.clothing[layer]
  remember()
}
function changeTorso(value: Clip['torso']) {
  remember()
  current.value.items = current.value.items.filter((i) => i.mode !== 'body' || i.kind !== 27)
  current.value.torso = value
  current.value.classicArms = false
  remember()
}
const json = computed(() => JSON.stringify(project.value))
const normalizedName = computed(() => name.value.trim() || 'New project')
const dirty = computed(() => synced.value !== json.value + normalizedName.value)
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
  if (dirty.value && message.value === 'Project saved to the cloud.') message.value = ''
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
    const edge = !playing.value && cameraEdge.value
    const initial = !playing.value && pos.fraction * pos.c.duration < 0.01
    const previewTitle = initial && pos.c.card && pos.c.transition !== 'cut'
    const fraction =
      !playing.value && openingCover && pos.c.reveal
        ? 0.65
        : edge
          ? edge === 'end'
            ? 1
            : 0
          : previewTitle
            ? Math.min(0.5, 0.52 / pos.c.duration)
            : pos.fraction
    await renderer.present(
      project.value.clips,
      pos.index,
      fraction,
      time.value,
      !!edge || (initial && !pos.c.card),
    )
    if (rev !== revision) return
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
  previewOpening = false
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
  if (start) audio.play().catch(() => notify('Audio playback blocked by the browser.', true))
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
    if (previewOpening) {
      previewOpening = false
      seek(previewUntil)
      return
    }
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
  const loading = renderer && !renderer.has(project.value.clips, pos.index)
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
  openingCover = false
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
function seek(t: number, cover = false) {
  pause()
  openingCover = cover
  cameraEdge.value = null
  time.value = Math.max(0, Math.min(t, length.value))
  index.value = position(project.value, time.value).index
  audioSync()
  void repaint()
}
function choose(i: number) {
  selectedObject.value = ''
  const c = project.value.clips[i]
  const start = project.value.clips.slice(0, i).reduce((a, b) => a + b.duration, 0)
  seek(start + 0.001, !!c?.reveal)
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
  if (changed) notify('Project updated. Undo restores the previous shots.')
}
function showCamera(edge: 'start' | 'end') {
  pause()
  cameraEdge.value = edge
  const start = project.value.clips.slice(0, index.value).reduce((s, c) => s + c.duration, 0)
  time.value = start + (edge === 'end' ? current.value.duration - 0.0001 : 0)
  audioSync()
  void repaint()
}
let previewOpening = false
function playOpening() {
  if (playing.value) return pause()
  seek(project.value.clips.slice(0, index.value).reduce((n, c) => n + c.duration, 0))
  previewUntil = Math.min(length.value, time.value + current.value.duration + 0.7)
  play()
  previewClip.value = true
  previewOpening = true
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
  Object.assign(c, { angle: 0, zoom: 1, tilt: 0, focus: 'body', movement: 'still' })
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
  notify('Backdrop applied to all outfits. Camera settings are unchanged.')
}
function applyCameras() {
  remember()
  for (const c of project.value.clips) copyCamera(c, current.value)
  remember()
  notify('Camera settings applied to all outfits.')
}
function add(c?: Clip) {
  if (project.value.clips.length >= 60) {
    notify('A project can contain up to 60 outfits.', true)
    return
  }
  remember()
  const n = project.value.clips.filter((x) => !x.card).length
  const next: Clip = c ? JSON.parse(JSON.stringify(c)) : outfit(n)
  next.id = crypto.randomUUID()
  if (c) next.title = (next.title + ' · copy').slice(0, 44)
  project.value.clips.splice(index.value + 1, 0, next)
  choose(index.value + 1)
  remember()
}
function erase() {
  remember()
  const label =
    current.value.card === 'intro' ? 'Intro' : current.value.card === 'outro' ? 'End screen' : 'Outfit'
  if (project.value.clips.length === 1) project.value.clips = [outfit()]
  else removeClip(project.value, index.value)
  choose(Math.min(index.value, project.value.clips.length - 1))
  remember()
  notify(label + ' deleted. Use Undo to restore it.')
}
function move(from: number, to: number) {
  if (from < 0 || to < 0 || to >= project.value.clips.length || from === to) return
  remember()
  const [m] = project.value.clips.splice(from, 1)
  project.value.clips.splice(to, 0, m)
  choose(to)
  remember()
}
const cutting = ref(false)
const cutPoint = computed(() => {
  const { c, start, fraction } = position(project.value, time.value)
  return { start, offset: fraction * c.duration, end: c.duration }
})
function startCut() {
  pause()
  const { start, offset, end } = cutPoint.value
  if (end < 1) {
    notify('A split needs at least one second of footage.', true)
    return
  }
  cutting.value = !cutting.value
  if (cutting.value && (offset < 0.5 || end - offset < 0.5)) seek(start + end / 2)
  if (cutting.value)
    nextTick(() =>
      document.querySelector('.split-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    )
}
watch(
  () => current.value.id,
  () => (cutting.value = false),
)
function trim(which: 'before' | 'after') {
  const { offset, end } = cutPoint.value
  if (offset < 0.49 || end - offset < 0.49) return
  remember()
  try {
    const right = divideShot(current.value, offset / end)
    if (which === 'before') Object.assign(current.value, { ...right, id: current.value.id })
    cutting.value = false
    choose(index.value)
    remember()
  } catch (e) {
    notify(e)
  }
}
function split() {
  const { c, fraction } = position(project.value, time.value)
  if (
    fraction * c.duration < 0.49 ||
    (1 - fraction) * c.duration < 0.49 ||
    project.value.clips.length >= 60
  ) {
    notify('Place the cursor at least 0.5 s from each end.', true)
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
  if (current.value.card) return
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
function openPanel(p: string) {
  mobile.value = p
  if (p !== 'library') panel.value = p
  if (
    p === 'camera' &&
    scenePanel.value === 'camera' &&
    !current.value.card &&
    !playing.value &&
    !cameraEdge.value
  )
    showCamera('start')
  if (innerWidth <= 860)
    nextTick(() =>
      document.querySelector('.editgrid .isMobile')?.scrollIntoView({ block: 'start', behavior: 'instant' }),
    )
}
type Picked = Original & { texture?: string; privateFile?: string; modelFile?: string }
function displayItem(c: Clip) {
  return c.card
    ? c.picture
    : c.items.find((x) => x.mode === 'mask')?.image || c.items[0]?.image || c.clothing?.shirt?.thumb || ''
}
const progressImport = ref('')
const autoPrice = computed(() => priceFor({ ...current.value, price: '' }))
function skinTone(hex: string) {
  remember()
  Object.assign(current.value, { skin: hex, arms: hex, top: hex, pants: hex })
  remember()
}
function removeItem(i: number) {
  remember()
  current.value.items.splice(i, 1)
  selectedObject.value = ''
  remember()
}
function resetFit() {
  if (!editable.value) return
  remember()
  Object.assign(editable.value, { y: 0, z: 0, angle: 0, scale: 1 })
  remember()
}
const hasOpening = computed(() => project.value.clips.some((c) => c.card === 'intro'))
const nextOutfit = computed(() => leadOutfit(project.value.clips, index.value))
const scenePanel = ref<'background' | 'camera'>('background')
function editOutfit() {
  const target = nextOutfit.value
  if (target) choose(project.value.clips.indexOf(target))
  else add()
  openPanel('style')
}
function titleCard(type: 'intro' | 'outro') {
  if (type === 'intro' && hasOpening.value) {
    choose(project.value.clips.findIndex((c) => c.card === 'intro'))
    return
  }
  if (project.value.clips.length >= 60) {
    notify('Maximum of 60 shots per project.', true)
    return
  }
  remember()
  const at = type === 'intro' ? 0 : project.value.clips.length
  project.value.clips.splice(at, 0, type === 'intro' ? intro() : card(type, group.groupName, group.icon))
  choose(at)
  remember()
  if (innerWidth <= 860)
    nextTick(() =>
      document.querySelector('.editgrid .inspector')?.scrollIntoView({ block: 'start', behavior: 'instant' }),
    )
}
function upgradeIntro() {
  const c = current.value
  remember()
  Object.assign(c, intro(c.picture), { id: c.id })
  delete c.segment
  choose(index.value)
  remember()
}
const pictureBusy = ref(false)
let pictureRevision = 0
async function picture(input: HTMLInputElement) {
  const f = input.files?.[0],
    c = current.value
  input.value = ''
  if (!f) return
  pause()
  pictureBusy.value = true
  const request = ++pictureRevision
  const original = c.picture
  try {
    const url = fileUrl(await file(await png(f), 'image', group.id))
    if (request !== pictureRevision || disposed) return
    if (c.picture !== original || !project.value.clips.includes(c))
      throw Error('The card changed while loading the photo.')
    remember()
    c.picture = url
    remember()
    if (c.reveal && c === current.value) choose(index.value)
  } catch (e) {
    notify(e)
  } finally {
    if (request === pictureRevision) pictureBusy.value = false
  }
}
function duplicateToAll() {
  remember()
  const { pose, duration, transition, turns } = current.value
  for (const c of project.value.clips) if (!c.card) Object.assign(c, { pose, duration, transition, turns })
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
async function applyTo(c: Clip, p: Picked, files?: Originals) {
  const torso = torsoById.get(p.id)
  if (torso && !p.part && !p.saved) {
    c.items = c.items.filter((i) => i.mode !== 'body' || i.kind !== 27)
    c.torso = torso
    c.classicArms = false
    return
  }
  const layer = r6Layer[p.kind]
  if (layer) {
    const { clothing } = await import('./wardrobe')
    const entry = await clothing(p, group.id, files)
    if (layer === 'face') {
      c.face = entry
      c.items = c.items.filter((i) => i.mode !== 'mask')
    } else c.clothing = { ...c.clothing, [layer]: entry }
    return
  }
  const texture =
    p.texture ||
    (!p.mount && !p.part && !p.saved ? masks.value.find((m) => m.id === p.id)?.texture : undefined)
  let entry: EditItem
  if (texture || p.privateFile) {
    entry = baseItem({ ...p, texture }, 'mask')
    if (!entry.image) entry.image = texture ? textureUrl(texture) : fileUrl(p.privateFile!)
    c.face = undefined
  } else {
    if (p.kind >= 64 && p.kind <= 72)
      throw Error('This layered item needs a body with clothing cages. The R6 rig has none.')
    const body = bodyIndex(p.kind) >= 0
    if (!body && !rigidKinds.has(p.kind)) throw Error('This item cannot be worn on an R6 avatar.')
    const { fitItem } = await import('./wardrobe')
    entry = baseItem(p, body ? 'body' : 'rigid')
    await fitItem(entry, p, group.id, files)
  }
  const items = c.items.filter(
    (it) =>
      it.id !== entry.id &&
      (!['poster', 'mask'].includes(entry.mode) || it.mode !== entry.mode) &&
      !(entry.mode === 'body' && it.mode === 'body' && bodyIndex(entry.kind) === bodyIndex(it.kind)),
  )
  if (items.length >= 24) throw Error('There are already 24 items on this outfit.')
  c.items = [...items, entry]
}
async function importFiles(input: HTMLInputElement) {
  const selected = Array.from(input.files || [])
  input.value = ''
  if (!selected.length) return
  try {
    const files = originals(selected)
    if (!link.value.trim()) link.value = [...files.models.keys()].join(' ')
    const ids = sources(link.value)
    if (
      ids.some((s) => s.type !== 'item') ||
      [...files.models.keys()].some((id) => !ids.some((s) => s.id === id))
    )
      throw Error('Each original model must match an item ID in the field.')
    await importItem(undefined, files)
  } catch (e) {
    failures.value = []
    editorErr.value = (e as Error).message
  }
}
async function importItem(chosen?: Picked | Picked[], files?: Originals) {
  if (adding.value) return
  if (current.value.card) {
    notify('Choose an outfit in the timeline to wear an item.', true)
    return
  }
  pause()
  remember()
  adding.value = true
  editorErr.value = ''
  failures.value = []
  const target = current.value
  const next = JSON.parse(JSON.stringify(target)) as Clip
  const original = JSON.stringify(target)
  const problems: string[] = []
  const films = [project.value, ...projects.value.map((d) => d.data as Film)]
  const saved = (id: string) => (files ? undefined : savedOriginal(id, films))
  let count = 0,
    skipped = 0
  async function addItem(p: Picked) {
    try {
      progressImport.value = p.name
      await applyTo(next, p, files)
      count++
    } catch (e) {
      problems.push(p.name + ' · ' + (e as Error).message)
    }
  }
  try {
    if (Array.isArray(chosen)) {
      for (const piece of chosen) {
        if (!editing || profile.value.id !== group.id) throw Error('Adding interrupted after page change.')
        await addItem(saved(piece.id) || allItems.value.find((x) => x.id === piece.id) || piece)
      }
    } else if (chosen) await addItem(chosen)
    else
      for (const input of sources(link.value)) {
        if (!editing || profile.value.id !== group.id) throw Error('Import interrupted after page change.')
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
              throw Error('This outfit does not contain any R6 compatible elements.')
            Object.assign(next, outfit.colors, { title: outfit.name })
            skipped += outfit.skipped
            for (const piece of outfit.assets) {
              if (!editing || profile.value.id !== group.id) break
              await addItem(saved(piece.id) || allItems.value.find((x) => x.id === piece.id) || piece)
            }
            if (!ids.length) count++
          } else {
            const id = input.id
            const existing = saved(id)
            if (existing) {
              await addItem(existing)
              continue
            }
            if (files?.models.has(id)) {
              const { videoItem } = await import('./wardrobe')
              await addItem(await videoItem(id, group.id, files))
              continue
            }
            const design = designs.value.find((j) => j.marketId === id)
            if (
              design &&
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
            if (torsoById.has(id)) await addItem({ id, name: 'R6 torso', kind: 27, price: null, image: '' })
            else if (local) await addItem(local)
            else {
              const item = await api<Product>('item?id=' + id, undefined, group.id).catch(async (err) => {
                if (err.status === 401 || err.status === 429) throw err
                // A missing catalogue card need not block an accessible model.
                const { videoItem } = await import('./wardrobe')
                return videoItem(id, group.id, files)
              })
              await addItem(item)
            }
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
      throw Error('The outfit changed. Add the item again.')
    if (count) {
      Object.assign(target, next)
      selectedObject.value = ''
      if (!chosen && !problems.length) link.value = ''
      remember()
      if (innerWidth <= 860 && !problems.length)
        document.querySelector('.monitor')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      notify(count === 1 ? 'Outfit updated.' : count + ' items added.')
    }
    if (skipped)
      problems.push(
        skipped === 1
          ? 'One item is not supported on this R6.'
          : skipped + ' items are not supported on this R6.',
      )
    failures.value = problems
    if (problems.length) editorErr.value = count ? 'Partial import' : 'Could not add item'
  } catch (e) {
    editorErr.value = (e as Error).message
  } finally {
    progressImport.value = ''
    adding.value = false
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
function insertSeries(clips: Clip[], start: number) {
  remember()
  project.value.clips = clips
  modal.value = ''
  choose(start)
  remember()
  if (innerWidth <= 860)
    nextTick(() => document.querySelector('.monitor')?.scrollIntoView({ block: 'start' }))
  notify('Batch added. You can edit each shot.')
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
      throw Error('Select the outfit again.')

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

    openPanel('library')
    notify('Link received. Touch + to add to the outfit.')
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
    void loadDesigns()
    openPanel('library')
    await useDesign(job)
    return
  }
  if (!pendingItem.value) return
  link.value = pendingItem.value
  pendingItem.value = ''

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
    if (explicit && !dirty.value) notify('Project saved to the cloud.')
  } catch (e) {
    const status = (e as { status?: number }).status
    // Never replay a copy under a fresh id or retry stale versions. The server
    // accepts a lost acknowledgement only for an identical document.
    waitingForNetwork.value = !copy && dirty.value && (!status || status >= 500)
    if (waitingForNetwork.value) {
      saveIssue.value = 'Online recording interrupted.'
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
  project.value = doc ? JSON.parse(JSON.stringify(doc.data)) : { format: '9:16', clips: [outfit()] }
  id.value = doc?.id || crypto.randomUUID()
  name.value = doc?.name || 'New project'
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
  return n + (n === 1 ? ' shot · ' : ' shots · ') + seconds(total(d.data))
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
  notify('Shot recovered. Undo removes the copy.')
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
    if (f.size > 6000000 || !f.type.startsWith('audio/')) throw Error('Choose an audio file of up to 6 MB.')
    pause()
    const ctx = new OfflineAudioContext(1, 1, 44100)
    await ctx.decodeAudioData(await f.arrayBuffer()).catch(() => {
      throw Error('Choose a supported MP3, AAC or WAV file up to 6 MB.')
    })
    const audio = await file(f, 'audio', group.id)
    if (disposed || project.value !== destination || destination.audio !== prior)
      throw Error('The project or track has changed. Choose the sound again.')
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
  notify('Shots synced to the beat. Undo restores the previous timings.')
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
    notify('The list of your videos is up to date in My Exports.')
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
    exportError.value = controller.signal.aborted ? 'Export stopped.' : (e as Error).message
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
    failure.value = 'This device cannot render WebGL.'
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
          <h1>Video editor</h1>
          <span class="tag gray">{{ seconds(length) }}</span>
          <button
            v-if="exportsList.length || unconfirmed"
            class="tag video-access"
            @click="showVideos"
            aria-label="My exports"
          >
            <LoaderCircle v-if="activeVideo" class="spin" /><CloudDownload v-else />
            {{ activeVideo ? 'Export ' + activeVideo.percent + ' %' : 'My exports' }}
          </button>
        </div>
        <div class="row projectTitle">
          <input
            maxlength="70"
            v-model="name"
            aria-label="Project name"
            @blur="name = name.trim() || 'New project'"
          /><small v-if="(dirty || saving) && !saveIssue" class="row"
            ><LoaderCircle class="spin" v-if="saving" />{{ saving ? 'Saving…' : 'Pending' }}</small
          ><small v-else-if="version && !dirty" class="row positive"><CloudCheck /> Saved</small>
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
          <FolderOpen />Projects
        </button>
        <button @click="save()" :disabled="saving">
          <LoaderCircle v-if="saving" class="spin" /><Save v-else />Save
        </button>
        <button class="primary" @click="startExport" :disabled="!!failure || adding || pictureBusy">
          <Download />Export
        </button>
      </div>
    </div>
    <div v-if="(recovered || localSource) && !saveIssue" class="note row wraprow section">
      <History /><span class="grow" v-if="localSource"
        >Recovered from this device. Save to keep this copy online.</span
      >
      <span class="grow" v-else>Copy version {{ recovered }}. The original project is unchanged.</span>
      <button :disabled="saving" @click="save()">Save this copy</button>
    </div>
    <div class="note row wraprow section" v-else-if="notes.length && !saveIssue">
      <MonitorSmartphone /><span class="grow">There is still a change to check on this device.</span>
      <button
        @click="
          () => {
            pause()
            refresh()
            modal = 'projects'
          }
        "
      >
        View copies
      </button>
    </div>
    <div class="warn row wraprow section" v-if="saveIssue" role="status">
      <span class="grow"
        >{{ saveIssue }}
        <template v-if="dirty && stored">Encrypted copy on this device for this session.</template>
        <template v-else-if="dirty && unavailable">Local copy unavailable. Keep this tab open.</template>
      </span>
      <button v-if="waitingForNetwork" :disabled="saving" @click="save()">Retry</button>
      <button v-else :disabled="saving" @click="save(true, true)">Save Copy</button>
    </div>
    <div class="editgrid">
      <section class="library card stack" :class="{ isMobile: mobile === 'library' && !current.card }">
        <template v-if="current.card">
          <div class="row between">
            <h2>{{ current.card === 'intro' ? 'Intro' : 'End screen' }}</h2>
            <span class="tag gray">{{ current.duration }} s</span>
          </div>
          <div class="card-summary stack tight" v-if="current.reveal">
            <FilmIcon />
            <b>First outfit</b>
            <span class="truncate">{{ nextOutfit?.title || 'No outfit selected' }}</span>
            <small>Changes to this outfit appear in the blurred preview.</small>
          </div>
          <button @click="editOutfit"><Shirt />{{ nextOutfit ? 'Edit outfit' : 'Add outfit' }}</button>
        </template>
        <template v-else>
          <div class="row between">
            <h2>Roblox items</h2>
            <span class="tag gray">R6</span>
          </div>
          <form class="row url" @submit.prevent="importItem()">
            <input
              v-model="link"
              ref="linkField"
              aria-label="Roblox item ID or link"
              placeholder="Paste an item ID or link"
              inputmode="url"
              autocomplete="off"
              maxlength="4096"
              :disabled="adding"
              @paste="pasteRoblox"
              @input="editorErr = ''"
            />
            <button class="primary" title="Add item" aria-label="Add item" :disabled="!link.trim() || adding">
              <LoaderCircle v-if="adding" class="spin" /><Plus v-else />
            </button>
          </form>
          <small v-if="adding" role="status" class="truncate">Fitting {{ progressImport }} on R6…</small>
          <div class="warn issues" v-if="editorErr">
            <div class="row between">
              <b>{{ editorErr }}</b><button class="plain" @click="editorErr = ''"><X /></button>
            </div>
            <div v-for="(fail, i) in failures" :key="i">{{ fail }}</div>
          </div>
          <small>Separate IDs or links with spaces. Video access is shared across group devices.</small>
          <details class="originals">
            <summary>Use original files</summary>
            <p>
              For restricted items, select the original RBXM or RBXMX and its mesh and texture together. Name
              each file with its own Roblox ID.
            </p>
            <small>Item ID.rbxm · Mesh ID.mesh or .obj · Texture ID.png</small>
            <button type="button" class="plain" :disabled="adding" @click="originalInput?.click()">
              <CloudUpload /> Choose files
            </button>
            <input
              ref="originalInput"
              type="file"
              hidden
              multiple
              accept=".rbxm,.rbxmx,.mesh,.obj,.png,.jpg,.jpeg,.webp"
              @change="importFiles($event.target as HTMLInputElement)"
            />
          </details>
          <div class="worn-list stack tight">
            <h3>Wearing</h3>
            <div
              v-if="
                !current.face && !current.items.length && !Object.values(current.clothing || {}).some(Boolean)
              "
              class="wear-empty"
            >
              <Shirt /><b>No items yet</b><small>Add hair, clothing or accessories.</small>
            </div>
            <template v-for="[layer, label] of layers" :key="layer">
              <div class="row worn" v-if="current.clothing?.[layer]">
                <img
                  class="thumb"
                  :src="current.clothing[layer]?.thumb || fileUrl(current.clothing[layer]!.file)"
                />
                <span class="grow truncate"
                  >{{ current.clothing[layer]?.name }}<small>{{ label }}</small></span
                >
                <button class="icon danger" :aria-label="'Remove ' + label" @click="undress(layer)">
                  <X />
                </button>
              </div>
            </template>
            <div v-if="current.face" class="row worn">
              <img class="thumb" :src="fileUrl(current.face.file)" /><span class="grow truncate"
                >{{ current.face.name }}<small>Face</small></span
              ><button class="icon danger" @click="current.face = undefined" title="Remove face">
                <X />
              </button>
            </div>
            <div class="row worn" v-for="(it, i) in current.items" :key="it.id">
              <img v-if="it.image" :src="it.image" class="thumb" /><Box v-else /><span class="grow truncate"
                >{{ it.name
                }}<small>{{
                  it.mode === 'poster'
                    ? 'Thumbnail'
                    : it.mode === 'mask'
                      ? '3D mask'
                      : it.mode === 'body'
                        ? (it.kind === 79 ? 'Head · Neutral pose' : bodyLabels[bodyIndex(it.kind)]) +
                          ' · 3D · ' +
                          it.id
                        : slotNames[it.slot] + (it.mode === 'rigid' && it.modelFile ? ' · 3D · ' + it.id : '')
                }}</small></span
              >
              <button
                v-if="it.mode === 'object' || it.mode === 'rigid'"
                class="icon"
                title="Adjust item"
                @click="selectedObject = selectedObject === it.id ? '' : it.id"
              >
                <SlidersHorizontal />
              </button>
              <button
                @click="
                  () => {
                    removeItem(i)
                  }
                "
                class="icon danger"
                title="Remove item"
              >
                <X />
              </button>
            </div>
            <div v-if="editable" class="stack tight">
              <button
                type="button"
                class="plain"
                :disabled="adding"
                v-if="editable.mode === 'object' || editable.mount"
                @click="
                  importItem({
                    id: editable.id,
                    name: editable.name,
                    kind: editable.kind,
                    image: editable.image,
                    price: editable.price ?? null,
                  })
                "
              >
                <RefreshCw /> Refit from Roblox
              </button>
              <button type="button" class="plain" @click="resetFit"><RotateCcw /> Reset fit</button>
              <label v-if="editable.mode === 'object'"
                >Position<select v-model="editable.slot">
                  <option v-for="s in slotOptions" :key="s" :value="s">{{ slotNames[s] }}</option>
                </select></label
              >
              <label v-for="k in ['scale', 'y', 'z', 'angle'] as const" :key="k"
                >{{ { scale: 'Scale', y: 'Height', z: 'Depth', angle: 'Rotation' }[k] }} ·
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
          <div
            v-if="current.items.length || Object.values(current.clothing || {}).some(Boolean)"
            class="row between wear-total"
          >
            <strong>Outfit price</strong
            ><button class="plain" type="button" @click="openPanel('text')">
              {{ priceFor(current) === null ? 'Set price' : priceFor(current) + ' R$' }}<ChevronRight />
            </button>
          </div>
        </template>
      </section>
      <dialog
        v-if="expanded"
        id="fullview"
        ref="previewDialog"
        aria-label="Project preview"
        @close="closePreview"
      ></dialog>
      <div v-if="expanded" class="monitor placeholder" aria-hidden="true" />
      <Teleport :to="expanded ? '#fullview' : 'body'" :disabled="!expanded">
        <section class="monitor card" :class="{ expanded }">
          <div class="monitorTop row between">
            <div class="row">
              <button title="Undo" class="icon" :disabled="!undoStack.length" @click="restore(true)">
                <Undo2 /></button
              ><button title="Redo" class="icon" :disabled="!redoStack.length" @click="restore(false)">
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
              <button class="icon" title="Reset camera" :disabled="!!current.card" @click="resetCamera">
                <RotateCcw />
              </button>
              <button
                ref="expandButton"
                class="icon"
                :title="expanded ? 'Exit full screen' : 'Enlarge preview'"
                :aria-pressed="expanded"
                @click="togglePreview"
              >
                <Shrink v-if="expanded" /><Expand v-else />
              </button>
            </div>
          </div>
          <div class="stage">
            <canvas ref="stage" @pointerdown="down" @pointermove="turn" aria-label="3D editing preview" />
            <div class="warn" v-if="failure">{{ failure }}</div>
            <div role="status" v-else-if="buffering" class="loadingFrame row">
              <LoaderCircle class="spin" />Loading outfit…
            </div>
          </div>
          <div class="playbar row">
            <button class="icon" title="Go to start" @click="seek(0)"><SkipBack /></button>
            <button class="dark" :title="playing ? 'Pause' : 'Play'" @click="play">
              <Pause v-if="playing" /><Play v-else fill="currentColor" />
            </button>
            <input
              type="range"
              min="0"
              :max="length"
              step=".001"
              :value="time"
              aria-label="Playback position"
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
      <section class="inspector card stack" :class="{ isMobile: mobile !== 'library' || !!current.card }">
        <div class="toolsnav" v-if="!current.card">
          <button
            v-for="t in tabs"
            :key="t.key"
            :class="{ active: panel === t.key }"
            @click="openPanel(t.key)"
          >
            <component :is="t.icon" />{{ t.label }}
          </button>
        </div>
        <div class="stack intro-form" v-if="current.reveal">
          <div class="row between">
            <button class="return-outfit icon" title="Return to outfit" @click="editOutfit">
              <ArrowLeft />
            </button>
            <h3 class="grow">Intro</h3>
            <button type="button" class="try-intro" @click="playOpening" :disabled="pictureBusy">
              <Pause v-if="playing" /><Play v-else />{{ playing ? 'Pause' : 'Preview intro' }}
            </button>
          </div>
          <label class="logo-input" :class="{ filled: current.picture }">
            <LoaderCircle v-if="pictureBusy" class="spin" />
            <img v-else-if="current.picture" :src="current.picture" alt="Intro logo" />
            <ImageIcon v-else />
            <strong>{{
              pictureBusy ? 'Uploading…' : current.picture ? 'Replace logo' : 'Add anime logo'
            }}</strong>
            <small v-if="!current.picture">Transparent PNG, JPG or WebP</small>
            <input
              aria-label="Intro logo"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              :disabled="pictureBusy"
              @change="picture($event.target as HTMLInputElement)"
            />
          </label>
          <div class="row between logo-actions">
            <button
              class="plain"
              v-if="group.icon && current.picture !== group.icon"
              :disabled="pictureBusy"
              @click="
                () => {
                  current.picture = group.icon
                  choose(index)
                }
              "
            >
              Use group icon
            </button>
            <button
              class="plain"
              v-if="current.picture"
              :disabled="pictureBusy"
              @click="current.picture = ''"
            >
              Remove logo
            </button>
          </div>
          <label
            >Intro title<input class="code-field" v-model="current.text" maxlength="60" placeholder="OUTFITS"
          /></label>
          <small v-if="current.picture"
            >Your logo rises over the blurred outfit, then cuts to the full look.</small
          >
          <small v-else>Add a logo to animate it or keep a title-only intro.</small>
          <button class="primary" @click="editOutfit">
            <ArrowRight />{{ nextOutfit ? 'Back to outfit' : 'Add outfit' }}
          </button>
          <button class="plain danger" @click="erase"><Trash2 />Remove intro</button>
        </div>
        <div class="stack" v-else-if="current.card">
          <button @click="editOutfit"><ArrowLeft />Back to outfit</button>
          <h3>{{ current.card === 'intro' ? 'Introduction' : 'End screen' }}</h3>
          <button v-if="current.card === 'intro'" @click="upgradeIntro"><FilmIcon />Use blurred intro</button>
          <label>Title<input maxlength="60" v-model="current.text" /></label>
          <label>Subtitle<input maxlength="90" v-model="current.subtitle" /></label>
          <label>Text<input type="color" v-model="current.ink" /></label>
          <BackdropControls
            :clip="current"
            :format="project.format"
            :multiple="false"
            @mark="remember"
            @pause="pause"
          />
          <label class="drop"
            ><ImageIcon />Import Image<input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change="picture($event.target as HTMLInputElement)"
          /></label>
          <div class="row">
            <button v-if="group.icon" @click="current.picture = group.icon">Group logo</button
            ><button v-if="current.picture" @click="current.picture = ''">No image</button>
          </div>
          <MotionPicker
            :clip="current"
            :playing="previewClip"
            @mark="remember"
            @pause="pause"
            @preview="previewMotion"
          />
          <button @click="erase"><Trash2 />Remove this screen</button>
        </div>
        <div class="stack" v-else-if="panel === 'style'">
          <div class="row between">
            <h3>Avatar</h3>
            <span class="tag gray">{{ index + 1 }} / {{ project.clips.length }}</span>
          </div>
          <div class="row torso">
            <strong>R6 torso</strong>
            <div class="tabs grow" role="group" aria-label="R6 torso">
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
            <label class="row"><input type="checkbox" v-model="current.classicArms" />Classic arms</label>
          </div>
          <div class="row between">
            <b>Skin tone</b><HexField label="Skin tone" :value="current.skin" @change="skinTone" />
          </div>
          <hr class="panel-rule" />
          <div class="row between">
            <h3>Opening</h3>
            <span v-if="hasOpening" class="tag">Added</span>
          </div>
          <button class="intro-link" @click="titleCard('intro')">
            <FilmIcon /><span class="grow"
              >{{ hasOpening ? 'Edit intro' : 'Add intro' }}<small>Logo over a blurred outfit</small></span
            ><ChevronRight />
          </button>
        </div>
        <div class="stack" v-else-if="panel === 'motion'">
          <MotionPicker
            :clip="current"
            :playing="previewClip"
            @mark="remember"
            @pause="pause"
            @preview="previewMotion"
          />
          <button v-if="severalOutfits" @click="duplicateToAll">
            Apply timing and motion to all outfits
          </button>
        </div>
        <div class="stack" v-else-if="panel === 'camera'">
          <div class="tabs scene-tabs" role="group" aria-label="Scene settings">
            <button :class="{ active: scenePanel === 'background' }" @click="scenePanel = 'background'">
              <ImageIcon />Backdrop
            </button>
            <button
              :class="{ active: scenePanel === 'camera' }"
              @click="
                () => {
                  scenePanel = 'camera'
                  showCamera('start')
                }
              "
            >
              <Camera />Camera
            </button>
          </div>
          <BackdropControls
            v-if="scenePanel === 'background'"
            :clip="current"
            :format="project.format"
            :multiple="severalOutfits"
            @mark="remember"
            @pause="pause"
            @batch="applyBackdrops"
          />
          <CameraControls
            v-else
            :clip="current"
            :edge="cameraEdge"
            :preview="previewClip"
            @mark="remember"
            @show="showCamera"
            @play="previewMotion"
            @copy="applyCameras"
          />
        </div>
        <div class="stack" v-else-if="panel === 'text'">
          <h3>Outfit details</h3>
          <div class="fields">
            <label
              >Outfit code<input
                class="code-field"
                v-model.trim="current.code"
                maxlength="24"
                placeholder="e.g. BE1AED"
            /></label>
            <label
              >Price in Robux<input
                type="number"
                min="0"
                max="99999999"
                v-model.number="current.price"
                :placeholder="autoPrice === null ? 'Manual price' : 'Auto · ' + autoPrice"
                @input="current.showPrice = true"
            /></label>
          </div>
          <label class="row"
            ><input type="checkbox" v-model="current.showPrice" />Show price
            <small v-if="priceFor(current) !== null">{{ priceFor(current) }} R$</small></label
          >
          <small v-if="priceFor(current) === null && current.showPrice"
            >Enter a price to include items with no listed cost.</small
          >
          <h3>Text on screen</h3>
          <label
            >For this outfit<input v-model="current.text" maxlength="60" placeholder="Title or item ID"
          /></label>
          <div class="row">
            <label class="grow"
              >Position<select v-model="current.textPos">
                <option value="top">Top</option>
                <option value="center">Centered</option>
                <option value="bottom">Bottom</option>
              </select></label
            >
            <label>Color<input type="color" v-model="current.ink" /></label>
          </div>
          <button v-if="current.items.length" @click="current.text = current.items[0].name">
            Use item name
          </button>
          <button
            v-if="current.items[0]?.id && /^\d+$/.test(current.items[0].id)"
            @click="current.text = current.items[0].id"
          >
            Use item ID
          </button>
          <button class="ghost danger" v-if="current.text" @click="current.text = ''">
            <Trash2 /> Clear Text
          </button>
          <button @click="titleCard('outro')"><Plus />End screen</button>
        </div>
        <div class="stack" v-else>
          <h3>Audio track</h3>
          <label class="drop"
            ><LoaderCircle v-if="audioBusy" class="spin" /><Music2 v-else />{{
              project.audio ? 'Replace' : 'Import sound'
            }}<small>MP3, AAC or WAV · 6 MB max</small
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
              >Sound start (s)<input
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
              >Audio fade · {{ project.audio.fade ?? 0.3 }} s<input
                type="range"
                min="0"
                max="3"
                step=".1"
                v-model.number="project.audio.fade"
                @input="audioSync()"
            /></label>
            <small>Short tracks loop to match the video.</small>
            <button
              :disabled="audioBusy"
              @click="
                () => {
                  pause()
                  modal = 'tempo'
                }
              "
            >
              <Music2 /> Sync to beat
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
              <Trash2 />Delete Track
            </button>
          </template>
        </div>
      </section>
      <div v-if="!current.card" class="mobiletools toolsnav card">
        <button :class="{ active: mobile === 'library' }" @click="openPanel('library')"><Box />Items</button>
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
              title="Arrange shots"
              aria-label="Arrange shots"
              :disabled="adding || rendering"
              @click="openBoard"
            >
              <LayoutGrid />Timeline <span class="tag gray">{{ project.clips.length }}</span>
            </button>
          </h2>
          <div class="row controls">
            <button title="Move left" class="icon" :disabled="index === 0" @click="move(index, index - 1)">
              <ArrowLeft />
            </button>
            <button
              title="Move right"
              class="icon"
              :disabled="index === project.clips.length - 1"
              @click="move(index, index + 1)"
            >
              <ArrowRight />
            </button>
            <button title="Duplicate outfit" class="icon" @click="add(current)"><Copy /></button>
            <button title="Delete outfit" class="icon danger" @click="erase"><Trash2 /></button>
            <button class="primary" title="New outfit" @click="add()"><Plus /><span>Add</span></button>
          </div>
        </div>
        <div class="strip" ref="strip">
          <button
            v-if="!hasOpening"
            class="plustile intro-tile"
            aria-label="Add video intro"
            :disabled="adding"
            @click="titleCard('intro')"
          >
            <FilmIcon />Intro
          </button>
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
            <span v-if="c.reveal && !c.picture" class="shirt"><FilmIcon /></span>
            <img v-else-if="displayItem(c)" class="thumb" :src="displayItem(c)" /><span v-else class="shirt"
              ><Shirt :fill="c.top" :color="c.top"
            /></span>
            <span class="grow truncate"
              >{{ c.title
              }}<small
                >{{ c.duration }} s ·
                {{
                  c.reveal
                    ? 'Reveal'
                    : c.card
                      ? 'Title'
                      : c.movement === 'path'
                        ? 'Path'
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
          <button class="plustile" @click="add()" title="Add an outfit"><Plus /></button>
        </div>
        <div class="row duration">
          <input
            aria-label="Name of the outfit"
            v-model="current.title"
            maxlength="44"
            placeholder="Name of the outfit"
          />
          <label class="row"
            >Duration<input
              type="range"
              aria-label="Shot duration"
              min=".5"
              max="12"
              step=".1"
              v-model.number="current.duration"
              @input="cameraEdge === 'end' ? showCamera('end') : choose(index)"
            /><b>{{ current.duration }} s</b></label
          >
          <button
            class="split-toggle"
            title="Split or trim shot"
            :aria-expanded="cutting"
            @click="startCut"
            :disabled="current.duration < 1 || current.reveal"
          >
            <Scissors />Split
          </button>
        </div>
        <div v-if="cutting" class="split-panel stack tight">
          <div class="row between">
            <strong>Split or trim</strong><small>Keep at least 0.5 s on each side.</small
            ><button class="icon" aria-label="Close split tool" @click="cutting = false"><X /></button>
          </div>
          <div class="row">
            <b>{{ seconds(cutPoint.offset) }}</b>
            <input
              type="range"
              aria-label="Split point"
              min=".5"
              :max="cutPoint.end - 0.5"
              :value="cutPoint.offset"
              step=".01"
              @input="seek(cutPoint.start + Number(($event.target as HTMLInputElement).value))"
            />
            <b>{{ seconds(cutPoint.end - cutPoint.offset) }}</b>
          </div>
          <div class="split-actions" v-if="cutPoint.offset >= 0.49 && cutPoint.end - cutPoint.offset >= 0.49">
            <button @click="trim('before')">Trim start</button>
            <button class="primary" :disabled="project.clips.length >= 60" @click="split">
              <Scissors />Split here
            </button>
            <button @click="trim('after')">Trim end</button>
          </div>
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
      :title="previousProject ? 'Project history' : 'My projects'"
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
          <Plus />New project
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
          List of projects not available. <button @click="refresh">Refresh</button>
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
                >{{ d.data.clips.length }} {{ d.data.clips.length === 1 ? 'shot' : 'shots' }} ·
                {{ seconds(total(d.data)) }} · {{ stamp(d.modified) }}</small
              ></span
            ><ChevronRight />
          </button>
          <button
            class="icon"
            title="Project history"
            :aria-label="'History of ' + d.name"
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
            :aria-label="'Delete ' + d.name"
            @click="removeDoc(d)"
          >
            <Trash2 />{{ removeId === d.id ? 'Confirm' : '' }}
          </button>
          <small v-if="removeId === d.id" class="remove-info"
            >Confirm also erases the versions of this project.
            <button class="plain" :disabled="removeBusy" @click="removeId = ''">Cancel</button></small
          >
        </div>
        <p v-if="!projects.length" class="note">
          Save a project to access it on your other devices. Further changes sync automatically.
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
    <Modal title="Export video" v-if="modal === 'export'" @close="close">
      <div class="stack">
        <template v-if="!outputUrl">
          <div class="tabs export-tabs" v-if="videos?.available || background">
            <button
              :disabled="rendering || submitting"
              :aria-pressed="!background"
              :class="{ active: !background }"
              @click="background = false"
            >
              <MonitorSmartphone />This device
            </button>
            <button
              :disabled="rendering || submitting"
              :aria-pressed="background"
              :class="{ active: background }"
              @click="background = true"
            >
              <CloudUpload />Background
            </button>
          </div>
          <div class="row between">
            <b class="truncate">{{ name }}</b><span class="tag"
              >{{ project.format }} · {{ seconds(length) }}</span
            >
          </div>
          <div class="fields">
            <label
              >Resolution<select v-model.number="quality" :disabled="rendering || submitting">
                <option :value="540">540p</option>
                <option :value="720">720p HD</option>
                <option :value="1080">1080p Full HD</option>
              </select></label
            >
            <label
              >Frames per second<select v-model.number="fps" :disabled="rendering || submitting">
                <option :value="24">24</option>
                <option :value="30">30</option>
                <option :value="60">60</option>
              </select></label
            >
          </div>
          <p class="muted">
            {{ size(project.format, quality).join(' × ') }} pixels ·
            {{ project.audio ? 'With audio track' : 'Without audio track' }}
          </p>
          <template v-if="background && videos">
            <p class="note">
              Once the cloud export starts, you can close this tab. The MP4 will be available in My exports
              for 24 hours.
            </p>
            <div class="stack tight">
              <div class="row between">
                <b>Cloud render time</b
                ><span class="tag">{{ videos.remaining }} / {{ videos.limit }} min</span>
              </div>
              <small
                >Each export reserves {{ videos.minutes }} min against a rolling 30-day limit. Unused full
                minutes are returned when the server confirms completion.</small
              >
            </div>
            <p v-if="cloudError" class="warn" role="alert">{{ cloudError }}</p>
            <p v-if="videos.busy" class="muted">An export is in progress. Start another when it finishes.</p>
            <p v-else-if="exportsList.length >= exportLimit" class="muted">
              Delete an export to free up space.
            </p>
            <p v-else-if="videos.remaining < videos.minutes" class="warn">
              Not enough render time. Next available slot {{ videos.next ? stamp(videos.next) : '—' }}.
            </p>
            <p v-else-if="cloudProblem" class="warn">{{ cloudProblem }}</p>
            <button
              v-else-if="!unconfirmed"
              class="primary"
              :disabled="submitting || adding"
              @click="submitVideo"
            >
              <LoaderCircle class="spin" v-if="submitting" /><CloudUpload v-else />
              {{ submitting ? 'Starting export…' : 'Start MP4 export' }}
            </button>
            <button v-if="exportsList.length || unconfirmed" @click="showVideos" :disabled="submitting">
              <CloudDownload />My exports · {{ exportsList.length }}
            </button>
            <button v-else-if="cloudError" @click="cloud.refresh"><RefreshCw />Refresh</button>
          </template>
          <template v-else>
            <p class="note">
              Keep this tab open while the video exports. The file will be MP4 or WebM depending on your
              device.
            </p>
            <template v-if="rendering"
              ><progress :value="progress" max="1" />
              <div class="row between">
                <b>{{ Math.round(progress * 100) }} %</b><button @click="controller?.abort()">Stop</button>
              </div></template
            >
            <button v-else class="primary" @click="render"><Download />Generate video</button>
            <p class="warn" v-if="exportError">{{ exportError }}</p>
            <button v-if="!videos && cloudError && !rendering" @click="cloud.refresh">
              <RefreshCw />Check remote export
            </button>
          </template>
        </template>
        <template v-else>
          <video :src="outputUrl" controls playsinline />
          <div class="row">
            <a class="btn primary grow" :href="outputUrl" :download="outputFile?.name"
              ><Download />Download {{ outputFile?.type === 'video/mp4' ? 'MP4' : 'WebM' }}</a
            >
            <button v-if="shareable" @click="share"><Share2 />Share</button>
          </div>
          <button @click="startExport">Change quality</button>
        </template>
      </div>
    </Modal>
  </div>
</template>
<style scoped>
@media (min-width: 861px) {
  .return-outfit {
    display: none;
  }
}
.originals {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.5;
}
.originals summary {
  cursor: pointer;
  color: var(--purple);
  font-weight: 650;
}
.originals p,
.originals button {
  margin-top: 8px;
}
.originals input[hidden] {
  display: none;
}
.panel-rule {
  border: 0;
  border-top: 1px solid var(--border);
  width: 100%;
  margin: 3px 0;
}
.intro-link {
  padding: 14px;
  text-align: left;
  gap: 12px;
  background: var(--raised);
}
.intro-link svg,
.card-summary svg,
.try-intro svg {
  color: var(--purple);
}
.intro-link small {
  display: block;
  margin-top: 3px;
  font-weight: 450;
}
.scene-tabs button {
  flex: 1;
}
.intro-form {
  gap: 14px;
}
.try-intro {
  padding: 8px 11px;
  font-size: 12px;
}
.logo-input,
.card-summary {
  background: #14141c;
  position: relative;
  border: 1px dashed #524a71;
  border-radius: 14px;
  min-height: 145px;
  padding: 15px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 7px;
}
.logo-input {
  cursor: pointer;
}
.logo-input:focus-within,
.logo-input:hover {
  background: var(--light);
  border-color: var(--purple);
}
.logo-input svg,
.card-summary svg {
  width: 27px;
  height: 27px;
  color: var(--purple);
}
.logo-input strong {
  color: #dfd7ff;
  font-size: 14px;
}
.logo-input input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.logo-input img {
  width: 100%;
  height: 100px;
  object-fit: contain;
}
.logo-actions {
  margin-top: -9px;
  min-height: 0;
}
.logo-actions:empty {
  display: none;
}
.logo-actions button {
  color: var(--purple);
  font-size: 12px;
  min-height: 28px;
}
.code-field {
  font-family: OutfitDisplay, sans-serif;
  font-weight: 900;
  letter-spacing: 0.02em;
}
.code-field::placeholder {
  font-family: DM, sans-serif;
  font-weight: 450;
}
.strip .intro-tile {
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
}
.inspector .toolsnav button,
.mobiletools.toolsnav button {
  padding-inline: 1px;
  min-width: 0;
}
@media (max-width: 370px) {
  .mobiletools.toolsnav button {
    font-size: 10px;
  }
}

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
  overflow: auto;
}
.library .url button {
  padding: 10px;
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
.wideTabs {
  width: 100%;
}
.wideTabs button {
  flex: 1;
}
.library {
  overflow: auto;
  scrollbar-width: thin;
}
.worn-list {
  margin-top: 6px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.wear-empty {
  padding: 30px 12px;
  display: grid;
  justify-items: center;
  gap: 9px;
  color: var(--muted);
  text-align: center;
}
.wear-empty svg {
  width: 34px;
  height: 34px;
  color: var(--purple);
  margin-bottom: 5px;
}
.wear-total {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.wear-total .plain {
  color: var(--purple);
}
.split-panel {
  padding: 10px 12px;
  background: var(--raised);
  border-radius: 11px;
}
.split-actions {
  display: grid;
  grid-template-columns: 1fr 1.25fr 1fr;
  gap: 6px;
}
.split-actions button,
.split-toggle {
  padding: 6px 9px;
  font-size: 12px;
}
.split-toggle[aria-expanded='true'] {
  background: var(--light);
  color: var(--purple);
}
.monitor {
  grid-area: monitor;
  display: grid;
  min-width: 0;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: var(--h);
  background: linear-gradient(125deg, #23232f, #16161d);
  padding: 11px 18px 15px;
}
.monitorTop {
  margin-bottom: 10px;
}
.monitorTop .row {
  gap: 1px;
}

.formats {
  background: var(--border);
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
  box-shadow: 0 6px 26px #00000033;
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
  border: 1px dashed var(--border);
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
  box-shadow: 0 1px 5px #00000033;
  border-radius: 50%;
  background: var(--surface);
}
.clothes button svg {
  width: 13px;
}
.inspector label {
  font-size: 12px;
}
.inspector select {
  font-size: 13px;
  font-weight: 530;
  max-width: 100%;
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
  border-color: #54487c;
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
  background: color-mix(in srgb, var(--tint), var(--surface) 81%);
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
  background: var(--surface);
  border: 1px dashed #54487c;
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
@media (min-width: 861px) and (max-width: 960px) {
  .monitorTop {
    gap: 4px;
  }
  .monitorTop .icon {
    width: 30px;
  }
  .formats button {
    min-width: 35px;
    padding: 6px 8px;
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
  .split-panel {
    scroll-margin-top: calc(var(--preview) + 10px);
    scroll-margin-bottom: 20px;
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

    z-index: 5;
    box-shadow: 0 4px 12px #00000033;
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
    scroll-margin-top: calc(var(--preview) + 77px);
    padding-top: 16px;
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
  .library.isMobile,
  .inspector.isMobile,
  .split-panel {
    scroll-margin-top: 68px;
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
  color: #ffffff;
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
