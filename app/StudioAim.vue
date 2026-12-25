<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { pointerLens, remotePoint, moveAim, type AimTarget } from './studioGesture'

const props = defineProps<{ image: HTMLImageElement; screen: HTMLElement; source: string; context: string }>()
const target = defineModel<AimTarget>()
const surface = ref<HTMLElement>()
const lens = ref<ReturnType<typeof pointerLens>>()
const spot = ref<{ x: number; y: number }>()
let finger: number | undefined
let fine: { point: { x: number; y: number }; glass: NonNullable<typeof lens.value> } | undefined
let size: ResizeObserver | undefined
const pixel = (n: number) => n + 'px'
function reset() {
  target.value = undefined
  lens.value = undefined
  spot.value = undefined
  finger = undefined
  fine = undefined
}
function start(event: PointerEvent) {
  if (event.button !== 0 || !surface.value) return
  if (!event.isPrimary || finger !== undefined) {
    reset()
    return
  }
  fine =
    lens.value && spot.value && (event.target as Element).closest('.loupe')
      ? { point: spot.value, glass: lens.value }
      : undefined
  finger = event.pointerId
  target.value = undefined
  try {
    surface.value.setPointerCapture(finger)
  } catch {
    reset()
    return
  }
  move(event)
}
function move(event: PointerEvent) {
  if (event.pointerId !== finger || !surface.value) return
  const dom = props.image
  const image = dom.getBoundingClientRect()
  const scene = surface.value.getBoundingClientRect()
  const p = { x: event.clientX, y: event.clientY }
  const point = fine
    ? moveAim(fine.point, fine.glass, p)
    : remotePoint(image, dom.naturalWidth, dom.naturalHeight, p)
  spot.value = point
  lens.value = point ? pointerLens(scene, image, dom.naturalWidth, dom.naturalHeight, point) : undefined
}
function pick(event: PointerEvent) {
  if (event.pointerId !== finger) return
  move(event)
  finger = undefined
  fine = undefined
  target.value = lens.value && spot.value ? { ...spot.value, context: props.context } : undefined
}
watch(() => props.context, reset)
watch(target, (v) => {
  if (!v && finger === undefined) reset()
})
onMounted(() => {
  size = new ResizeObserver(() => reset())
  size.observe(surface.value!)
  size.observe(props.image)
  window.addEventListener('blur', reset)
  props.screen.addEventListener('scroll', reset)
})
onBeforeUnmount(() => {
  size?.disconnect()
  window.removeEventListener('blur', reset)
  props.screen.removeEventListener('scroll', reset)
  reset()
})
</script>
<template>
  <div
    class="precision"
    aria-label="Select the point to click"
    ref="surface"
    @pointerdown.prevent="start"
    @pointermove.prevent="move"
    @pointerup.prevent="pick"
    @pointercancel="reset"
    @wheel.prevent
    @contextmenu.prevent
  >
    <template v-if="lens && spot">
      <div aria-hidden="true" class="dot" :style="{ left: pixel(lens.px), top: pixel(lens.py) }" />
      <div
        class="loupe"
        aria-hidden="true"
        :style="{
          top: pixel(lens.top),
          left: pixel(lens.left),
          width: pixel(lens.w),
          height: pixel(lens.h),
          backgroundImage: 'url(' + source + ')',
          backgroundSize:
            pixel(lens.scale * image.naturalWidth) + ' ' + pixel(lens.scale * image.naturalHeight),
          backgroundPosition:
            pixel(lens.w / 2 - (spot.x + 0.5) * lens.scale) +
            ' ' +
            pixel(lens.h / 2 - (spot.y + 0.5) * lens.scale),
        }"
      >
        <i></i>
      </div>
    </template>
  </div>
</template>
<style scoped>
.precision {
  position: absolute;
  inset: 0;
  z-index: 2;
  touch-action: none;
  cursor: crosshair;
  overflow: hidden;
  user-select: none;
  -webkit-touch-callout: none;
}
.dot,
.loupe i {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 26px;
  height: 26px;
  box-shadow:
    0 0 0 1.5px #221848,
    inset 0 0 0 1.5px #221848,
    0 4px 12px #00000033;
  border-radius: 50%;
  border: 2px solid var(--border);
  pointer-events: none;
}
.dot:after,
.loupe i:after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: #6841ff;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  box-shadow:
    0 0 0 2px var(--border),
    0 0 0 3px #211544;
}
.loupe {
  position: absolute;
  background-repeat: no-repeat;
  background-color: #20212a;
  box-shadow:
    0 0 0 2px var(--border),
    0 0 0 4px #6143f2,
    0 8px 20px #00000033;
  border-radius: 16px;
  cursor: crosshair;
}
.loupe i {
  top: 50%;
  left: 50%;
  width: 36px;
  height: 36px;
}
.loupe i:after {
  width: 3px;
  height: 3px;
  box-shadow:
    0 0 0 1.5px var(--border),
    0 0 0 2.5px #211544;
}
</style>
