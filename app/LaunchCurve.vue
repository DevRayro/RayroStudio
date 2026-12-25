<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fmt } from './state'
import type { Metric } from '../shared/launch'

const props = defineProps<{
  metric: Metric
  ticks: number
  step: number
  main: number[]
  compare: number[]
  label: string
}>()
const stepNo = ref<number>()
const max = computed(() => Math.max(props.main.length, props.compare.length) - 1)
const focus = computed(() => Math.max(0, Math.min(max.value, stepNo.value ?? max.value)))
watch(
  () => [props.main, props.compare],
  () => (stepNo.value = undefined),
)
const high = computed(() => Math.max(1, ...props.main, ...props.compare))
const low = computed(() => Math.min(0, ...props.main, ...props.compare))
const unit = (n: number | undefined) =>
  n === undefined ? '—' : fmt(n, 1) + (props.metric === 'net' ? ' R$' : '')
function age(index: number) {
  const hours = (index * props.step) / 3600000
  if (hours === 0) return 'Start'
  if (hours <= 24) return hours + ' h'
  const extra = hours % 24
  return Math.floor(hours / 24) + ' j' + (extra ? ' ' + extra + ' h' : '')
}
const x = (i: number) => (i * 400) / props.ticks
const y = (n: number) => 136 - ((n - low.value) * 128) / (high.value - low.value)
const path = (list: number[]) => list.map((n, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(n)).join(' ')
function mark(e: PointerEvent) {
  if (e.type === 'pointermove' && e.pointerType !== 'mouse' && !e.buttons) return
  const b = (e.currentTarget as HTMLElement).getBoundingClientRect()
  stepNo.value = Math.max(0, Math.min(max.value, Math.round(((e.clientX - b.left) * props.ticks) / b.width)))
}
const spoken = computed(() =>
  [age(focus.value), unit(props.main[focus.value]), props.label, unit(props.compare[focus.value])].join(
    ' · ',
  ),
)
function key(e: KeyboardEvent) {
  const i = focus.value
  const to = (
    {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowDown: i - 1,
      Home: 0,
      End: max.value,
    } as Record<string, number>
  )[e.key]
  if (to === undefined) return
  e.preventDefault()
  stepNo.value = Math.max(0, Math.min(max.value, to))
}
</script>
<template>
  <div class="trend">
    <div class="leg">
      <strong>{{ age(focus) }}</strong>
      <b class="focus">{{ unit(main[focus]) }}</b>
      <b v-if="compare.length" class="peer" :title="label">{{ unit(compare[focus]) }}</b>
    </div>
    <div class="canvas">
      <div class="axis">
        <span>{{ fmt(high, 1) }}</span><span>{{ fmt(low, 1) }}</span>
      </div>
      <div
        class="graph"
        tabindex="0"
        role="slider"
        aria-label="Age of object"
        :aria-valuemin="0"
        :aria-valuemax="max"
        :aria-valuenow="focus"
        :aria-valuetext="spoken"
        @keydown="key"
        @pointerdown="mark"
        @pointermove="mark"
      >
        <svg viewBox="0 0 400 144" preserveAspectRatio="none" aria-hidden="true">
          <path v-for="i in [8, 40, 72, 104, 136]" :key="i" :d="'M0 ' + i + 'H400'" stroke="#343441" />
          <path v-if="low < 0" :d="'M0 ' + y(0) + 'H400'" stroke="#b1b7c8" />
          <path
            v-if="main.length > 1"
            :d="path(main) + ' L' + x(main.length - 1) + ' 136 H0Z'"
            fill="#6746ed0d"
          />
          <path
            v-if="compare.length"
            :d="path(compare)"
            class="line"
            stroke="#65ddb1"
            stroke-dasharray="4.5 4.5"
          />
          <path :d="path(main)" class="line" stroke="#a991ff" />
          <path :d="'M' + x(focus) + ' 0 V144'" stroke="#a9aec3" stroke-dasharray="2 2" />
        </svg>
        <span
          class="dot b"
          v-if="compare[focus] !== undefined"
          :style="{ left: x(focus) / 4 + '%', top: y(compare[focus]) / 1.44 + '%' }"
        ></span>
        <span
          class="dot"
          v-if="main[focus] !== undefined"
          :style="{ left: x(focus) / 4 + '%', top: y(main[focus]) / 1.44 + '%' }"
        ></span>
        <div class="dates">
          <span>{{ age(0) }}</span><span>{{ age(Math.round(ticks / 2)) }}</span
          ><span>{{ age(ticks) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.trend {
  font-variant-numeric: tabular-nums;
  font-size: 12px;
}
.leg {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 0 8px;
}
.focus {
  color: var(--purple);
}
.peer {
  color: var(--green);
}
.leg b {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 14px;
}
.leg b::before {
  content: '';
  width: 14px;
  border-top: 3px solid currentColor;
}
.leg .peer::before {
  border-top-style: dashed;
}
.canvas {
  display: flex;
  gap: 9px;
  padding: 0 6px 21px 0;
  color: var(--muted);
}
.axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 144px;
  font-size: 11px;
}
.graph {
  flex: 1;
  height: 144px;
  position: relative;
  cursor: crosshair;
  touch-action: pan-y;
  user-select: none;
  min-width: 0;
}
svg {
  display: block;
  width: 100%;
  height: 144px;
  overflow: visible;
}
.line {
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
  fill: none;
}
.dot {
  position: absolute;
  background: var(--accent);
  width: 10px;
  height: 10px;
  border: 2px solid var(--border);
  box-shadow: 0 0 0 1px var(--purple);
  border-radius: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.dot.b {
  background: #0c9070;
  box-shadow: 0 0 0 1px #0c9070;
}
.dates {
  display: flex;
  justify-content: space-between;
  margin-top: 3px;
  font-size: 11px;
}
</style>
