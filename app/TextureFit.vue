<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, onDeactivated, reactive, ref, watch } from 'vue'
import {
  Check,
  Download,
  FlipHorizontal2,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  Move,
  Crosshair,
  Grid3X3,
  Box,
  Eye,
  Image,
} from '@lucide/vue'
import * as T from 'three'
import Modal from './Modal.vue'
import { fromBinary, makeTexture, baseModel, loadImage, lights, disposeTree } from './mesh'
import { newOrbit, OrbitGesture } from './preview'
import { template, download, textureUrl } from './state'
import {
  asPng,
  drawGuide,
  move,
  originalFit,
  paint,
  pinch,
  size,
  transparency,
  unwrap,
  type Touch,
} from './textureFit'

const props = defineProps<{ src: string; model?: ArrayBuffer; title: string; hasTexture: boolean }>()
const emit = defineEmits<{ close: []; apply: [Blob] }>()
const map = ref<HTMLCanvasElement>(),
  guide = ref<HTMLCanvasElement>(),
  stage = ref<HTMLCanvasElement>()
let guideSize: ResizeObserver | undefined
let uv: ReturnType<typeof unwrap> | undefined
const fit = reactive(originalFit())
const loading = ref(true),
  saving = ref(false),
  error = ref(''),
  graphics = ref(''),
  notice = ref('')
const showGuide = ref(false),
  reference = ref(false),
  outside = ref(false)
const source = ref({ width: 0, height: 0 })
const rectangular = computed(() => source.value.width !== source.value.height)
const selected = ref<Touch>(),
  marker = ref<Touch>()
const changed = computed(
  () =>
    Math.abs(fit.x) + Math.abs(fit.y) > 0.001 ||
    Math.abs(fit.angle % 360) > 0.001 ||
    Math.abs(fit.scale - 1) > 0.00001 ||
    fit.flip ||
    (rectangular.value && fit.shape !== 'stretch'),
)
const percent = computed(() => Math.round(fit.scale * 100))
const title = computed(() => (props.title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'Rayro').slice(0, 58))
const markerStyle = (p: Touch) => ({ left: p.x * 100 + '%', top: p.y * 100 + '%' })
const metrics = ref<{ hidden: number; soft: number }>()
const statistic = (x: number) => (x < 0.01 ? '< 1 %' : Math.round(x * 100) + ' %')
const noPixels = computed(() => metrics.value?.hidden === 1)
let img: HTMLImageElement | undefined,
  geometry: ArrayBuffer | undefined,
  world: T.Mesh | undefined,
  meshMap: T.Texture | undefined,
  renderer: T.WebGLRenderer | undefined,
  frame = 0,
  costTimer = 0,
  stopped = false,
  picked: T.Vector3 | undefined
let coverage: Uint8ClampedArray | undefined
const camera = new T.PerspectiveCamera(26, 1, 0.001, 100)
const scene = new T.Scene(),
  group = new T.Group()
const orbit = newOrbit(),
  touches = new OrbitGesture()
const fingers = new Map<number, Touch>()
let first: { x: number; y: number; id: number } | undefined,
  dragged = false
let diagnostic = document.createElement('canvas')
diagnostic.width = diagnostic.height = 192
const pixels = () => diagnostic.getContext('2d', { willReadFrequently: true })!
function measure() {
  if (stopped || !map.value || !coverage) return
  const c = pixels()
  c.clearRect(0, 0, 192, 192)
  c.drawImage(map.value, 0, 0, 192, 192)
  metrics.value = transparency(coverage, c.getImageData(0, 0, 192, 192).data)
}
function render() {
  if (!renderer || !world || !stage.value || stopped) return
  group.rotation.set(orbit.y, orbit.x, 0, 'YXZ')
  camera.zoom = orbit.zoom
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
  if (picked) {
    const proj = world.localToWorld(picked.clone()).project(camera)
    marker.value =
      Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 ? { x: (1 + proj.x) / 2, y: (1 - proj.y) / 2 } : undefined
  }
}
function refresh() {
  if (!img || !map.value || stopped) return
  paint(map.value, img, fit)
  if (meshMap) meshMap.needsUpdate = true
  render()
  clearTimeout(costTimer)
  costTimer = window.setTimeout(measure, 180)
}
function rotate3d(e: PointerEvent) {
  if (touches.move(orbit, e)) {
    if (first && Math.hypot(first.x - e.clientX, first.y - e.clientY) > 5) dragged = true
    if (dragged) clearMarker()
    render()
  }
}
function hold3d(e: PointerEvent) {
  if (e.button !== 0 || !renderer) return
  if (first) dragged = true
  else {
    first = { x: e.clientX, y: e.clientY, id: e.pointerId }
    dragged = false
  }
  touches.begin(e)
  try {
    stage.value?.setPointerCapture(e.pointerId)
  } catch {}
}
function clearMarker() {
  selected.value = marker.value = undefined
  picked = undefined
}
function release3d(e: PointerEvent) {
  touches.end(e.pointerId)
  if (first?.id !== e.pointerId) return
  first = undefined
  if (dragged || e.type !== 'pointerup' || !world || !stage.value) return
  const rect = stage.value.getBoundingClientRect()
  const p = new T.Vector2(
    ((e.clientX - rect.x) / rect.width) * 2 - 1,
    1 - (2 * (e.clientY - rect.y)) / rect.height,
  )
  const ray = new T.Raycaster()
  ray.setFromCamera(p, camera)
  const hit = ray.intersectObject(world, false)[0]
  if (!hit?.uv) {
    clearMarker()
    return
  }
  picked = world.worldToLocal(hit.point.clone())
  selected.value = { x: hit.uv.x, y: hit.uv.y }
  render()
}
function place(e: PointerEvent) {
  const r = map.value!.getBoundingClientRect()
  return {
    x: ((e.clientX - r.left) / r.width - 0.5) * size,
    y: ((e.clientY - r.top) / r.height - 0.5) * size,
  }
}
function start(e: PointerEvent) {
  if (e.button !== 0 || loading.value || saving.value || !props.hasTexture || fingers.size >= 2) return
  fingers.set(e.pointerId, place(e))
  try {
    map.value?.setPointerCapture(e.pointerId)
  } catch {}
}
function drag(e: PointerEvent) {
  const before = fingers.get(e.pointerId)
  if (!before || saving.value) return
  const next = place(e)
  fingers.set(e.pointerId, next)
  if (fingers.size === 1) move(fit, fit.x + next.x - before.x, fit.y + next.y - before.y)
  else {
    const other = [...fingers.entries()].find(([id]) => id !== e.pointerId)
    if (other) pinch(fit, before, next, other[1])
  }
}
function nudge(event: KeyboardEvent) {
  if (!props.hasTexture || saving.value || !event.key.startsWith('Arrow')) return
  event.preventDefault()
  const delta = event.shiftKey ? 10 : 1
  move(
    fit,
    fit.x + (event.key === 'ArrowRight' ? delta : event.key === 'ArrowLeft' ? -delta : 0),
    fit.y + (event.key === 'ArrowDown' ? delta : event.key === 'ArrowUp' ? -delta : 0),
  )
}
function reset() {
  fingers.clear()
  touches.clear()
  Object.assign(fit, originalFit())
  Object.assign(orbit, newOrbit())
  clearMarker()
  render()
}
function setScale(e: Event) {
  fit.scale = +(e.target as HTMLInputElement).value / 100
}
function turn() {
  fit.angle = ((fit.angle + 630) % 360) - 180
}
function lost(e: Event) {
  e.preventDefault()
  graphics.value = 'La vue 3D a été interrompue. Le gabarit et le PNG restent disponibles.'
}
function restored() {
  graphics.value = ''
  refresh()
}
watch(fit, () => {
  notice.value = ''
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      refresh()
    })
})
onMounted(async () => {
  try {
    const [sourceImage, model] = await Promise.all([loadImage(props.src), props.model || baseModel()])
    if (stopped) return
    img = sourceImage
    source.value = { width: img.naturalWidth, height: img.naturalHeight }
    geometry = model
    const info = unwrap(model)
    uv = info
    outside.value = info.outside
    guideSize = new ResizeObserver(() => {
      if (stopped || !map.value || !guide.value) return
      const width = map.value.clientWidth
      if (!width) return
      const scale = Math.min(3, window.devicePixelRatio || 1)
      guide.value.width = guide.value.height = Math.round(width * scale)
      drawGuide(guide.value, info.triangles, false, scale * 0.83)
    })
    guideSize.observe(map.value!)
    pixels().clearRect(0, 0, 192, 192)
    drawGuide(diagnostic, info.triangles, true)
    coverage = pixels().getImageData(0, 0, 192, 192).data
    try {
      const shape = fromBinary(geometry)
      shape.computeBoundingBox()
      const box = shape.boundingBox!,
        span = Math.max(...box.getSize(new T.Vector3()).toArray())
      if (!Number.isFinite(span) || span <= 0) throw Error()
      meshMap = makeTexture(map.value!)
      meshMap.generateMipmaps = false
      meshMap.minFilter = T.LinearFilter
      world = new T.Mesh(
        shape,
        new T.MeshStandardMaterial({
          map: meshMap,
          roughness: 0.82,
          metalness: 0,
          alphaTest: 0.1,
          side: T.DoubleSide,
        }),
      )
      world.position.copy(box.getCenter(new T.Vector3())).negate()
      group.add(world)
      lights(scene)
      scene.add(group)
      camera.position.z = span * 2.7
      camera.near = span * 0.005
      camera.far = Math.max(100, span * 6)
      renderer = new T.WebGLRenderer({ canvas: stage.value!, alpha: true, antialias: true })
      renderer.setSize(640, 640, false)
    } catch {
      graphics.value = 'Vue 3D indisponible sur cet appareil.'
    }
    refresh()
    measure()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => {
  stopped = true
  guideSize?.disconnect()
  clearTimeout(costTimer)
  cancelAnimationFrame(frame)
  disposeTree(scene)
  renderer?.dispose()
  diagnostic.width = diagnostic.height = 1
})
onDeactivated(() => emit('close'))
async function finish(action: 'guide' | 'save' | 'apply') {
  if (saving.value || loading.value || !img || !guide.value) return
  saving.value = true
  notice.value = ''
  try {
    if (action === 'guide') {
      if (!uv) return
      const template = document.createElement('canvas')
      template.width = template.height = size
      drawGuide(template, uv.triangles)
      const png = await asPng(template)
      if (!stopped) download(png, 'Rayro-gabarit-UV-1024.png')
      return
    }
    refresh()
    measure()
    const output = document.createElement('canvas')
    output.width = output.height = size
    paint(output, img, fit)
    const png = await asPng(output)
    if (stopped) return
    if (action === 'save') download(png, title.value + '-texture.png')
    else emit('apply', png)
  } catch (e) {
    notice.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Modal :title="hasTexture ? 'Ajuster la texture' : 'Gabarit du masque'" wide @close="emit('close')">
    <div class="stack tight fit-tool" :aria-busy="loading || saving">
      <div v-if="error" class="warn" role="alert">{{ error }}</div>
      <div class="row" v-if="loading"><LoaderCircle class="spin" />Lecture du modèle…</div>
      <div class="fit-views" v-show="!loading && !error">
        <section>
          <div class="row between caption">
            <span class="row"><Image />Texture</span><small>{{ source.width }} × {{ source.height }}</small>
          </div>
          <div class="flat plane">
            <canvas
              ref="map"
              width="640"
              height="640"
              class="art"
              :class="{ editable: hasTexture }"
              :tabindex="hasTexture ? 0 : -1"
              aria-label="Déplacer la texture. Les flèches déplacent le dessin d’un pixel."
              @pointerdown="start"
              @pointermove="drag"
              @pointerup="fingers.delete($event.pointerId)"
              @pointercancel="fingers.delete($event.pointerId)"
              @lostpointercapture="fingers.delete($event.pointerId)"
              @keydown="nudge"
            />
            <img v-if="reference" alt="" :src="textureUrl(template)" class="reference" />
            <canvas
              ref="guide"
              v-show="showGuide || !hasTexture"
              width="1024"
              height="1024"
              class="grid-guide"
              aria-hidden="true"
            />
            <i v-if="selected" :style="markerStyle(selected)" class="cross" />
          </div>
        </section>
        <section>
          <div class="row between caption">
            <span class="row"><Box />Masque 3D</span
            ><small v-if="selected" class="row"
              ><Crosshair />{{ Math.round(selected.x * size) }} · {{ Math.round(selected.y * size) }}</small
            >
          </div>
          <div class="plane solid">
            <canvas
              ref="stage"
              aria-label="Tourner le masque ou toucher un point pour le repérer sur la texture"
              @pointerdown="hold3d"
              @pointermove="rotate3d"
              @pointerup="release3d"
              @pointercancel="release3d"
              @lostpointercapture="release3d"
              @webglcontextlost="lost"
              @webglcontextrestored="restored"
            />
            <i v-if="marker" :style="markerStyle(marker)" class="cross" />
            <small v-if="graphics" class="graphics">{{ graphics }}</small>
          </div>
        </section>
      </div>
      <template v-if="!loading && !error">
        <small v-if="hasTexture"
          >Glisse le dessin à gauche ou pince pour le redimensionner. À droite, touche le masque pour repérer
          un point sur la texture.</small
        >
        <small v-else
          >Touche le masque pour retrouver un point sur le gabarit. Ajoute une texture dans l’atelier pour la
          déplacer et l’ajuster.</small
        >
        <div class="row wraprow switches">
          <button
            v-if="hasTexture"
            :aria-pressed="showGuide"
            :class="{ selected: showGuide }"
            @click="showGuide = !showGuide"
          >
            <Grid3X3 />Gabarit UV
          </button>
          <button
            v-if="hasTexture && !model && template"
            :aria-pressed="reference"
            :class="{ selected: reference }"
            @click="reference = !reference"
          >
            <Eye />Superposer le modèle
          </button>
          <button v-if="selected" @click="clearMarker"><Crosshair />Retirer le repère</button>
          <button class="plain" :disabled="saving" @click="finish('guide')"><Download />Gabarit PNG</button>
        </div>
        <template v-if="hasTexture">
          <div v-if="rectangular" class="row wraprow">
            <label for="aspect-choice">Image rectangulaire</label>
            <select id="aspect-choice" v-model="fit.shape">
              <option value="stretch">Étirer sur le masque</option>
              <option value="contain">Conserver le dessin entier</option>
              <option value="cover">Remplir le carré</option>
            </select>
          </div>
          <div class="sliders">
            <label
              >Échelle <output>{{ percent }} %</output
              ><input type="range" min="25" max="300" step="1" :value="percent" @input="setScale"
            /></label>
            <label
              >Rotation <output>{{ fit.angle }}°</output
              ><input type="range" min="-180" max="180" step="1" v-model.number="fit.angle"
            /></label>
          </div>
          <div class="row wraprow actions">
            <button :class="{ selected: fit.flip }" :aria-pressed="fit.flip" @click="fit.flip = !fit.flip">
              <FlipHorizontal2 />Miroir
            </button>
            <button @click="turn"><RotateCw />90°</button>
            <button @click="reset"><RotateCcw />Réinitialiser</button>
            <button class="plain" v-if="fit.x || fit.y" @click="move(fit, 0, 0)"><Move />Centrer</button>
          </div>
          <label class="row"
            ><input type="checkbox" v-model="fit.extend" /> Prolonger la couleur des bords</label
          >
          <small v-if="metrics && metrics.hidden > 0.001" :class="{ warn: metrics.hidden > 0.05 }">
            Environ {{ statistic(metrics.hidden) }} de la zone du masque est transparente. Vérifie le résultat
            sur le R6.
          </small>
          <small v-else-if="metrics && metrics.soft > 0.01"
            >Le dessin contient des zones translucides. Vérifie le rendu dans Roblox.</small
          >
        </template>
        <small v-if="outside" class="warn"
          >Des coordonnées UV sortent de l’image. Le gabarit montre seulement la partie à l’intérieur du
          carré.</small
        >
        <small v-if="notice" class="warn" role="alert">{{ notice }}</small>
        <small v-if="hasTexture"
          >PNG 1 024 × 1 024, sans les repères. L’application crée une nouvelle texture locale. Aucun envoi à
          Roblox ici.</small
        >
        <small v-else
          >Le gabarit est un PNG transparent de 1 024 × 1 024 pixels. Place-le au-dessus de ton dessin et
          masque ce calque avant l’export.</small
        >
        <div class="row submit-fit" v-if="hasTexture">
          <button class="grow" :disabled="saving" @click="finish('save')"><Download />PNG</button>
          <button class="primary grow" :disabled="saving || !changed || noPixels" @click="finish('apply')">
            <LoaderCircle v-if="saving" class="spin" /><Check v-else />Appliquer
          </button>
        </div>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.fit-tool {
  isolation: isolate;
}
.fit-views,
.sliders {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.caption {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.55;
}
.caption .row {
  gap: 6px;
}
.caption .row svg {
  color: var(--purple);
}
.plane {
  aspect-ratio: 1;
  overflow: hidden;
  position: relative;
  isolation: isolate;
  border-radius: 14px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.plane canvas,
.plane img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
}
.plane img,
.grid-guide,
.cross {
  pointer-events: none;
}
.editable {
  cursor: move;
}
.art:focus-visible {
  outline: 2px solid var(--purple);
  outline-offset: -3px;
}
.flat {
  background: conic-gradient(#e9ecf2 25%, #fff 0 50%, #e9ecf2 0 75%, #fff 0) 0 0/22px 22px;
}
.reference {
  opacity: 0.42;
}
.grid-guide {
  opacity: 0.72;
}
.solid {
  background: radial-gradient(ellipse at 42% 28%, #f2f4ff, #d6def3);
  cursor: grab;
}
.solid:active {
  cursor: grabbing;
}
.graphics {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 12px;
}
.cross {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 16px;
  height: 16px;
  border: 2px solid #fff;
  box-shadow:
    0 0 0 2px var(--purple),
    0 0 0 4px #fff5;
  border-radius: 50%;
  background: #6745ff55;
}
.fit-tool small {
  line-height: 1.45;
}
.fit-tool input[type='range'] {
  grid-column: 1/-1;
  width: 100%;
  height: 25px;
}
.sliders {
  background: var(--bg);
  border-radius: 14px;
  padding: 12px 14px;
}
.sliders label {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  gap: 6px;
}
.sliders output {
  font-variant-numeric: tabular-nums;
  color: var(--purple);
}
.fit-tool button {
  font-size: 13px;
}
.fit-tool select {
  max-width: 100%;
}
.switches,
.actions {
  gap: 6px;
}
.submit-fit {
  position: sticky;
  bottom: -1px;
  background: white;
  padding: 9px 0 6px;
  box-shadow: 0 -4px 8px #fff;
}
@media (min-width: 730px) and (max-height: 900px) {
  .fit-views {
    max-width: min(100%, 72dvh);
    width: 100%;
    margin-inline: auto;
  }
}
@media (max-width: 640px) {
  .fit-views,
  .sliders {
    gap: 9px;
  }
  .caption {
    font-size: 12px;
  }
  .caption .row {
    gap: 4px;
  }
  .caption small {
    font-size: 10px;
  }
  .caption small svg {
    display: none;
  }
  .caption svg {
    width: 13px;
  }
  .switches button,
  .actions button {
    font-size: 12px;
    padding: 6px 9px;
    min-height: 36px;
    gap: 5px;
  }
  .switches button svg,
  .actions button svg {
    width: 15px;
  }
  .sliders {
    gap: 16px;
    padding: 11px 12px;
  }
  .sliders label {
    font-size: 12px;
  }
  .fit-tool small {
    font-size: 12px;
  }
  .fit-tool .caption small {
    font-size: 10px;
  }
}
@media (max-width: 370px) {
  .caption svg {
    display: none;
  }
  .sliders {
    gap: 6px;
    padding: 10px 6px;
  }
}
</style>
