<script setup lang="ts">
import * as T from 'three'
import { RotateCcw, Move3d, Plus, Minus, LoaderCircle, Download, Expand, Shrink } from '@lucide/vue'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { lights, masked, disposeTree } from './mesh'
import { download } from './state'
const props = defineProps<{ src: string; model?: ArrayBuffer }>()
const el = ref<HTMLDivElement>(),
  canvas = ref<HTMLCanvasElement>(),
  busy = ref(false),
  err = ref(''),
  expanded = ref(false)
let renderer: T.WebGLRenderer, object: T.Mesh | undefined, resize: ResizeObserver
const camera = new T.PerspectiveCamera(26, 1, 0.05, 30)
const scene = new T.Scene()
let x = 0,
  y = 0,
  zoom = 1,
  token = 0,
  anchor: { x: number; y: number } | undefined
function draw() {
  if (!renderer || !el.value) return
  const w = el.value.clientWidth,
    h = el.value.clientHeight
  if (!w || !h) return
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.position.z = (3.92 / zoom) * Math.max(1, h / w)
  camera.updateProjectionMatrix()
  if (object) object.rotation.set(y, x, 0, 'YXZ')
  renderer.render(scene, camera)
}
function down(e: PointerEvent) {
  anchor = { x: e.clientX, y: e.clientY }
  canvas.value!.setPointerCapture(e.pointerId)
}
function drag(e: PointerEvent) {
  if (!anchor) return
  x += (e.clientX - anchor.x) * 0.011
  y = Math.min(1.48, Math.max(-1.48, y + (e.clientY - anchor.y) * 0.011))
  anchor = { x: e.clientX, y: e.clientY }
  draw()
}
function adjust(s: number) {
  zoom = Math.max(0.6, Math.min(2.4, zoom + s))
  draw()
}
function reset() {
  x = y = 0
  zoom = 1
  draw()
}
async function load() {
  const rev = ++token
  if (!props.src || !renderer) return
  busy.value = true
  err.value = ''
  try {
    const next = await masked(props.src, props.model)
    if (rev !== token) {
      disposeTree(next)
      return
    }
    if (object) {
      scene.remove(object)
      disposeTree(object)
    }
    object = next
    scene.add(object)
    reset()
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    if (rev === token) busy.value = false
  }
}
onMounted(() => {
  try {
    renderer = new T.WebGLRenderer({
      canvas: canvas.value!,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    lights(scene)
    resize = new ResizeObserver(draw)
    resize.observe(el.value!)
    void load()
  } catch {
    err.value = 'WebGL est indisponible sur cet appareil.'
  }
})
onBeforeUnmount(() => {
  token++
  resize?.disconnect()
  disposeTree(scene)
  renderer?.dispose()
})
watch(() => [props.src, props.model], load)
function save() {
  canvas.value?.toBlob((b) => {
    if (b) download(b, 'masque.png')
  })
}
</script>
<template>
  <div ref="el" class="view" :class="{ expanded }" @keydown.esc="expanded = false">
    <canvas
      ref="canvas"
      @pointerdown="down"
      @pointermove="drag"
      @pointerup="anchor = undefined"
      @lostpointercapture="anchor = undefined"
      @pointercancel="anchor = undefined"
      @wheel.prevent="adjust(-$event.deltaY * 0.001)"
      aria-label="Masque en 3D, fais glisser pour le tourner"
    />
    <div class="row between tools">
      <span class="tag"><Move3d /> Aperçu 3D</span
      ><button class="icon" title="Agrandir ou réduire" @click="expanded = !expanded">
        <Shrink v-if="expanded" /><Expand v-else />
      </button>
    </div>
    <div v-if="busy || err" class="notice">
      <LoaderCircle v-if="busy" class="spin" />
      <p v-else>{{ err }}</p>
    </div>
    <div class="row bottom">
      <button title="Dézoomer" class="icon" @click="adjust(-0.1)"><Minus /></button>
      <button title="Zoomer" class="icon" @click="adjust(0.1)"><Plus /></button>
      <button title="Vue de face" class="icon" @click="reset"><RotateCcw /></button>
      <button title="Télécharger l’aperçu PNG" class="icon" @click="save" :disabled="busy || !!err">
        <Download />
      </button>
    </div>
  </div>
</template>
<style scoped>
.view {
  border-radius: 14px;
  position: relative;
  background:
    radial-gradient(#cbc9e25e 1px, transparent 1.2px) center / 17px 17px,
    radial-gradient(ellipse at 50% 40%, #faf9ff, #e9e9f4);
  min-height: 320px;
  height: clamp(355px, 48vh, 540px);
  overflow: hidden;
  isolation: isolate;
}
.view.expanded {
  position: fixed;
  inset: 2vh 2vw;
  height: auto;
  z-index: 60;
  box-shadow: 0 0 0 100vmax #16152e90;
}
canvas {
  position: absolute;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  filter: drop-shadow(0 22px 22px #38263625);
}
canvas:active {
  cursor: grabbing;
}
.tools,
.bottom,
.notice {
  position: absolute;
}
.tools {
  inset: 13px 15px auto;
  pointer-events: none;
}
.tools .icon,
.tools .tag {
  background: #ffffffb8;
  backdrop-filter: blur(4px);
  color: var(--ink);
}
.tools .icon {
  pointer-events: auto;
}
.bottom {
  left: 50%;
  transform: translateX(-50%);
  bottom: 14px;
  background: #fff;
  border-radius: 12px;
  padding: 3px;
  box-shadow: 0 5px 15px #38375d12;
  gap: 4px;
}
.notice {
  inset: 32% 10%;
  text-align: center;
  display: grid;
  place-items: center;
  pointer-events: none;
}
.notice p {
  background: white;
  border-radius: 12px;
  padding: 14px;
}
@media (max-width: 760px) {
  .view {
    height: 310px;
    min-height: 280px;
  }
  .bottom {
    bottom: 9px;
  }
}
</style>
