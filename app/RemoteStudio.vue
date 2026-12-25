<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import {
  Monitor,
  Scan,
  Power,
  ZoomIn,
  ZoomOut,
  RotateCw,
  ShieldCheck,
  Keyboard,
  CircleHelp,
  X,
  MousePointerClick,
  Crosshair,
  ArrowUp,
  ArrowDown,
  LoaderCircle,
  ArrowRight,
  LockKeyhole,
  Globe,
  Maximize,
  Minimize,
  ChevronUp,
  ChevronDown,
  Copy,
  Clock,
  Eye,
  Box,
  RefreshCw,
  Play,
} from '@lucide/vue'
import { api, auth, jobThumbnail, stamp, template, textureUrl, returnToStudio, studioVisible } from './state'
import {
  Gesture,
  limitZoom,
  remotePoint,
  imagePoint,
  localScroll,
  addressed,
  magnify,
  pointerCommand,
  PendingCommands,
  aimCommand,
  type AimTarget,
} from './studioGesture'
import StudioAim from './StudioAim.vue'
import { MAX_STUDIO_MASKS, MESH, type Job, type Profile } from '../shared/model'

import { desktop, type Status } from './studioStatus'
const props = defineProps<{
  profile: Profile
  item: string
  jobs: Job[]
  direct?: boolean
  more?: string[]
}>()
const stages = {
  files: 'Secure transfer of mask',
  waiting: 'Opening the private session',
  launch: 'Starting Roblox Studio',
}
const keyboard = ref(false)
const emit = defineEmits<{ close: []; jobs: [] }>()
const dlg = ref<HTMLDialogElement>(),
  frame = ref<HTMLImageElement>(),
  view = ref<HTMLDivElement>()
const info = ref<Status>(),
  loading = ref(true),
  launching = ref(false),
  closing = ref(false),
  trouble = ref('')
const resolving = ref<'' | 'start' | 'stop'>('')
let fallback = '',
  stopTicket = '',
  revision = 0
let clockDelta = 0
const now = ref(Date.now()),
  help = ref(false),
  link = ref(''),
  connection = ref(''),
  state = ref('starting')
const zoom = ref(1),
  fit = ref(0),
  menu = ref(false),
  expanded = ref(false)
const choice = ref(props.item)
const item = computed(() => info.value?.item || choice.value)
const job = computed(() => props.jobs.find((j) => j.id === item.value))
const additional = ref<string[]>(props.direct ? [...(props.more || [])] : [])
const number = ref(0)
const detected = ref(0)
const batch = computed(() => info.value?.items || [item.value, ...additional.value])
const isSeries = computed(() => batch.value.length > 1)
const selectedJob = computed(() =>
  props.jobs.find((j) => j.id === batch.value[isSeries.value ? number.value - 1 : 0]),
)
const eligible = computed(() =>
  props.jobs.filter(
    (j) =>
      j.profile === props.profile.id &&
      j.group === props.profile.group &&
      j.place === props.profile.place &&
      j.universe === props.profile.universe &&
      j.step === 'ready' &&
      !j.awaitingReview &&
      !j.marketId &&
      j.verifiedVersion &&
      j.inspection?.bytes &&
      j.image,
  ),
)
const otherMasks = computed(() => eligible.value.filter((j) => j.id !== item.value))
if (props.item === 'template' && eligible.value.length) choice.value = eligible.value[0].id
watch(choice, () => {
  additional.value = []
  number.value = 0
  detected.value = 0
})
function duplicate(j: Job) {
  return props.jobs.some(
    (x) =>
      x.id !== j.id &&
      batch.value.includes(x.id) &&
      (x.mesh || MESH) === (j.mesh || MESH) &&
      x.image === j.image,
  )
}
watch(otherMasks, (eligible) => {
  if (info.value?.phase === 'off')
    additional.value = additional.value.filter((id) => eligible.some((j) => j.id === id))
})
function paste(field: 'name' | 'description') {
  if (
    !connected.value ||
    state.value !== 'ready' ||
    !selectedJob.value ||
    (isSeries.value && detected.value && detected.value !== number.value)
  )
    return
  send(field + (isSeries.value ? ' ' + number.value : ''))
}
const label = computed(() => (item.value === 'template' ? 'UGC template' : job.value?.name || 'Mask ready'))
const thumb = computed(
  () =>
    jobThumbnail(job.value) ||
    (item.value === 'template' && template.value ? textureUrl(template.value) : ''),
)
const active = computed(() => info.value?.phase === 'open' && !!info.value.ticket)
const canStart = computed(
  () =>
    !resolving.value &&
    !closing.value &&
    info.value?.phase === 'off' &&
    info.value.supported &&
    info.value.remaining > 0 &&
    !info.value.updating &&
    (item.value === 'template' ? info.value.template : eligible.value.some((j) => j.id === item.value)),
)
const left = computed(() => Math.max(0, Math.ceil(((info.value?.until || 0) - now.value) / 1000)))
const clockText = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
const countdown = computed(() => clockText(left.value))
const browser = computed(() => state.value === 'browser' || state.value === 'signin')
const connected = computed(() => active.value && !!link.value && !connection.value)
const generation = ref<number>()
const precision = ref(false)
const aim = ref<AimTarget>()
const canAim = computed(() => connected.value && !browser.value && !!generation.value && !help.value)
watch(canAim, (allowed) => {
  if (!allowed) precision.value = false
})
const progress = computed(() => launching.value || info.value?.phase === 'preparing')
let socket: WebSocket | undefined, observer: ResizeObserver | undefined
let alive = true,
  heartbeat = 0,
  later = 0,
  timer = 0,
  progressTimer = 0,
  timeout = 0,
  failures = 0
const touches = new Gesture()
const panel = ref<number[]>()
const staleUntil = ref(0)
const painted = ref<number>()
let imageGeneration: number | undefined
let autoFramed = false
const framing = ref<ReturnType<typeof magnify>>()
let scrolling = 0
let busy = false,
  lastWheel = 0
const pending = new PendingCommands()
let keypad: unknown
const overflowUntil = ref(0)
function clearFrame() {
  precision.value = false
  aim.value = undefined
  if (link.value) URL.revokeObjectURL(link.value)
  link.value = ''
  imageGeneration = undefined
  painted.value = undefined
  panel.value = undefined
  framing.value = undefined
  autoFramed = false
  zoom.value = 1
  fit.value = 0
  cancelAnimationFrame(scrolling)
  touches.clear()
  pending.clear()
  menu.value = false
}
function disconnect() {
  const old = socket
  socket = undefined
  old?.close()
  clearTimeout(later)
  clearTimeout(timeout)
  clearTimeout(heartbeat)
  clearFrame()
  generation.value = undefined
  staleUntil.value = 0
  number.value = 0
  detected.value = 0
  touches.clear()
  cancelAnimationFrame(scrolling)
  keypad = undefined
  overflowUntil.value = 0
  menu.value = false
  busy = false
  pending.clear()
}
function close() {
  ++revision
  disconnect()
  emit('close')
}
function measure() {
  const v = view.value,
    img = frame.value
  if (v && img?.naturalWidth && img.naturalHeight) {
    fit.value = Math.floor(Math.min(v.clientWidth, (img.naturalWidth * v.clientHeight) / img.naturalHeight))
    framing.value = magnify(
      panel.value,
      img.naturalWidth,
      img.naturalHeight,
      fit.value,
      v.clientWidth,
      v.clientHeight,
    )
  }
}
function displayed() {
  const image = frame.value
  // A new header can arrive while WebKit is decoding the preceding image.
  if (
    !image?.complete ||
    !image.naturalWidth ||
    (image.currentSrc || image.src) !== link.value ||
    imageGeneration !== generation.value
  )
    return
  measure()
  painted.value = imageGeneration
}
function centerPanel() {
  const target = framing.value
  if (!target || generation.value !== painted.value) return
  touches.clear()
  autoFramed = true
  zoom.value = target.zoom
  scrollFrame(target.x, target.y)
}
function frameContext() {
  return [
    state.value,
    generation.value,
    painted.value,
    frame.value?.naturalWidth,
    frame.value?.naturalHeight,
    info.value?.ticket,
  ].join('/')
}
function scrollFrame(x: number, y: number) {
  cancelAnimationFrame(scrolling)
  scrolling = requestAnimationFrame(() => view.value?.scrollTo(x, y))
}
function resize(scale: number) {
  const img = frame.value,
    scene = view.value
  const factor = limitZoom(scale)
  if (!img || !scene || zoom.value === factor) return
  touches.clear()
  autoFramed = false
  if (!fit.value) measure()
  if (!img.naturalWidth || !fit.value || !img.clientWidth || !img.clientHeight) {
    // Keep an explicit zoom even during first paint or a refresh of the same view.
    zoom.value = factor
    return
  }
  const rect = scene.getBoundingClientRect()
  const origin = imagePoint(rect, img.getBoundingClientRect(), {
    x: rect.x + scene.clientWidth / 2,
    y: rect.y + scene.clientHeight / 2,
  })
  zoom.value = factor
  const width = fit.value * factor
  const { x, y } = localScroll(origin, width, (width * img.naturalHeight) / img.naturalWidth)
  scrollFrame(x, y)
}
function send(cmd = 'view') {
  if (!socket || socket.readyState !== WebSocket.OPEN || document.hidden || closing.value) return
  const wire = addressed(cmd, generation.value, painted.value)
  if (!wire) {
    staleUntil.value = now.value + 3200
    return
  }
  if (busy) {
    if (cmd !== 'view' && !pending.offer(cmd, frameContext(), performance.now()) && keyboard.value)
      overflowUntil.value = now.value + 3500
    return
  }
  clearTimeout(heartbeat)
  busy = true
  const ws = socket
  ws.send(wire)
  timeout = window.setTimeout(() => lost(ws), 11000)
}
function lost(ws: WebSocket) {
  if (socket !== ws) return
  disconnect()
  if (!alive || document.hidden || closing.value || !active.value) return
  failures++
  connection.value = 'Reconnection to Studio…'
  later = window.setTimeout(() => refresh(), Math.min(6000, 1000 * failures))
}
function next(changed = false) {
  clearTimeout(timeout)
  busy = false
  const next = pending.take(frameContext(), performance.now())
  if (next === null) staleUntil.value = now.value + 3200
  if (next) send(next)
  else heartbeat = window.setTimeout(() => send(), changed ? 190 : 540)
}
function connect() {
  disconnect()
  if (!active.value || !alive || document.hidden || closing.value || !left.value) return
  connection.value = failures ? 'Reconnection to Studio…' : 'Opening the window…'
  const url = new URL('/api/desktop/socket', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('p', props.profile.id)
  const ws = (socket = new WebSocket(url))
  ws.binaryType = 'blob'
  timeout = window.setTimeout(() => lost(ws), 12000)
  ws.onopen = () => {
    if (ws !== socket) return
    clearTimeout(timeout)
    send()
  }
  ws.onmessage = (e) => {
    if (ws !== socket) return
    failures = 0
    connection.value = ''
    if (typeof e.data === 'string') {
      const status = JSON.parse(e.data)
      if (status.stale) {
        aim.value = undefined
        pending.clear()
        staleUntil.value = now.value + 3200
      }
      const observed =
        isSeries.value &&
        status.state === 'ready' &&
        Number.isSafeInteger(status.mask) &&
        status.mask > 0 &&
        status.mask <= batch.value.length
          ? status.mask
          : 0
      if (observed !== detected.value) {
        detected.value = observed
        number.value = observed
        pending.clear()
      }
      if (status.context !== generation.value) {
        aim.value = undefined
        touches.clear()
        menu.value = false
        if (pending.count) staleUntil.value = now.value + 3200
        pending.clear()
        framing.value = undefined
        generation.value = status.context
        if (autoFramed || status.state !== state.value) {
          autoFramed = false
          zoom.value = 1
          scrollFrame(0, 0)
        }
      }
      panel.value = status.panel
      state.value = status.state
      keyboard.value = status.state === 'browser' && Boolean(status.keyboard)
      keypad = keyboard.value ? status.keypad : undefined
      if (status.context === 0 || ['signin', 'starting', 'waiting'].includes(status.state)) clearFrame()
      if (!status.image) next()
      return
    }
    const last = link.value
    imageGeneration = generation.value
    link.value = URL.createObjectURL(e.data)
    if (last) URL.revokeObjectURL(last)
    next(true)
  }
  ws.onerror = () => lost(ws)
  ws.onclose = () => lost(ws)
}
function visibility() {
  if (document.hidden || !navigator.onLine) {
    disconnect()
    if (active.value) connection.value = 'Network interrupted. Reconnection to Studio…'
    return
  }
  if (
    !launching.value &&
    !closing.value &&
    (active.value || resolving.value || trouble.value || info.value?.phase === 'preparing')
  )
    void refresh()
}
const coords = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY })
function switchAim() {
  touches.clear()
  pending.clear()
  menu.value = false
  aim.value = undefined
  precision.value = canAim.value && !precision.value
}
function confirmAim(right = false) {
  const current = aim.value
  aim.value = undefined
  if (!current || !canAim.value || !precision.value || painted.value !== generation.value) return
  const cmd = aimCommand(current, frameContext(), right)
  if (cmd) send(cmd)
  else staleUntil.value = now.value + 3200
}
function gesture(e: PointerEvent) {
  const scene = view.value,
    img = frame.value
  if (
    e.button !== 0 ||
    !scene ||
    !img?.naturalWidth ||
    !connected.value ||
    painted.value !== generation.value
  )
    return
  if (img.hasPointerCapture(e.pointerId) === false) {
    try {
      img.setPointerCapture(e.pointerId)
    } catch {
      /* The pointer has already ended. */
    }
  }
  touches.begin(
    e.pointerId,
    coords(e),
    frameContext(),
    Date.now(),
    { x: scene.scrollLeft, y: scene.scrollTop },
    scene.getBoundingClientRect(),
    img.getBoundingClientRect(),
    zoom.value,
  )
}
function drag(e: PointerEvent) {
  const scene = view.value,
    img = frame.value
  if (!scene || !img?.naturalHeight || !connected.value) return
  const delta = touches.move(
    e.pointerId,
    coords(e),
    scene.getBoundingClientRect(),
    fit.value,
    img.naturalWidth / img.naturalHeight,
  )
  if (!delta) return
  if ('zoom' in delta && delta.zoom) {
    autoFramed = false
    zoom.value = delta.zoom
  }
  menu.value = false
  scrollFrame(delta.x, delta.y)
}
function pointer(e: PointerEvent) {
  const cmd = touches.end(e.pointerId, coords(e), frameContext(), Date.now())
  if (!cmd || e.button !== 0) return
  commandAt(menu.value ? 'menu' : cmd, e)
  menu.value = false
}
function commandAt(cmd: string, e: MouseEvent) {
  const img = frame.value
  if (!img || !connected.value) return
  const point = remotePoint(img.getBoundingClientRect(), img.naturalWidth, img.naturalHeight, coords(e))
  if (point) {
    const command = pointerCommand(cmd, point, keypad)
    if (command) send(command)
  }
}
function wheel(e: WheelEvent) {
  if (!e.deltaY || zoom.value > 1 || Date.now() - lastWheel < 130) return
  lastWheel = Date.now()
  commandAt(e.deltaY < 0 ? 'wheelUp' : 'wheelDown', e)
}
function wheelAtCenter(cmd: string) {
  const img = frame.value,
    scene = view.value
  if (!img || !scene || !connected.value) return
  const r = scene.getBoundingClientRect()
  const point = remotePoint(img.getBoundingClientRect(), img.naturalWidth, img.naturalHeight, {
    x: r.x + scene.clientWidth / 2,
    y: r.y + scene.clientHeight / 2,
  })
  if (point) {
    const command = pointerCommand(cmd, point, keypad)
    if (command) send(command)
  }
}
function accept(status: Status) {
  if (!alive) return
  if (status.serverTime && Number.isSafeInteger(status.serverTime)) {
    clockDelta = status.serverTime - Date.now()
    now.value = status.serverTime
  }
  info.value = status
  if (status.ticket && status.phase !== 'off' && status.phase !== 'occupied')
    returnToStudio.value = props.profile.id
  else if (returnToStudio.value === props.profile.id) returnToStudio.value = ''
  if (status.failed) trouble.value = 'Studio could not open. The mask remains available in the queue.'
  clearTimeout(progressTimer)
  if (status.phase === 'open') {
    if (!socket) connect()
  } else {
    disconnect()
    if (status.phase !== 'off')
      progressTimer = window.setTimeout(() => refresh(), status.phase === 'preparing' ? 830 : 1750)
    else if (status.updating) progressTimer = window.setTimeout(() => void checkStudio(), 19000)
  }
}
async function checkStudio() {
  if (!alive || launching.value || closing.value) return
  try {
    await api('desktop/check', undefined, props.profile.id)
  } catch {
    /* The next explicit launch will verify the release again. */
  }
  if (alive && info.value?.phase === 'off') await refresh()
}
async function refresh() {
  if (!alive || launching.value || closing.value) return
  const seq = ++revision
  clearTimeout(progressTimer)
  try {
    const status = await desktop(props.profile.id)
    if (seq !== revision || !alive || launching.value || closing.value) return
    const expired = active.value && status.phase === 'off'
    const ended = resolving.value === 'stop' && status.phase === 'off'
    trouble.value = expired
      ? 'The private session is closed and your mask is still available in the queue.'
      : ''
    if (resolving.value === 'start' && status.phase === 'off' && !status.updating) trouble.value = fallback
    if (
      resolving.value === 'stop' &&
      status.ticket === stopTicket &&
      (status.phase === 'open' || status.phase === 'preparing')
    )
      trouble.value = 'The session is still open. Try ending it again.'
    resolving.value = ''
    accept(status)
    if (ended) close()
  } catch (e) {
    if (seq !== revision || !alive) return
    trouble.value = resolving.value
      ? 'Connection interrupted. Checking the session on the server…'
      : (e as Error).message
    clearTimeout(progressTimer)
    if (resolving.value || (info.value && info.value.phase !== 'off'))
      progressTimer = window.setTimeout(() => refresh(), 5500)
  } finally {
    loading.value = false
  }
}
async function start() {
  if (launching.value || !canStart.value) return
  ++revision
  clearTimeout(progressTimer)
  trouble.value = ''
  launching.value = true
  try {
    const status = await desktop(props.profile.id, {
      action: 'start',
      item: item.value,
      additional: additional.value,
      confirm: true,
    })
    launching.value = false
    if (!alive) {
      if (auth.value && status.ticket) returnToStudio.value = props.profile.id
      return
    }
    accept(status)
  } catch (e) {
    launching.value = false
    if (!alive) {
      if (auth.value) returnToStudio.value = props.profile.id
      return
    }
    resolving.value = 'start'
    fallback = (e as { status?: number }).status
      ? (e as Error).message
      : 'No confirmed startup on the server. The mask remains available.'
    await refresh()
  }
}
async function stop() {
  if (!info.value?.ticket || closing.value || resolving.value) return
  ++revision
  clearTimeout(progressTimer)
  closing.value = true
  stopTicket = info.value.ticket
  disconnect()
  connection.value = 'Closing Studio…'
  try {
    const status = await desktop(props.profile.id, { action: 'stop', ticket: stopTicket })
    if (!alive) return
    accept(status)
    if (status.phase === 'off') close()
  } catch (e) {
    if (!alive) return
    closing.value = false
    resolving.value = 'stop'
    connection.value = 'Checking the closure…'
    await refresh()
  } finally {
    closing.value = false
  }
}
onMounted(() => {
  studioVisible.value = true
  dlg.value?.showModal()
  observer = new ResizeObserver(measure)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('online', visibility)
  window.addEventListener('offline', visibility)
  // Only an explicit manual launch can start a guest here. Preparations,
  // notifications and restores always attach to the server's own session.
  const requested = props.direct && props.item !== 'template' ? props.item : ''
  void refresh().then(() => {
    if (
      alive &&
      requested &&
      !document.hidden &&
      dlg.value?.open &&
      !trouble.value &&
      requested === item.value &&
      additional.value.length === (props.more?.length || 0) &&
      additional.value.every((id, i) => id === props.more?.[i] && eligible.value.some((j) => j.id === id)) &&
      canStart.value
    )
      void start()
  })
  timer = window.setInterval(() => {
    now.value = Date.now() + clockDelta
    if (active.value && !left.value && !closing.value && !resolving.value) {
      disconnect()
      info.value = undefined
      void refresh().then(() => {
        if (alive && info.value?.phase === 'off')
          trouble.value = 'Session completed. The copy of the UGC place remains available.'
      })
    }
  }, 1000)
})
watch(view, (node, old) => {
  touches.clear()
  if (old) observer?.unobserve(old)
  if (node) observer?.observe(node)
})
onDeactivated(close)
onBeforeUnmount(() => {
  alive = false
  if (auth.value && (launching.value || resolving.value)) returnToStudio.value = props.profile.id
  studioVisible.value = false
  disconnect()
  clearTimeout(timeout)
  clearTimeout(progressTimer)
  clearInterval(timer)
  observer?.disconnect()
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('online', visibility)
  window.removeEventListener('offline', visibility)
  dlg.value?.close()
})
</script>
<template>
  <dialog
    ref="dlg"
    class="remote"
    :class="{ active, expanded }"
    aria-label="Remote Studio"
    @cancel.prevent="close"
  >
    <article v-if="!active" class="stack">
      <header class="row between">
        <h2>Remote Studio</h2>
        <button class="icon" title="Close" @click="close"><X /></button>
      </header>
      <div v-if="trouble" class="warn" role="alert">{{ trouble }}</div>
      <div v-if="loading || resolving || closing || info?.phase === 'closing'" class="row">
        <LoaderCircle class="spin" />{{ loading || resolving ? 'Checking session…' : 'Closing Studio…' }}
        <button v-if="resolving && trouble" @click="refresh">Refresh</button>
      </div>
      <div v-else-if="progress" class="stack start">
        <span class="deskbadge"><LoaderCircle class="spin" /></span>
        <h3 aria-live="polite">{{ stages[info?.stage || 'files'] }}</h3>
        <div class="steps" aria-hidden="true">
          <span
            v-for="(label, index) in Object.values(stages)"
            :key="label"
            :class="{ reached: index <= Object.keys(stages).indexOf(info?.stage || 'files') }"
          ></span>
        </div>
        <p v-if="info?.started && now - info.started > 15000">
          The loading takes longer than expected. The demand will stop in {{ countdown }} If Studio doesn't
          answer.
        </p>
        <p v-else>Studio is already installed. You can resume this session on the same device.</p>
        <button v-if="info?.ticket" @click="stop">Stop session</button>
      </div>
      <div v-else-if="info?.phase === 'occupied'" class="note">
        Studio is already running. Resume the session on the device that started it.
      </div>
      <template v-else-if="info">
        <div class="row hero">
          <img v-if="thumb" :src="thumb" alt="" />
          <span v-else class="deskbadge"><Box /></span>
          <div class="grow picker">
            <label v-if="eligible.length" for="first-mask">First mask · {{ profile.groupName }}</label>
            <select id="first-mask" v-if="eligible.length" class="model-choice" v-model="choice">
              <option v-for="candidate in eligible" :key="candidate.id" :value="candidate.id">
                {{ candidate.name }} · {{ candidate.image }}
              </option>
              <option value="template">Try the original model</option>
            </select>
            <template v-else>
              <h3>{{ label }}</h3>
              <small>{{ profile.groupName }} · Face Accessory</small>
            </template>
          </div>
        </div>
        <div v-if="!info.supported" class="note">
          The private session is available for the UGC place of the japannn profile.
        </div>
        <div v-else-if="info.remaining <= 0" class="note">
          Studio credit is exhausted. Scheduled preparations remain active.
          <span v-if="info.next">New availability on {{ stamp(info.next) }}.</span>
        </div>
        <div v-else-if="info.updating" class="note">
          <LoaderCircle class="spin" /> Roblox has changed version. Rayro checks the background update. No
          minute of session will be counted. You can close this window.
          <button @click="checkStudio">Check Now</button>
        </div>
        <div v-else-if="!canStart" class="note">
          The mask file is not yet checked. Re-launchs the diagnosis of the place in Profiles or opens a
          finished preparation.
        </div>
        <template v-else>
          <div v-if="item === 'template'" class="note">
            This mode opens the original model. To send a new texture, open the mask prepared in the queue.
            <button class="plain" @click="emit('jobs')">See preparations <ArrowRight /></button>
          </div>
          <div class="more" v-else-if="otherMasks.length">
            <div class="row between">
              <b>Other masks to be opened</b>
              <span class="tag">{{ batch.length }} / {{ MAX_STUDIO_MASKS }}</span>
            </div>
            <small>One session at a time. Confirm each upload in Studio.</small>
            <div class="choose">
              <label v-for="other in otherMasks" :key="other.id" class="row">
                <input
                  type="checkbox"
                  v-model="additional"
                  :value="other.id"
                  :disabled="
                    duplicate(other) || (!additional.includes(other.id) && batch.length >= MAX_STUDIO_MASKS)
                  "
                />
                <img
                  v-if="jobThumbnail(other)"
                  :src="jobThumbnail(other)"
                  class="thumb"
                  alt=""
                  loading="lazy"
                />
                <span class="grow truncate"
                  >{{ other.name
                  }}<small>{{
                    duplicate(other) ? 'Same model and same texture' : 'Image ' + other.image
                  }}</small></span
                >
                <span v-if="additional.includes(other.id)" class="tag">{{
                  additional.indexOf(other.id) + 2
                }}</span>
              </label>
            </div>
          </div>
          <div v-if="item === 'template'" class="features">
            <Monitor />
            <div>
              <b>Studio is ready · up to {{ info.minutes }} min</b>
              <p>
                The session opens here on a private Linux server. It will disappear if the view remains closed
                for three minutes.
              </p>
            </div>
            <LockKeyhole />
            <div>
              <b>Sign in to Roblox</b>
              <p>Use Quick Login or an email code on roblox.com.</p>
            </div>
            <ShieldCheck />
            <div>
              <b>Confirm each submission in Studio</b>
              <p>Check the group, category, thumbnail and fees. Opening Studio costs no Robux.</p>
            </div>
          </div>
          <div v-else class="features">
            <ShieldCheck />
            <div>
              <b>Private session · up to {{ info.minutes }} min</b>
              <p>
                Check {{ profile.groupName }}, Face Accessory and fees before validating. The session closes
                after 3 min without connection.
              </p>
            </div>
          </div>
          <div class="bar">
            <button class="primary launch" @click="start">
              <Play /> Start Studio{{ isSeries ? ' · ' + batch.length + ' masks' : '' }}
            </button>
          </div>
          <small class="muted"
            >{{ info.remaining }} of {{ info.limit }} min left for the last 30 days, subject to your Modal
            credit. Ending a session returns unused full minutes.</small
          >
        </template>
      </template>
      <button v-else-if="trouble" @click="refresh"><RefreshCw /> Retry</button>
    </article>
    <div v-else class="desk">
      <header class="row between">
        <div class="row desk-title">
          <Monitor /><b>{{ isSeries ? batch.length + ' masks' : label }}</b>
        </div>
        <div class="row">
          <span class="time" :class="{ urgent: left <= 100 }"><Clock />{{ countdown }}</span>
          <button class="icon" title="Guide" @click="help = !help"><CircleHelp /></button>
          <button class="stop" :disabled="closing || !!resolving" @click="stop"><Power /> End session</button>
          <button class="icon" title="Minimize session" @click="close"><X /></button>
        </div>
      </header>
      <div v-if="help" class="tips">
        <h3>Submit a face accessory</h3>
        <p>
          Pinch to zoom and drag to pan. Tap the percentage to reset the view. Long press to right-click. Use
          <b>Frame</b> to zoom in on the current dialog.
        </p>
        <p>
          For a small button, select <b>Aim</b> and position the target. Fine-tune the point in the magnifier,
          then tap <b>Click</b> or <b>Right click</b>.
        </p>
        <ol>
          <li>
            On your signed-in phone, open Roblox and choose <b>More → Quick Login</b>. Enter the code shown in
            Studio and verify the request in your Roblox app.
          </li>
          <li>
            For browser sign-in, choose <b>Login via Browser</b> in Studio. Check that the page is on
            <b>roblox.com</b>. Keep login codes private. Only tap <b>Open Link</b> if Firefox is opening
            Roblox Studio.
          </li>
          <li>
            In the Rayro panel, check the selected mask and preview. Tap <b>Open upload</b> or use
            <b>Plugins → Upload</b>. You can also right-click the accessory and choose <b>Save to Roblox</b>.
          </li>
          <li v-if="isSeries">
            For scheduled batches with Marketplace access, Rayro can advance once a matching listing appears.
            If Studio asks for network access, the Rayro plugin only reads batch progress. You can also tap
            the next number yourself. Check the name and thumbnail each time.
          </li>
          <li>
            Choose <b>Avatar Asset → Face Accessory</b> and <b>{{ profile.groupName }}</b>. Check the name,
            description and fees before confirming.
          </li>
          <li>
            Keep the listing ID. Rayro checks the mesh and texture before moving a verified copy to
            <b>old</b> when automatic matching is enabled.
          </li>
        </ol>
        <p>
          The × button reduces the window. Come back within three minutes to continue. ”Finish” erases the
          session and its local changes.
        </p>
        <button @click="help = false">Back to Studio</button>
      </div>
      <template v-else>
        <div class="strip" role="status">
          <span v-if="trouble">{{ trouble }}</span>
          <span v-else-if="keyboard && overflowUntil > now"
            >The connection is slow. Check what you typed before continuing.</span
          >
          <span v-else-if="staleUntil > now"
            >The window has changed. The gesture has been ignored. Check the new window before trying
            again.</span
          >
          <span v-else-if="precision"
            >Place the target and adjust it in the magnifying glass. Click to send the click.</span
          >
          <span v-else-if="state === 'browser'"
            >Verify roblox.com. After sign-in, choose Open Link if Firefox offers to launch Roblox
            Studio.</span
          >
          <span v-else-if="state === 'visible' && panel?.[2] === 480 && panel?.[3] === 198"
            >Tap Login via Browser, then View Firefox to continue on roblox.com.</span
          >
          <span v-else-if="item === 'template'"
            >Test the original model · Do not submit it. Use Quick Login in the Roblox app.</span
          >
          <span v-else-if="state === 'ready' && isSeries"
            >Check each mask · Avatar Asset → Face Accessory · {{ profile.groupName }}. Tap a number to open
            its upload.</span
          >
          <span v-else-if="state === 'ready'"
            >If the dialog stays closed, tap Open upload · Avatar Asset → Face Accessory ·
            {{ profile.groupName }}</span
          >
          <span v-else>In Roblox, choose More → Quick Login. For an email code, tap Sign in.</span>
        </div>
        <div v-if="state === 'ready' && isSeries" class="paste row">
          <img v-if="jobThumbnail(selectedJob)" :src="jobThumbnail(selectedJob)" class="choice" alt="" />
          <span v-if="detected" class="row grow" role="status"
            ><b>No. {{ detected }}</b>
            <span class="grow truncate">{{ selectedJob?.name || 'Selected mask' }}</span>
          </span>
          <label v-else class="grow row"
            >Text to paste
            <select v-model.number="number" class="grow">
              <option :value="0" disabled>Mask # in Studio</option>
              <option v-for="(id, i) in batch" :key="id" :value="i + 1">
                {{ i + 1 }} · {{ jobs.find((j) => j.id === id)?.name || 'Mask' }}
              </option>
            </select>
          </label>
        </div>
        <div class="frame-space">
          <div ref="view" class="screen" @contextmenu.prevent>
            <div v-if="link" class="align">
              <img
                ref="frame"
                :src="link"
                alt="Roblox Studio Private Window"
                draggable="false"
                :style="{ width: fit ? fit * zoom + 'px' : '100%' }"
                @load="displayed"
                @pointerdown="gesture"
                @pointermove="drag"
                @pointerup="pointer"
                @pointercancel="touches.clear()"
                @contextmenu.prevent="
                  (e) => {
                    if (e.button === 2 && !('pointerType' in e && e.pointerType === 'touch'))
                      commandAt('menu', e)
                  }
                "
                @wheel.passive="wheel"
              />
            </div>
            <div v-else class="centered stack">
              <template v-if="closing"><LoaderCircle class="spin" />Closing…</template>
              <template v-else-if="connection"
                ><LoaderCircle class="spin" />{{ connection
                }}<button v-if="failures > 1" @click="connect">Retry</button></template
              >
              <template v-else-if="state === 'signin'">
                <Globe />
                <b>Roblox opened the connection in Firefox.</b>
                <p>The private window remains hidden until you display it.</p>
                <button @click="send('browser')"><Eye /> Show Firefox for 4 min</button>
              </template>
              <template v-else-if="state === 'waiting'"
                ><button @click="send('focus')"><Monitor /> View Studio</button></template
              >
              <template v-else><LoaderCircle class="spin" />Starting Studio…</template>
            </div>
          </div>
          <StudioAim
            v-if="precision && canAim && frame && view"
            v-model="aim"
            :image="frame"
            :screen="view"
            :source="link"
            :context="frameContext()"
          />
        </div>
        <footer v-if="precision && canAim" class="toolbar precise-tools">
          <button title="Leave the magnifying glass" @click="switchAim"><X />Back</button>
          <button :disabled="!aim" @click="confirmAim(true)">Right click</button>
          <button class="armed" :disabled="!aim" @click="confirmAim()"><MousePointerClick />Click</button>
        </footer>
        <footer v-else class="toolbar">
          <button class="icon" title="Zoom out" :disabled="zoom <= 1" @click="resize(zoom - 0.5)">
            <ZoomOut />
          </button>
          <button
            class="icon"
            title="Enlarge"
            :disabled="!connected || zoom >= 5"
            @click="resize(zoom + 0.5)"
          >
            <ZoomIn />
          </button>
          <button class="center" title="Refocus window" @click="resize(1)">
            {{ Math.round(100 * zoom) }} %
          </button>
          <button v-if="canAim" @click="switchAim"><Crosshair /> Aim</button>
          <button v-if="framing" title="Frame dialog" @click="centerPanel"><Scan />Frame</button>
          <button class="icon" title="Fullscreen" @click="expanded = !expanded">
            <Minimize v-if="expanded" /><Maximize v-else />
          </button>
          <button
            v-if="state === 'browser'"
            :class="{ armed: keyboard }"
            :aria-pressed="keyboard"
            @click="send('keyboard')"
          >
            <Keyboard />{{ keyboard ? 'Hide Keyboard' : 'Keyboard' }}
          </button>
          <button v-if="browser" @click="send('focus')"><Monitor /> Studio</button>
          <button v-if="!browser" :class="{ armed: menu }" @click="menu = !menu">
            <MousePointerClick />Right click
          </button>
          <button v-if="state === 'ready' && selectedJob" @click="paste('name')"><Copy />Name</button>
          <button v-if="state === 'ready' && selectedJob?.description" @click="paste('description')">
            <Copy />Description
          </button>
          <button v-if="!browser" @click="send('back')">Previous field</button>
          <button @click="send('next')">Tab</button>
          <button v-if="!browser" @click="send('up')"><ArrowUp />Top</button>
          <button v-if="!browser" @click="send('down')"><ArrowDown />Bottom</button>
          <button @click="send('enter')">Enter</button><button @click="send('escape')">Escape</button>
          <button class="icon" title="Scroll Up" @click="wheelAtCenter('wheelUp')">
            <ChevronUp />
          </button>
          <button class="icon" title="Scroll Down" @click="wheelAtCenter('wheelDown')">
            <ChevronDown />
          </button>
          <button v-if="!browser" @click="send('open')"><RotateCw />Reopen the mask</button>
          <button @click="connect"><RefreshCw /> Reconnect</button>
        </footer>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
.steps {
  display: flex;
  width: min(100%, 280px);
  gap: 5px;
}
.steps span {
  flex: 1;
  background: var(--border);
  height: 5px;
  border-radius: 4px;
}
.steps .reached {
  background: var(--accent);
}
.remote article {
  gap: 17px;
}
.remote article > header {
  padding-bottom: 0;
}
.start,
.centered {
  padding: 26px 15px;
  align-items: center;
  text-align: center;
}
.start p,
.features p {
  font-size: 13px;
  color: var(--muted);
  margin: 3px 0;
}
.hero {
  background: var(--raised);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px;
}
.hero h3 {
  overflow-wrap: anywhere;
}
.more small {
  overflow-wrap: anywhere;
  margin: 4px 0;
}
.picker {
  display: grid;
  min-width: 0;
  gap: 5px;
  font-size: 13px;
}
.model-choice {
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 6px 9px;
  text-overflow: ellipsis;
}
.picker label {
  color: var(--muted);
  font-size: 12px;
}
.bar {
  position: sticky;
  bottom: -1px;
  padding-block: 7px;
  margin-block: -7px;
  background: var(--surface);
  z-index: 1;
}
.choose {
  max-height: clamp(150px, 28dvh, 240px);
  overflow: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}
.choose label {
  padding: 7px 0;
  cursor: pointer;
  border-bottom: 1px solid var(--border);
}
.choose small {
  margin: 0;
}
.choose label:has(input:checked) {
  color: var(--purple);
}
.choose label:has(input:disabled) {
  opacity: 0.6;
}
.choose img {
  object-fit: contain;
}
.paste {
  padding: 5px 9px;
  background: #282938;
}
.paste select {
  background: #363842;
  border: 1px solid #515368;
  color: #ffffff;
  min-height: 34px;
  padding: 5px 9px;
}
.paste label {
  font-size: 12px;
}
.paste .choice {
  width: 32px;
  height: 32px;
  background: var(--surface);
  border-radius: 7px;
  object-fit: contain;
}
.paste b {
  white-space: nowrap;
  padding: 4px 8px;
  background: #423767;
  border-radius: 6px;
  color: var(--purple);
}
.hero img,
.deskbadge {
  width: 54px;
  height: 54px;
  background: var(--surface);
  border-radius: 12px;
  object-fit: contain;
  display: grid;
  place-items: center;
  flex: none;
}
.deskbadge svg,
.features svg {
  color: var(--purple);
}
.features {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr);
  gap: 14px 12px;
}
.features svg {
  margin-top: 2px;
  width: 19px;
  height: 19px;
}
.launch {
  width: 100%;
  padding-block: 13px;
}
.muted {
  color: var(--muted);
  text-align: center;
}
.remote.active {
  width: min(96vw, 1200px);
  max-width: 100vw;
  max-height: 100dvh;
  height: min(94dvh, 1000px);
  background: #15161d;
  color: #ffffff;
  overflow: hidden;
}
.remote.active.expanded {
  width: 100vw;
  height: 100dvh;
  border-radius: 0;
}
.desk {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 0;
  overflow: hidden;
}
.desk > header {
  padding: 10px 14px;
  min-width: 0;
  flex: none;
  background: #1f202a;
}
.desk-title {
  min-width: 0;
}
.desk-title b {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.desk-title svg {
  flex-shrink: 0;
}
.desk button {
  background: #30323e;
  border: 1px solid #515368;
  color: #ffffff;
  min-height: 34px;
  padding: 7px 10px;
  font-size: 12px;
  gap: 6px;
  border-radius: 8px;
}
.desk button:hover,
.desk button.armed {
  background: var(--accent);
  border-color: #54487c;
}
.desk .icon {
  min-width: 34px;
  padding: 7px;
}
.desk .stop {
  color: var(--danger);
  border-color: #814a59;
  background: #512f3b;
}
.desk .stop:hover {
  background: #88344b;
}
.time {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--green);
  font-variant-numeric: tabular-nums;
}
.urgent {
  color: var(--gold);
}
.tips {
  overflow-y: auto;
  padding: 18px 26px;
  color: var(--muted);
  line-height: 1.55;
}
.tips ol {
  padding-left: 22px;
}
.tips li,
.tips p,
.tips button {
  margin: 12px 0;
}
.strip {
  font-size: 12px;
  color: var(--muted);
  padding: 8px 14px;
  background: #282938;
  flex: none;
}
.frame-space {
  flex: 1;
  min-height: 0;
  position: relative;
}
.screen {
  overflow: auto;
  position: absolute;
  inset: 0;
  overscroll-behavior: contain;
}
.align {
  min-width: 100%;
  min-height: 100%;
  display: grid;
  place-items: center;
  width: max-content;
  user-select: none;
  -webkit-touch-callout: none;
}
.align img {
  max-width: none;
  display: block;
  cursor: crosshair;
  touch-action: none;
  -webkit-user-drag: none;
  -webkit-touch-callout: none;
}
.centered {
  position: absolute;
  inset: 0;
  overflow: auto;
  justify-content: center;
  gap: 12px;
}
.centered p {
  max-width: 54ch;
  color: var(--muted);
}
.toolbar {
  display: flex;
  gap: 7px;
  align-items: center;
  padding: 10px 12px;
  overflow-x: auto;
  background: #20212a;
  flex: none;
  scrollbar-width: thin;
}
.toolbar button {
  white-space: nowrap;
}
.precise-tools {
  justify-content: center;
}
.desk .precise-tools button {
  flex: 1;
  min-width: 0;
  max-width: 180px;
  padding-inline: 5px;
  min-height: 44px;
  justify-content: center;
}
.toolbar .center {
  font-variant-numeric: tabular-nums;
  min-width: 57px;
  padding-inline: 5px;
}
@media (pointer: coarse) {
  .desk .toolbar button {
    min-width: 40px;
    min-height: 40px;
    flex-shrink: 0;
  }
}
@media (max-width: 760px), (max-height: 520px) {
  .remote.active {
    border-radius: 0;
    width: 100vw;
    height: 100dvh;
    margin: 0;
  }
  .desk > header {
    padding: max(7px, env(safe-area-inset-top)) 8px 7px;
    gap: 7px;
  }
  .desk-title svg {
    display: none;
  }
  .desk-title b {
    font-size: 12px;
  }
  .desk .row {
    gap: 6px;
  }
  .toolbar {
    padding: 8px 8px max(8px, env(safe-area-inset-bottom));
  }
  .strip {
    padding: 6px 9px;
    font-size: 11px;
  }
  .time {
    font-size: 12px;
  }
  .time svg {
    display: none;
  }
  .remote article {
    gap: 13px;
  }
}
@media (max-height: 520px) {
  .strip {
    display: none;
  }
  .desk {
    position: relative;
  }
  .desk > header {
    padding-block: 5px;
  }
  .toolbar {
    padding-block: 6px;
  }
}
</style>
