<script setup lang="ts">
import * as T from 'three'
import {
  RotateCcw,
  Plus,
  Minus,
  LoaderCircle,
  Download,
  Expand,
  Shrink,
  Maximize,
  ScanFace,
  PersonStanding,
  Minimize,
} from '@lucide/vue'
import { computed, onMounted, onBeforeUnmount, onDeactivated, ref, watch, nextTick } from 'vue'
import { lights, disposeTree } from './mesh'
import { download } from './state'
import { buildPreview, OrbitGesture, newOrbit, zoomBy, spin, type Body, type Mode } from './preview'
import { thumbnailCamera, thumbnailLights, inspectThumbnail, type Thumbnail } from './thumbnail'
import type { Profile } from '../shared/model'

const props = defineProps<{ src: string; model?: ArrayBuffer; profile: Profile; title?: string }>()
const modes = [
  ['model', '3D model'],
  ['wear', 'On R6'],
  ['icon', 'Thumbnail'],
] as const
const viewport = ref<HTMLDivElement>(),
  dialog = ref<HTMLDialogElement>(),
  canvas = ref<HTMLCanvasElement>(),
  busy = ref(false),
  lost = ref(false),
  err = ref(''),
  expanded = ref(false),
  mode = ref<Mode>('model'),
  body = ref<Body>('classic'),
  full = ref(false),
  small = ref(false),
  fromCamera = ref(false)
const icon = computed(() => mode.value === 'icon')
const worn = computed(() => mode.value === 'wear')
const description = computed(() =>
  icon.value
    ? 'Estimation of mask thumbnail'
    : worn.value
      ? 'Overview of the mask on an R6 avatar'
      : '3D mask. Drag or use arrows to turn it.',
)
let renderer: T.WebGLRenderer | undefined,
  object: Awaited<ReturnType<typeof buildPreview>> | undefined,
  resize: ResizeObserver
const camera = new T.PerspectiveCamera(26, 1, 0.001, 240)
const portrait = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 80)
portrait.position.z = 16
const scene = new T.Scene()
const main = new T.Group(),
  studio = thumbnailLights()
lights(main)
scene.add(main, studio)
const orbit = newOrbit(),
  fingers = new OrbitGesture()
let token = 0,
  shot: Thumbnail | undefined,
  alive = true
let cameraJob: Promise<Thumbnail | undefined> | undefined
function settings() {
  if (!props.profile.keys.place) return
  if (!cameraJob)
    cameraJob = inspectThumbnail(props.profile.id)
      .catch(() => undefined)
      .then((value) => {
        shot = value
        cameraJob = undefined
        return value
      })
  return cameraJob
}
function draw(exporting = false) {
  const box = viewport.value,
    el = canvas.value
  if (!renderer || !box || !el || !object || lost.value) return
  const w = box.clientWidth,
    h = box.clientHeight
  if (!w || !h) return
  const { root, mode, head, center, shot, span } = object
  const flat = mode === 'icon'
  const tile = Math.max(1, Math.floor(Math.min(w - 12, h - 14, small.value ? 120 : Infinity)))
  const width = flat ? tile : w,
    height = flat ? tile : h
  // The download is independent of device density and toolbar size.
  const scale = exporting
    ? 1200 / Math.max(width, height)
    : Math.min(devicePixelRatio || 1, 2, 2048 / Math.max(width, height))
  const rw = flat ? 420 : Math.max(1, Math.round(width * scale))
  const rh = flat ? 420 : Math.max(1, Math.round(height * scale))
  if (el.width !== rw || el.height !== rh) renderer.setSize(rw, rh, false)
  el.style.width = width + 'px'
  el.style.height = height + 'px'
  studio.visible = flat
  main.visible = !flat
  root.position.set(0, 0, 0)
  root.rotation.set(flat ? 0 : orbit.y, flat ? 0 : orbit.x, 0, 'YXZ')
  if (flat) {
    thumbnailCamera(camera, shot)
    renderer.render(scene, camera)
    return
  }
  if (mode === 'wear') {
    const focus = full.value ? center : head - 0.66
    root.position.set(0, -focus, 0).applyQuaternion(root.quaternion)
    const v = (full.value ? Math.max(5.62, (4.35 * h) / w) : Math.max(2.94, (1.8 * h) / w)) / orbit.zoom
    Object.assign(portrait, { left: (-v * w) / h / 2, right: (v * w) / h / 2, bottom: -v / 2, top: v / 2 })
    portrait.updateProjectionMatrix()
    renderer.render(scene, portrait)
    return
  }
  camera.fov = 26
  camera.aspect = w / h
  camera.up.set(0, 1, 0)
  camera.quaternion.identity()
  const distance = (span * 2.7 * Math.max(1, h / w)) / orbit.zoom
  camera.position.set(0, 0, distance)
  camera.near = span * 0.005
  camera.far = Math.max(240, distance + span * 2)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
}
function down(e: PointerEvent) {
  if (e.button !== 0 || icon.value) return
  fingers.begin(e)
  try {
    canvas.value?.setPointerCapture(e.pointerId)
  } catch {
    /* Released on this frame. */
  }
}
function drag(e: PointerEvent) {
  if (!icon.value && fingers.move(orbit, e)) draw()
}
function adjust(s: number) {
  if (icon.value) return
  orbit.zoom = zoomBy(orbit.zoom + s)
  draw()
}
function reset() {
  fingers.clear()
  Object.assign(orbit, newOrbit())
  draw()
}
function keys(e: KeyboardEvent) {
  if (e.ctrlKey || e.altKey || e.metaKey || icon.value) return
  switch (e.key) {
    case 'ArrowRight':
      spin(orbit, 0.17, 0)
      break
    case 'ArrowLeft':
      spin(orbit, -0.17, 0)
      break
    case 'ArrowDown':
      spin(orbit, 0, 0.17)
      break
    case 'ArrowUp':
      spin(orbit, 0, -0.17)
      break
    case '+':
    case '=':
      adjust(0.1)
      break
    case '-':
      adjust(-0.1)
      break
    case 'Home':
      reset()
      break
    default:
      return
  }
  e.preventDefault()
  draw()
}
async function load() {
  const rev = ++token
  if (!props.src || !renderer) return
  fingers.clear()
  busy.value = true
  err.value = ''
  try {
    const frame = mode.value === 'model' ? undefined : shot || (await settings())
    if (rev !== token) return
    const next = await buildPreview(props.src, props.model, mode.value, body.value, frame)
    if (rev !== token) {
      disposeTree(next.root)
      return
    }
    if (object) {
      scene.remove(object.root)
      disposeTree(object.root)
    }
    fromCamera.value = !!frame
    object = next
    scene.add(object.root)
    draw()
  } catch (e) {
    if (rev === token) err.value = (e as Error).message
  } finally {
    if (rev === token) busy.value = false
  }
}
function collapse() {
  dialog.value?.close()
  expanded.value = false
  fingers.clear()
}
async function toggle() {
  if (expanded.value) {
    collapse()
    return
  }
  expanded.value = true
  await nextTick()
  if (alive && expanded.value) dialog.value?.showModal()
}
function lose(e: Event) {
  if (!alive) return
  e.preventDefault()
  lost.value = true
  fingers.clear()
}
function restore() {
  if (!alive) return
  lost.value = false
  if (object) draw()
  else void load()
}
onMounted(() => {
  try {
    renderer = new T.WebGLRenderer({
      canvas: canvas.value!,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    resize = new ResizeObserver(() => draw())
    resize.observe(viewport.value!)
    void load()
  } catch {
    err.value = 'WebGL is unavailable on this device.'
  }
})
onDeactivated(collapse)
onBeforeUnmount(() => {
  alive = false
  token++
  collapse()
  resize?.disconnect()
  disposeTree(scene)
  renderer?.dispose()
  renderer?.forceContextLoss()
})
watch(mode, () => {
  fingers.clear()
  Object.assign(orbit, newOrbit())
})
watch([mode, body, () => props.src, () => props.model], () => load())
watch([full, small], reset)
function save() {
  if (!object || busy.value || err.value || lost.value) return
  const label =
    (props.title || 'mask')
      .normalize('NFC')
      .replace(/[^\p{L}\d._-]+/gu, '-')
      .replace(/^\.+/, '')
      .slice(0, 85) || 'mask'
  const suffix = icon.value ? '-vignette' : worn.value ? '-R6' : '-3D'
  draw(true)
  canvas.value?.toBlob((b) => {
    if (b) download(b, label + suffix + '.png')
  }, 'image/png')
  draw()
}
</script>
<template>
  <dialog ref="dialog" class="viewDialog" aria-label="Full screen view" @cancel.prevent="collapse" />
  <Teleport :to="dialog || 'body'" :disabled="!expanded || !dialog">
    <div class="view" :class="{ expanded }" :aria-busy="busy">
      <div class="row between tools">
        <div class="tabs modes" role="group" aria-label="Preview Mode">
          <button
            type="button"
            v-for="[key, label] of modes"
            :key="key"
            :class="{ active: key === mode }"
            :aria-pressed="key === mode"
            @click="mode = key"
          >
            {{ label }}
          </button>
        </div>
        <button type="button" class="icon wide" title="Enlarge or reduce" @click="toggle">
          <Shrink v-if="expanded" /><Expand v-else />
        </button>
      </div>
      <div class="viewport" ref="viewport">
        <canvas
          ref="canvas"
          :tabindex="icon ? -1 : 0"
          :aria-label="description"
          :class="{ hidden: busy || err || lost, iconView: icon }"
          @webglcontextlost="lose"
          @webglcontextrestored="restore"
          @pointerdown="down"
          @pointermove="drag"
          @pointerup="fingers.end($event.pointerId)"
          @lostpointercapture="fingers.end($event.pointerId)"
          @pointercancel="fingers.clear()"
          @keydown="keys"
          @wheel="
            (e) => {
              if (!icon) {
                e.preventDefault()
                adjust(-e.deltaY * 0.001)
              }
            }
          "
        />
        <div v-if="busy || err || lost" class="notice" role="status">
          <LoaderCircle v-if="busy" class="spin" />
          <p v-else>{{ lost ? 'Reopening the 3D view…' : err }}</p>
          <button type="button" v-if="err && renderer" @click="load">Retry</button>
        </div>
      </div>
      <div class="row bottom" :class="{ fitting: worn }">
        <template v-if="icon">
          <span>{{ fromCamera ? 'UGC camera' : 'Front view' }}<small>Estimation · 420 px</small></span>
          <button type="button" @click="small = !small" class="chip" :aria-pressed="small">
            <Maximize v-if="small" /><Minimize v-else />{{ small ? 'Adjust' : '120 px' }}
          </button>
        </template>
        <template v-else>
          <select v-if="worn" v-model="body" aria-label="Silhouette R6">
            <option value="classic">Normal</option>
            <option value="woman">Girl</option>
            <option value="girl">Woman</option>
          </select>
          <button
            type="button"
            v-if="worn"
            class="icon framing"
            :title="full ? 'Frame face' : 'See on foot'"
            :aria-label="full ? 'Frame face' : 'See on foot'"
            @click="full = !full"
          >
            <ScanFace v-if="full" /><PersonStanding v-else />
            <b>{{ full ? 'Visage' : 'Full body' }}</b>
          </button>
          <button type="button" title="Dezoomer" class="icon" @click="adjust(-0.15)"><Minus /></button>
          <button type="button" title="Zoom" class="icon" @click="adjust(0.15)"><Plus /></button>
          <button type="button" title="Front view" class="icon" @click="reset"><RotateCcw /></button>
        </template>
        <button
          type="button"
          title="Download PNG Overview"
          class="icon"
          @click="save"
          :disabled="busy || !!err || lost"
        >
          <Download />
        </button>
      </div>
    </div>
  </Teleport>
</template>
<style scoped>
.view {
  --room: 11px;
  border-radius: 14px;
  position: relative;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(#8c8ba943 1px, transparent 1.2px) center / 17px 17px,
    radial-gradient(ellipse at 50% 40%, #393844, #22222d);
  min-height: 320px;
  height: clamp(355px, 51vh, 580px);
  overflow: hidden;
  isolation: isolate;
  container-type: inline-size;
}
dialog.viewDialog {
  width: min(96vw, 1300px);
  max-width: 100vw;
  height: 95dvh;
  max-height: 100dvh;
  padding: 0;
  border: 0;
  overflow: hidden;
  border-radius: 16px;
  margin: auto;
}
.view.expanded {
  height: 100%;
  min-height: 0;
  padding-top: env(safe-area-inset-top);
  padding-bottom: env(safe-area-inset-bottom);
}
.viewport {
  display: grid;
  place-items: center;
  position: relative;
  overflow: hidden;
  flex: 1;
  min-height: 0;
}
canvas {
  position: absolute;
  inset: 0;
  margin: auto;
  cursor: grab;
  touch-action: none;
  filter: drop-shadow(0 14px 14px #38263625);
  -webkit-tap-highlight-color: transparent;
}
canvas:active {
  cursor: grabbing;
}
canvas.iconView {
  cursor: default;
  touch-action: auto;
  background: var(--surface);
  border-radius: 6px;
  filter: drop-shadow(0 4px 8px #38263618);
}
canvas.hidden {
  opacity: 0;
}
.tools {
  gap: 4px;
  margin: var(--room) var(--room) 0;
}
.modes {
  background: var(--border);
  padding: 3px;
  border-radius: 11px;
  gap: 1px;
}
.modes button {
  color: var(--purple);
  padding-inline: 12px;
  min-height: 31px;
}
.modes button.active {
  color: var(--purple);
}
.wide {
  background: var(--surface);
  color: var(--ink);
  height: 36px;
  width: 36px;
}
.bottom {
  margin: 0 auto var(--room);
  background: var(--surface);
  border-radius: 12px;
  padding: 3px;
  box-shadow: 0 5px 15px #00000033;
  width: fit-content;
  max-width: calc(100% - 12px);
  gap: 2px;
}
.bottom button {
  min-height: 35px;
  height: 35px;
  color: var(--ink);
}
.bottom button:hover {
  color: var(--purple);
}
.bottom span {
  font-size: 12px;
  font-weight: 700;
  padding-inline: 8px;
  text-align: left;
  line-height: 1.15;
}
.bottom small {
  display: block;
  font-size: 10px;
  margin-top: 1px;
}
.bottom select,
.bottom .chip {
  border: none;
  background: var(--raised);
  color: var(--purple);
  border-radius: 8px;
  min-height: 33px;
  height: 33px;
  font-size: 12px;
  font-weight: 650;
  padding: 4px 7px;
  cursor: pointer;
  width: auto;
  white-space: nowrap;
}
.bottom .chip {
  gap: 4px;
}
.framing b {
  display: none;
}
@container (min-width:375px) {
  .framing.icon {
    width: auto;
    gap: 4px;
  }
  .framing b {
    display: inline;
    font-size: 12px;
  }
}
.chip svg {
  width: 15px;
  height: 15px;
}
.notice {
  position: absolute;
  max-width: 92%;
  padding: 10px 12px;
  text-align: center;
  font-size: 13px;
  background: var(--surface);
  border-radius: 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-direction: column;
}
@container (max-width:385px) {
  .modes button {
    padding-inline: 10px;
  }
  .bottom button {
    height: 36px;
    min-height: 36px;
  }
}
@container (max-width:306px) {
  .tools {
    margin-inline: 6px;
  }
  .modes button {
    padding-inline: 6px;
    font-size: 11px;
  }
  .bottom {
    gap: 0;
  }
  .bottom .icon {
    min-height: 32px;
    width: 31px;
    height: 32px;
  }
  .bottom .chip {
    font-size: 11px;
  }
  .bottom select {
    padding-inline: 3px;
  }
  .bottom span {
    padding-inline: 6px;
  }
}
@media (max-width: 760px) {
  .view {
    height: clamp(310px, 39dvh, 385px);
    min-height: 292px;
  }
  dialog.viewDialog {
    width: 100vw;
    height: 100dvh;
    border-radius: 0;
  }
  .view.expanded {
    border-radius: 0;
  }
}
</style>
