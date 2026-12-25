<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { CalendarRange, ArrowLeftRight, ChevronRight } from '@lucide/vue'
import { day } from '../shared/sales'
import type { Sale } from '../shared/model'
import { fmt } from './state'
import { dayMs, granularity, periods, series, type Grouping, type Measure, type Bin } from './series'

const props = defineProps<{
  rows: Sale[]
  start: number
  end: number
  metric: Measure
  mini?: boolean
  compact?: boolean
  color?: string
  through?: number
  previous?: Sale[]
  drill?: boolean
}>()
const emit = defineEmits<{ inspect: [interval: Bin] }>()
const uid = 'g' + useId().replace(/\W/g, '')
const active = ref<number | null>(null)
const mode = ref<Grouping>('auto')
const compare = ref(false)
const days = computed(() => (props.end - props.start) / dayMs)
const kind = computed(() => granularity(days.value, mode.value))
const units = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month' }
const choices = computed(() =>
  (['hour', 'day', 'week', 'month'] as const).filter((k) => granularity(days.value, k) === k),
)
const spans = computed(() => periods(props.start, props.end, mode.value, props.through ?? props.end))
const data = computed(() => series(props.rows, spans.value))
const before = computed(() =>
  props.previous && compare.value ? series(props.previous, spans.value, props.end - props.start) : [],
)
const meaningful = computed(() => data.value.filter((p) => !p.missing))
const isPartial = computed(() => meaningful.value.some((p) => p.partial))
const value = (n: number) =>
  fmt(n, props.metric === 'average' ? 1 : 0) +
  (props.metric === 'net' || props.metric === 'average'
    ? ' R$'
    : props.metric === 'buyers'
      ? ' buyers'
      : ' sales')
const date = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const startLabel = (stamp: number) => {
  if (kind.value === 'month') return month.format(stamp)
  if (kind.value !== 'hour') return date.format(stamp)
  const hour = new Date(stamp).getUTCHours() + ' h'
  return days.value > 1 ? date.format(stamp) + ' ' + hour : hour
}
function fullLabel(bin: Bin) {
  const final = Math.max(bin.start, bin.end - 1)
  if (kind.value === 'hour') return date.format(bin.start) + ' · ' + new Date(bin.start).getUTCHours() + ' h'
  if (day(bin.start) === day(final)) return date.format(bin.start)
  return date.format(bin.start) + ' – ' + date.format(final)
}
const high = computed(() => {
  const max = Math.max(
    1,
    ...data.value.map((x) => x[props.metric]),
    ...before.value.map((x) => x[props.metric]),
  )
  const m = 10 ** Math.floor(Math.log10(max / 4))
  return Math.ceil(max / (4 * m)) * 4 * m
})
function points(bins: Bin[]) {
  return bins
    .map((x, i) => ({
      x: bins.length === 1 ? 400 : (i / (bins.length - 1)) * 800,
      y: 200 - (198 * x[props.metric]) / high.value,
      partial: x.partial,
      missing: x.missing,
    }))
    .filter((p) => !p.missing)
}
const coords = computed(() => points(data.value))
function path(pts: ReturnType<typeof points>, mode: 'all' | 'observed' | 'partial' = 'all') {
  if (!pts.length) return ''
  if (pts.length === 1) {
    const show = mode === 'all' || pts[0].partial === (mode === 'partial')
    return show ? 'M0,' + pts[0].y + ' H' + pts[0].x : ''
  }
  let drawing = false
  return pts
    .map((p, i) => {
      if (!i) return ''
      const a = pts[i - 1]
      if (mode !== 'all' && (a.partial || p.partial) !== (mode === 'partial')) {
        drawing = false
        return ''
      }
      const w = (p.x - a.x) * 0.38
      const prefix = drawing ? '' : 'M' + a.x + ',' + a.y
      drawing = true
      return prefix + ' C' + (a.x + w) + ',' + a.y + ' ' + (p.x - w) + ',' + p.y + ' ' + p.x + ',' + p.y
    })
    .join(' ')
}
const line = computed(() => path(coords.value, 'observed'))
const previousLine = computed(() => path(points(before.value)))
const partialLine = computed(() => path(coords.value, 'partial'))
const fill = computed(() => {
  const last = coords.value.at(-1)
  return last ? path(coords.value) + ' L' + last.x + ',200 L0,200 Z' : ''
})
const labels = computed(() => {
  const count = data.value.length
  const n = Math.min(count, props.compact || (kind.value === 'hour' && days.value > 1) ? 4 : 6)
  return Array.from({ length: n }, (_, i) => {
    const idx = Math.round((i * (count - 1)) / Math.max(1, n - 1))
    return startLabel(data.value[idx].start)
  })
})
const hover = computed(() => (active.value === null ? undefined : data.value[active.value]))
const comparison = computed(() => (active.value === null ? undefined : before.value[active.value]))
const selected = computed(() => (active.value === null ? undefined : coords.value[active.value]))
let keyboardAt = 0
const focusTitle = computed(() =>
  hover.value
    ? fullLabel(hover.value) + ' · ' + value(hover.value[props.metric])
    : 'Developments in ' + day(props.start) + ' au ' + day(props.end - 1),
)
function point(e: PointerEvent) {
  if (e.type === 'pointermove' && performance.now() - keyboardAt < 250) return
  if (props.mini || !coords.value.length) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  active.value = Math.min(
    coords.value.length - 1,
    Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (data.value.length - 1)),
  )
}
function inspect() {
  if (hover.value && props.drill) emit('inspect', hover.value)
}
function navigate(e: KeyboardEvent) {
  if (props.mini || !coords.value.length) return
  const i = active.value ?? coords.value.length - 1
  if (e.key === 'ArrowLeft') active.value = Math.max(0, i - 1)
  else if (e.key === 'ArrowRight') active.value = Math.min(coords.value.length - 1, i + 1)
  else if (e.key === 'Home') active.value = 0
  else if (e.key === 'End') active.value = coords.value.length - 1
  else if (e.key === 'Escape') active.value = null
  else if (e.key === 'Enter' || e.key === ' ') inspect()
  else return
  keyboardAt = performance.now()
  e.preventDefault()
}
watch([spans, () => props.metric], () => (active.value = null))
watch(days, () => {
  if (mode.value !== 'auto' && kind.value !== mode.value) mode.value = 'auto'
})
watch(
  () => props.previous,
  (v) => {
    if (!v) compare.value = false
  },
)
</script>
<template>
  <div v-if="!mini" class="curvebar">
    <label class="periodPicker">
      <CalendarRange />
      <select aria-label="Grouping the curve by" v-model="mode">
        <option value="auto">Auto · {{ units[granularity(days)] }}</option>
        <option v-for="k in choices" :key="k" :value="k">{{ units[k] }}</option>
      </select>
    </label>
    <button v-if="previous" type="button" class="compare" :aria-pressed="compare" @click="compare = !compare">
      <ArrowLeftRight />{{ compare ? 'Prec. period' : 'Compare' }}
    </button>
    <small v-if="isPartial" class="partialNote"><i />Partial period</small>
  </div>
  <div class="curve" :class="{ mini, compact }" :style="{ '--line': color || '#6947f8' }">
    <div v-if="!mini" class="axis">
      <span v-for="i in [4, 3, 2, 1, 0]" :key="i">{{ fmt((i * high) / 4, 1) }}</span>
    </div>
    <div
      class="plot"
      :tabindex="mini ? undefined : 0"
      :role="mini ? undefined : 'slider'"
      :aria-label="mini ? undefined : 'Browse the Curve'"
      :aria-valuemin="mini ? undefined : 1"
      :aria-valuemax="mini ? undefined : Math.max(1, coords.length)"
      :aria-valuenow="mini ? undefined : (active ?? Math.max(0, coords.length - 1)) + 1"
      :aria-valuetext="mini ? undefined : focusTitle"
      @focus="
        (e) => {
          if ((e.target as HTMLElement).matches(':focus-visible') && active === null && coords.length)
            active = coords.length - 1
        }
      "
      @blur="active = null"
      @keydown="navigate"
      @pointermove="point"
      @pointerdown="point"
      @pointerleave="
        (e) => {
          if (e.pointerType === 'mouse') active = null
        }
      "
      @click.stop="inspect"
    >
      <svg
        viewBox="0 0 800 200"
        preserveAspectRatio="none"
        role="img"
        :aria-label="'Developments in ' + day(start) + ' au ' + day(end - 1)"
      >
        <defs>
          <linearGradient :id="uid" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stop-color="var(--line)" :stop-opacity="mini ? 0.17 : 0.21" />
            <stop offset="1" stop-color="var(--line)" stop-opacity=".01" />
          </linearGradient>
        </defs>
        <g v-if="!mini">
          <path
            v-for="y in [0, 50, 100, 150, 200]"
            :key="y"
            :d="'M0,' + y + 'H800'"
            stroke="#343441"
            stroke-dasharray="4 5"
            vector-effect="non-scaling-stroke"
          />
        </g>
        <path v-if="fill" :d="fill" :fill="'url(#' + uid + ')'" />
        <path
          v-if="previousLine"
          :d="previousLine"
          stroke="#8c93a8"
          stroke-dasharray="4 5"
          stroke-width="1.8"
          fill="none"
          vector-effect="non-scaling-stroke"
        />
        <path
          v-if="line"
          :d="line"
          stroke="var(--line)"
          stroke-linejoin="round"
          :stroke-width="mini ? 1.6 : 2.6"
          fill="none"
          vector-effect="non-scaling-stroke"
        />
        <path
          v-if="partialLine"
          :d="partialLine"
          stroke="var(--line)"
          stroke-linejoin="round"
          :stroke-dasharray="mini ? '2 2' : '4 4'"
          :stroke-width="mini ? 1.3 : 2.2"
          fill="none"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <template v-if="!mini">
        <template v-for="(pt, i) in coords" :key="i">
          <span
            v-if="pt.partial || coords.length === 1"
            class="endDot"
            :style="{ left: pt.x / 8 + '%', top: pt.y / 2 + '%' }"
          />
        </template>
      </template>
      <template v-if="hover && selected">
        <div class="hairline" :style="{ left: selected.x / 8 + '%' }">
          <i :style="{ top: selected.y / 2 + '%' }" />
        </div>
        <div class="tip" :style="{ left: 'clamp(86px,' + selected.x / 8 + '%,100% - 86px)' }">
          <span>{{ fullLabel(hover) }} · UTC</span>
          <strong>{{ value(hover[metric]) }}</strong>
          <span v-if="comparison">Prev. {{ value(comparison[metric]) }}</span>
          <span v-if="metric !== 'net'">{{ fmt(hover.net) }} Net R$</span>
          <span v-else>{{ fmt(hover.count) }} sales · {{ fmt(hover.buyers) }} buyers</span>
          <span v-if="hover.partial" class="hint">Partial period</span>
          <span v-if="drill" class="hint">View details <ChevronRight /></span>
        </div>
      </template>
    </div>
    <div v-if="!mini" class="xlabel">
      <span v-for="(label, i) in labels" :key="i">{{ label }}</span>
    </div>
  </div>
</template>
<style scoped>
.curvebar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-top: 12px;
}
.periodPicker {
  position: relative;
  display: flex;
  align-items: center;
  margin: 0;
}
.periodPicker svg {
  pointer-events: none;
  position: absolute;
  left: 8px;
  top: 8px;
}
.curvebar svg {
  width: 14px;
  height: 14px;
}
.curvebar select,
.curvebar button {
  min-height: 30px;
  font-size: 12px;
  line-height: 1.2;
  padding: 5px 8px;
  gap: 5px;
  border-radius: 8px;
  font-weight: 600;
  box-shadow: none;
  background-color: var(--surface);
  width: auto;
  cursor: pointer;
}
.curvebar select {
  padding-left: 27px;
  padding-right: 24px;
}
.curvebar button[aria-pressed='true'] {
  color: var(--purple);
  background: var(--raised);
  border-color: #54487c;
}
.partialNote {
  margin-left: auto;
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 11px;
}
.partialNote i {
  border-top: 2px dashed #515368;
  width: 19px;
}
.endDot {
  display: block;
  position: absolute;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  width: 9px;
  height: 9px;
  background: var(--surface);
  border: 2px solid var(--line);
  pointer-events: none;
}
.tip .hint {
  display: flex;
  align-items: center;
  gap: 3px;
  color: var(--gold);
}
.tip svg {
  width: 12px;
  height: 12px;
}
.curve:not(.mini) .plot {
  cursor: crosshair;
}
.plot:focus-visible {
  outline: 1.5px solid #54487c;
  outline-offset: 4px;
  border-radius: 3px;
}

.curve {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: 210px auto;
  gap: 12px 14px;
  margin-top: 22px;
  font-size: 11px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.curve.compact {
  grid-template-rows: 160px auto;
}
.curve.mini {
  display: block;
  width: 90px;
  height: 40px;
  margin: 0;
  pointer-events: none;
}
.axis,
.xlabel {
  display: flex;
  justify-content: space-between;
}
.axis {
  flex-direction: column;
  align-items: flex-end;
  margin: -7px 0;
}
.xlabel {
  grid-column: 2;
}
.plot,
.plot > svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.plot {
  position: relative;
  touch-action: pan-y;
}
.plot > svg {
  display: block;
}
.hairline {
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px dashed var(--line);
  pointer-events: none;
}
.hairline i {
  position: absolute;
  transform: translate(-55%, -50%);
  background: var(--line);
  width: 12px;
  height: 12px;
  border: 2px solid var(--border);
  box-shadow: 0 0 0 4px #00000033;
  border-radius: 100%;
}
.tip {
  display: grid;
  position: absolute;
  bottom: 60%;
  transform: translateX(-50%);
  background: #202130;
  color: #ffffff;
  padding: 10px 12px;
  box-shadow: 0 5px 16px #00000033;
  border-radius: 10px;
  width: max-content;
  max-width: min(178px, 100%);
  z-index: 3;
  pointer-events: none;
  font-size: 11px;
}
.tip strong {
  font-size: 15px;
}
.tip span {
  color: var(--purple);
}
@media (max-width: 760px) {
  .curve {
    grid-template-rows: 150px auto;
    gap: 10px;
  }
  .curve.mini {
    width: 58px;
    height: 28px;
  }
  .xlabel span:nth-child(2n + 2):not(:last-child) {
    display: none;
  }
  .curve.compact .xlabel span {
    display: inline;
  }
}
</style>
