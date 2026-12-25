<script setup lang="ts">
import { computed, ref, onBeforeUnmount, watch } from 'vue'
import HexField from './HexField.vue'
import { ImagePlus, Trash2, RotateCcw, Copy, LoaderCircle } from '@lucide/vue'
import { file, fileUrl, notify, profile } from './state'
import { backdropPng } from './mesh'
import { size, type Clip, type Format } from './film'
import { backdropFrame, unit, placeBackdrop } from '../shared/backdrop'
const props = defineProps<{ clip: Clip; format: Format; multiple: boolean }>()
const group = profile.value.id
const emit = defineEmits<{ mark: []; batch: []; pause: [] }>()
const b = computed(() => props.clip.backdrop)
const stock = { x: 0.5, y: 0.5, scale: 1, shade: 0 }
const dims = ref<[number, number]>()
const saving = ref(false)
const loaded = ref(false)
const failed = ref(false)
let revision = 0
let drag: { id: number; x: number; y: number; left: number; top: number } | undefined
const cursor = computed(() => {
  const frame = b.value
  if (!frame || !dims.value) return undefined
  const [iw, ih] = dims.value
  const [w, h] = size(props.format, 1080)
  const box = backdropFrame(iw, ih, w, h, frame)
  return { x: box.x / iw, y: box.y / ih, w: box.width / iw, h: box.height / ih }
})
function stop() {
  revision++
  saving.value = false
  drag = undefined
}
watch(() => props.clip, stop)
watch(
  () => b.value?.file,
  () => {
    loaded.value = false
    failed.value = false
    dims.value = undefined
    drag = undefined
  },
)
onBeforeUnmount(stop)
function commit(change: () => void) {
  emit('pause')
  emit('mark')
  change()
  emit('mark')
}
async function pick(input: HTMLInputElement) {
  const photo = input.files?.[0]
  input.value = ''
  if (!photo || saving.value) return
  const token = ++revision
  emit('pause')
  saving.value = true
  try {
    const png = await backdropPng(photo)
    if (token !== revision) return
    const id = await file(png, 'backdrop', group)
    if (token !== revision) return
    commit(() => {
      props.clip.backdrop = { ...stock, file: id, name: photo.name.slice(0, 160) }
    })
  } catch (e) {
    if (token === revision) notify(e)
  } finally {
    if (token === revision) saving.value = false
  }
}
function load(image: HTMLImageElement) {
  dims.value = [image.naturalWidth, image.naturalHeight]
  loaded.value = true
}
function move(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id || !b.value || !cursor.value) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const { w, h } = cursor.value
  if (w < 0.999999) b.value.x = unit(drag.left + (e.clientX - drag.x) / r.width / (1 - w))
  if (h < 0.999999) b.value.y = unit(drag.top + (e.clientY - drag.y) / r.height / (1 - h))
}
function start(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0 || !b.value || !cursor.value) return
  emit('pause')
  emit('mark')
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture(e.pointerId)
  const r = target.getBoundingClientRect()
  const { x, y, w, h } = cursor.value
  const px = (e.clientX - r.left) / r.width,
    py = (e.clientY - r.top) / r.height
  if (px < x || px > x + w || py < y || py > y + h) {
    b.value.x = placeBackdrop(px, w)
    b.value.y = placeBackdrop(py, h)
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: b.value.x, top: b.value.y }
}
function end(e: PointerEvent) {
  if (e.pointerId === drag?.id) {
    drag = undefined
    emit('mark')
  }
}
function nudge(e: KeyboardEvent) {
  const a = b.value
  if (!a || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  emit('pause')
  const d = e.shiftKey ? 0.1 : 0.025
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') a.x = unit(a.x + (e.key === 'ArrowLeft' ? -d : d))
  else a.y = unit(a.y + (e.key === 'ArrowUp' ? -d : d))
}
</script>
<template>
  <div class="stack decor">
    <div v-if="!b" class="row">
      <label class="grow"
        >Background<select v-model="clip.back">
          <option value="gradient">Studio gradient</option>
          <option value="solid">Solid</option>
          <option value="grid">Grid</option>
        </select></label
      >
    </div>
    <div v-if="!b" class="row between">
      <b>Color</b
      ><HexField label="Backdrop" :value="clip.bg" @change="(value) => commit(() => (clip.bg = value))" />
    </div>
    <template v-else>
      <div class="row between">
        <strong>Background image</strong>
        <button class="plain" :disabled="saving" @click="commit(() => delete clip.backdrop)">
          <Trash2 />Remove the background
        </button>
      </div>
      <div class="photo">
        <div
          class="source"
          role="group"
          tabindex="0"
          aria-label="Visible backdrop area. Adjust with the arrow keys."
          @pointerdown="start"
          @pointermove="move"
          @lostpointercapture="end"
          @pointerup="end"
          @pointercancel="end"
          @keydown="nudge"
        >
          <img
            :key="b.file"
            :src="fileUrl(b.file)"
            :alt="b.name"
            draggable="false"
            @load="load($event.target as HTMLImageElement)"
            @error="failed = true"
          />
          <div
            v-if="cursor"
            class="area"
            :style="{
              left: 100 * cursor.x + '%',
              top: 100 * cursor.y + '%',
              width: 100 * cursor.w + '%',
              height: 100 * cursor.h + '%',
            }"
          ></div>
        </div>
      </div>
      <small v-if="failed" class="warn">Photo inaccessible. Retry or remove the background.</small>
      <small v-else-if="loaded">Move the frame on the photo to select the visible area.</small>
      <label
        >Zoom in the background · {{ b.scale.toFixed(2) }}×<input
          type="range"
          min="1"
          max="3"
          step=".01"
          v-model.number="b.scale"
          @input="emit('pause')"
      /></label>
      <label
        >Darkening · {{ Math.round(b.shade * 100) }} %<input
          type="range"
          min="0"
          max=".8"
          step=".01"
          v-model.number="b.shade"
          @input="emit('pause')"
      /></label>
      <div class="row">
        <button @click="commit(() => Object.assign(clip.backdrop!, stock))">
          <RotateCcw />Reset Background
        </button>
        <label class="tone">Under image<input type="color" v-model="clip.bg" /></label>
      </div>
    </template>
    <label class="drop photo-input">
      <LoaderCircle v-if="saving" class="spin" /><ImagePlus v-else />
      {{ saving ? 'Import photo…' : b ? 'Change Photo' : 'Add Background Photo' }}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        :disabled="saving"
        @change="pick($event.target as HTMLInputElement)"
      />
    </label>
    <button v-if="multiple" class="copy" :disabled="saving" @click="emit('batch')">
      <Copy />Apply this background to outfits
    </button>
  </div>
</template>
<style scoped>
.decor {
  min-width: 0;
  gap: 12px;
}
.decor button,
.photo-input {
  font-size: 12px;
  padding: 10px 8px;
  gap: 6px;
  justify-content: center;
}
.decor .plain {
  padding: 5px;
  font-weight: 600;
}
.photo-input {
  flex-direction: row;
}
.decor svg.lucide {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.photo {
  min-width: 0;
  background: var(--raised);
  padding: 8px;
  display: grid;
  place-items: center;
  border-radius: 12px;
}
.source {
  display: block;
  width: fit-content;
  max-width: 100%;
  position: relative;
  touch-action: none;
  user-select: none;
  cursor: crosshair;
  overflow: hidden;
  border-radius: 4px;
}
.source:focus-visible {
  outline: 2px solid var(--purple);
  outline-offset: 3px;
}
.source:active {
  cursor: grabbing;
}
.source img {
  display: block;
  max-height: 150px;
  max-width: 100%;
  height: auto;
  width: auto;
  pointer-events: none;
}
.area {
  position: absolute;
  box-shadow:
    0 0 0 2000px #00000033,
    inset 0 0 0 2px var(--border),
    inset 0 0 0 3px #00000033;
  cursor: grab;
}
.area:active {
  cursor: grabbing;
}
.tone {
  font-size: 11px;
  margin-left: auto;
}
.tone input {
  width: 100%;
  height: 28px;
}
.copy {
  color: var(--purple);
}
</style>
