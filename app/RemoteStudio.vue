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
const props = defineProps<{ profile: Profile; item: string; jobs: Job[]; direct?: boolean }>()
const stages = {
  files: 'Transfert sécurisé du masque',
  waiting: 'Ouverture de la session privée',
  launch: 'Démarrage de Roblox Studio',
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
const additional = ref<string[]>([])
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
const label = computed(() =>
  item.value === 'template' ? 'Modèle de la place UGC' : job.value?.name || 'Masque prêt',
)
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
  connection.value = 'Reconnexion à Studio…'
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
  connection.value = failures ? 'Reconnexion à Studio…' : 'Ouverture de la fenêtre…'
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
    if (active.value) connection.value = 'Réseau interrompu. Reconnexion à Studio…'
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
  if (status.failed) trouble.value = 'Studio n’a pas pu s’ouvrir. Le masque reste disponible dans la file.'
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
    trouble.value = expired ? 'La session privée est fermée. Ton masque reste disponible dans la file.' : ''
    if (resolving.value === 'start' && status.phase === 'off' && !status.updating) trouble.value = fallback
    if (
      resolving.value === 'stop' &&
      status.ticket === stopTicket &&
      (status.phase === 'open' || status.phase === 'preparing')
    )
      trouble.value = 'La session est encore ouverte. Réessaie de la terminer.'
    resolving.value = ''
    accept(status)
    if (ended) close()
  } catch (e) {
    if (seq !== revision || !alive) return
    trouble.value = resolving.value
      ? 'Connexion interrompue. Vérification de la session sur le serveur…'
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
      : 'Aucun démarrage confirmé sur le serveur. Le masque reste disponible.'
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
  connection.value = 'Fermeture de Studio…'
  try {
    const status = await desktop(props.profile.id, { action: 'stop', ticket: stopTicket })
    if (!alive) return
    accept(status)
    if (status.phase === 'off') close()
  } catch (e) {
    if (!alive) return
    closing.value = false
    resolving.value = 'stop'
    connection.value = 'Vérification de la fermeture…'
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
  // Only an explicit tap on a prepared mask's own launch button starts it.
  // A notification, refresh, re-entry or opening the options never does.
  const requested = props.direct && props.item !== 'template' ? props.item : ''
  void refresh().then(() => {
    if (
      alive &&
      requested &&
      !document.hidden &&
      dlg.value?.open &&
      !trouble.value &&
      requested === item.value &&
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
          trouble.value = 'Session terminée. La copie de la place UGC reste disponible.'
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
    aria-label="Studio distant"
    @cancel.prevent="close"
  >
    <article v-if="!active" class="stack">
      <header class="row between">
        <h2>Studio distant</h2>
        <button class="icon" title="Fermer" @click="close"><X /></button>
      </header>
      <div v-if="trouble" class="warn" role="alert">{{ trouble }}</div>
      <div v-if="loading || resolving || closing || info?.phase === 'closing'" class="row">
        <LoaderCircle class="spin" />{{
          loading || resolving ? 'Lecture de la session…' : 'Fermeture de Studio…'
        }}
        <button v-if="resolving && trouble" @click="refresh">Actualiser</button>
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
          Le chargement prend plus de temps que prévu. La demande s’arrêtera dans {{ countdown }} si Studio ne
          répond pas.
        </p>
        <p v-else>Studio est déjà installé. Tu peux reprendre cette session sur le même appareil.</p>
        <button v-if="info?.ticket" @click="stop">Arrêter la session</button>
      </div>
      <div v-else-if="info?.phase === 'occupied'" class="note">
        Studio est ouvert sur un autre appareil. Reprends la session sur cet appareil.
      </div>
      <template v-else-if="info">
        <div class="row hero">
          <img v-if="thumb" :src="thumb" alt="" />
          <span v-else class="deskbadge"><Box /></span>
          <div class="grow picker">
            <label v-if="eligible.length" for="first-mask">Premier masque · {{ profile.groupName }}</label>
            <select id="first-mask" v-if="eligible.length" class="model-choice" v-model="choice">
              <option v-for="candidate in eligible" :key="candidate.id" :value="candidate.id">
                {{ candidate.name }} · {{ candidate.image }}
              </option>
              <option value="template">Essayer le modèle d’origine</option>
            </select>
            <template v-else>
              <h3>{{ label }}</h3>
              <small>{{ profile.groupName }} · Face Accessory</small>
            </template>
          </div>
        </div>
        <div v-if="!info.supported" class="note">
          La session privée est disponible pour la place UGC du profil japannn.
        </div>
        <div v-else-if="info.remaining <= 0" class="note">
          Le crédit Studio est épuisé. Les préparations programmées restent actives.
          <span v-if="info.next">Nouvelle disponibilité le {{ stamp(info.next) }}.</span>
        </div>
        <div v-else-if="info.updating" class="note">
          <LoaderCircle class="spin" /> Roblox a changé de version. Rayro vérifie la mise à jour en
          arrière-plan. Aucune minute de session ne sera décomptée. Tu peux fermer cette fenêtre.
          <button @click="checkStudio">Vérifier maintenant</button>
        </div>
        <div v-else-if="!canStart" class="note">
          Le fichier du masque n’est pas encore vérifié. Relance le diagnostic de la place dans Profils ou
          ouvre une préparation terminée.
        </div>
        <template v-else>
          <div v-if="item === 'template'" class="note">
            Ce mode ouvre le modèle d’origine. Pour envoyer une nouvelle texture, ouvre le masque préparé dans
            la file.
            <button class="plain" @click="emit('jobs')">Voir les préparations <ArrowRight /></button>
          </div>
          <div class="more" v-else-if="otherMasks.length">
            <div class="row between">
              <b>Autres masques à ouvrir</b>
              <span class="tag">{{ batch.length }} / {{ MAX_STUDIO_MASKS }}</span>
            </div>
            <small>Une seule connexion. Chaque envoi se confirme dans Studio.</small>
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
                    duplicate(other) ? 'Même modèle et même texture' : 'Image ' + other.image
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
              <b>Studio préinstallé · {{ info.minutes }} min maximum</b>
              <p>
                La session s’ouvre ici sur un serveur Linux privé. Elle s’efface si la vue reste fermée trois
                minutes.
              </p>
            </div>
            <LockKeyhole />
            <div>
              <b>Connexion dans Roblox</b>
              <p>Choisis la connexion rapide ou le code par e-mail sur roblox.com.</p>
            </div>
            <ShieldCheck />
            <div>
              <b>Tu valides chaque envoi</b>
              <p>
                Contrôle le groupe, la catégorie, la vignette et les frais dans Studio. Le lancement seul ne
                dépense aucun Robux.
              </p>
            </div>
          </div>
          <div v-else class="features">
            <ShieldCheck />
            <div>
              <b>Session privée · {{ info.minutes }} min maximum</b>
              <p>
                Vérifie {{ profile.groupName }}, Face Accessory et les frais avant de valider. La session se
                ferme après 3 min sans connexion.
              </p>
            </div>
          </div>
          <div class="bar">
            <button class="primary launch" @click="start">
              <Play /> Démarrer Studio{{ isSeries ? ' · ' + batch.length + ' masques' : '' }}
            </button>
          </div>
          <small class="muted"
            >{{ info.remaining }} min disponibles sur {{ info.limit }} pour 30 jours glissants, dans la limite
            du crédit Modal. « Terminer » restitue le temps inutilisé. Chaque minute entamée compte.</small
          >
        </template>
      </template>
      <button v-else-if="trouble" @click="refresh"><RefreshCw /> Réessayer</button>
    </article>
    <div v-else class="desk">
      <header class="row between">
        <div class="row desk-title">
          <Monitor /><b>{{ isSeries ? batch.length + ' masques' : label }}</b>
        </div>
        <div class="row">
          <span class="time" :class="{ urgent: left <= 100 }"><Clock />{{ countdown }}</span>
          <button class="icon" title="Guide" @click="help = !help"><CircleHelp /></button>
          <button class="stop" :disabled="closing || !!resolving" @click="stop"><Power /> Terminer</button>
          <button class="icon" title="Réduire la session" @click="close"><X /></button>
        </div>
      </header>
      <div v-if="help" class="tips">
        <h3>Ouvrir et envoyer le masque</h3>
        <p>
          Écarte deux doigts pour agrandir Studio et fais glisser l’image pour te déplacer. Touche le
          pourcentage pour tout voir. Un appui long ouvre le menu du clic droit. Les flèches font défiler la
          fenêtre sous le centre de l’image. Le bouton <b>Cadrer</b> agrandit la boîte de dialogue active
          lorsqu’elle est plus petite que la fenêtre. Si la fenêtre change, un geste commencé sur l’ancienne
          est ignoré.
        </p>
        <p>
          Pour un petit bouton, touche <b>Viser</b> et place la cible sur l’image. Touche un autre point dans
          la loupe pour affiner la position. Seuls <b>Cliquer</b> et <b>Clic droit</b> envoient le geste à
          Studio. Pour les listes, utilise les touches Haut et Bas puis Entrée.
        </p>
        <ol>
          <li>
            Sur ton téléphone connecté, ouvre Roblox, puis <b>Plus → Connexion rapide</b>. Saisis le code
            affiché par Studio et vérifie la demande dans l’appli.
          </li>
          <li>
            Pour passer par le site Roblox, touche <b>Sign in</b> ou <b>Login via Browser</b> dans Studio,
            puis « Afficher Firefox ». Sur <b>roblox.com</b>, choisis « Email Me a One-Time Code » et utilise
            le bouton « Clavier ». Garde tes codes pour toi. Si Firefox te propose d’ouvrir un lien, vérifie
            que la destination est <b>Roblox Studio</b>, puis touche <b>Open Link</b>. Si Firefox reste au
            premier plan, touche « Studio » dans la barre du bas.
          </li>
          <li>
            Une fois connecté, l’accessoire est chargé dans une copie isolée. Au besoin, touche « Rouvrir le
            masque ». Dans le panneau Rayro, vérifie le nom et l’aperçu puis touche « Ouvrir l’envoi ». Tu
            peux aussi utiliser <b>Plugins → Envoi</b> ou faire un clic droit dans Explorer et choisir « Save
            to Roblox ». Si la sélection ne se charge pas, utilise « Insert from File » dans Workspace et
            choisis <b>Documents → Masque.rbxm</b>.
          </li>
          <li v-if="isSeries">
            Pour plusieurs masques, touche le numéro dans le panneau ou utilise <b>Plugins → Masque 1</b>,
            puis <b>Envoi</b>. Le téléphone suit le numéro du panneau flottant quand Studio l’affiche. Sinon,
            choisis le même numéro dans la liste « Texte à coller » de Rayro. Vérifie la vignette et le nom
            avant chaque confirmation. Répète avec Masque 2, Masque 3, etc. Les fichiers suivants se nomment
            Masque-02.rbxm, Masque-03.rbxm, etc.
          </li>
          <li>
            Choisis <b>Avatar Asset → Face Accessory</b> puis <b>{{ profile.groupName }}</b>. Vérifie le nom,
            la description et les frais affichés avant de confirmer toi-même. Le traitement par Roblox peut
            prendre plus longtemps que cette session.
          </li>
          <li>
            Garde l’ID si disponible. Dans la file, la détection automatique peut ensuite ranger la copie
            vérifiée dans <b>old</b>.
          </li>
        </ol>
        <p>
          Le bouton × réduit la fenêtre. Reviens dans les trois minutes pour continuer. « Terminer » efface la
          session et ses changements locaux.
        </p>
        <button @click="help = false">Revenir à Studio</button>
      </div>
      <template v-else>
        <div class="strip" role="status">
          <span v-if="trouble">{{ trouble }}</span>
          <span v-else-if="keyboard && overflowUntil > now"
            >Le réseau ralentit. Vérifie ta saisie avant de continuer.</span
          >
          <span v-else-if="staleUntil > now"
            >La fenêtre a changé. Le geste a été ignoré. Vérifie la nouvelle fenêtre avant de réessayer.</span
          >
          <span v-else-if="precision"
            >Place la cible puis ajuste-la dans la loupe. Touche « Cliquer » pour envoyer le clic.</span
          >
          <span v-else-if="state === 'browser'"
            >Vérifie roblox.com. Après la connexion, touche « Open Link » si Firefox propose Roblox
            Studio.</span
          >
          <span v-else-if="state === 'visible' && panel?.[2] === 480 && panel?.[3] === 198"
            >Touche « Login via Browser » puis « Afficher Firefox » pour continuer sur roblox.com.</span
          >
          <span v-else-if="item === 'template'"
            >Essai du modèle original · Ne le soumets pas. Connexion rapide depuis l’appli Roblox.</span
          >
          <span v-else-if="state === 'ready' && isSeries"
            >Panneau Rayro → Masque 1 à {{ batch.length }} → Ouvrir l’envoi · Face Accessory ·
            {{ profile.groupName }}. Vérifie le numéro et le nom.</span
          >
          <span v-else-if="state === 'ready'"
            >Masque chargé · Panneau Rayro → Ouvrir l’envoi · Avatar Asset → Face Accessory ·
            {{ profile.groupName }}</span
          >
          <span v-else
            >Dans l’appli Roblox, ouvre Plus → Connexion rapide. Pour un code par e-mail, touche « Sign in
            ».</span
          >
        </div>
        <div v-if="state === 'ready' && isSeries" class="paste row">
          <img v-if="jobThumbnail(selectedJob)" :src="jobThumbnail(selectedJob)" class="choice" alt="" />
          <span v-if="detected" class="row grow" role="status"
            ><b>N° {{ detected }}</b>
            <span class="grow truncate">{{ selectedJob?.name || 'Masque sélectionné' }}</span>
          </span>
          <label v-else class="grow row"
            >Texte à coller
            <select v-model.number="number" class="grow">
              <option :value="0" disabled>N° du masque dans Studio</option>
              <option v-for="(id, i) in batch" :key="id" :value="i + 1">
                {{ i + 1 }} · {{ jobs.find((j) => j.id === id)?.name || 'Masque' }}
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
                alt="Fenêtre privée de Roblox Studio"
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
              <template v-if="closing"><LoaderCircle class="spin" />Fermeture…</template>
              <template v-else-if="connection"
                ><LoaderCircle class="spin" />{{ connection
                }}<button v-if="failures > 1" @click="connect">Réessayer</button></template
              >
              <template v-else-if="state === 'signin'">
                <Globe />
                <b>Roblox a ouvert la connexion dans Firefox.</b>
                <p>La fenêtre privée reste masquée tant que tu ne l’affiches pas.</p>
                <button @click="send('browser')"><Eye /> Afficher Firefox pendant 4 min</button>
              </template>
              <template v-else-if="state === 'waiting'"
                ><button @click="send('focus')"><Monitor /> Afficher Studio</button></template
              >
              <template v-else><LoaderCircle class="spin" />Démarrage de Studio…</template>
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
          <button title="Quitter la loupe" @click="switchAim"><X />Retour</button>
          <button :disabled="!aim" @click="confirmAim(true)">Clic droit</button>
          <button class="armed" :disabled="!aim" @click="confirmAim()"><MousePointerClick />Cliquer</button>
        </footer>
        <footer v-else class="toolbar">
          <button class="icon" title="Zoom arrière" :disabled="zoom <= 1" @click="resize(zoom - 0.5)">
            <ZoomOut />
          </button>
          <button
            class="icon"
            title="Agrandir"
            :disabled="!connected || zoom >= 5"
            @click="resize(zoom + 0.5)"
          >
            <ZoomIn />
          </button>
          <button class="center" title="Recentrer la fenêtre" @click="resize(1)">
            {{ Math.round(100 * zoom) }} %
          </button>
          <button v-if="canAim" @click="switchAim"><Crosshair /> Viser</button>
          <button v-if="framing" title="Cadrer la boîte de dialogue" @click="centerPanel">
            <Scan />Cadrer
          </button>
          <button class="icon" title="Plein écran" @click="expanded = !expanded">
            <Minimize v-if="expanded" /><Maximize v-else />
          </button>
          <button
            v-if="state === 'browser'"
            :class="{ armed: keyboard }"
            :aria-pressed="keyboard"
            @click="send('keyboard')"
          >
            <Keyboard />{{ keyboard ? 'Masquer le clavier' : 'Clavier' }}
          </button>
          <button v-if="browser" @click="send('focus')"><Monitor /> Studio</button>
          <button v-if="!browser" :class="{ armed: menu }" @click="menu = !menu">
            <MousePointerClick />Clic droit
          </button>
          <button v-if="state === 'ready' && selectedJob" @click="paste('name')"><Copy />Nom</button>
          <button v-if="state === 'ready' && selectedJob?.description" @click="paste('description')">
            <Copy />Description
          </button>
          <button v-if="!browser" @click="send('back')">Champ précédent</button>
          <button @click="send('next')">Tab</button>
          <button v-if="!browser" @click="send('up')"><ArrowUp />Haut</button>
          <button v-if="!browser" @click="send('down')"><ArrowDown />Bas</button>
          <button @click="send('enter')">Entrée</button><button @click="send('escape')">Échap</button>
          <button class="icon" title="Défiler vers le haut" @click="wheelAtCenter('wheelUp')">
            <ChevronUp />
          </button>
          <button class="icon" title="Défiler vers le bas" @click="wheelAtCenter('wheelDown')">
            <ChevronDown />
          </button>
          <button v-if="!browser" @click="send('open')"><RotateCw />Rouvrir le masque</button>
          <button @click="connect"><RefreshCw /> Reconnecter</button>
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
  background: var(--purple);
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
  background: #f5f4fd;
  border: 1px solid #eae8f7;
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
  background: white;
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
  border: 1px solid #52546c;
  color: #fff;
  min-height: 34px;
  padding: 5px 9px;
}
.paste label {
  font-size: 12px;
}
.paste .choice {
  width: 32px;
  height: 32px;
  background: white;
  border-radius: 7px;
  object-fit: contain;
}
.paste b {
  white-space: nowrap;
  padding: 4px 8px;
  background: #423767;
  border-radius: 6px;
  color: #e4ddff;
}
.hero img,
.deskbadge {
  width: 54px;
  height: 54px;
  background: white;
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
  color: #fafafd;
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
  border: 1px solid #414351;
  color: white;
  min-height: 34px;
  padding: 7px 10px;
  font-size: 12px;
  gap: 6px;
  border-radius: 8px;
}
.desk button:hover,
.desk button.armed {
  background: var(--purple);
  border-color: #a293fb;
}
.desk .icon {
  min-width: 34px;
  padding: 7px;
}
.desk .stop {
  color: #ffb6b9;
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
  color: #a6f2cb;
  font-variant-numeric: tabular-nums;
}
.urgent {
  color: #ffbd79;
}
.tips {
  overflow-y: auto;
  padding: 18px 26px;
  color: #e3e3ed;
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
  color: #d4d7e8;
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
  color: #bbbccd;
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
