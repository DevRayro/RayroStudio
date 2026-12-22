<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { day } from '../shared/sales'
import type { Sale } from '../shared/model'
import { fmt } from './state'
const props = defineProps<{
  rows: Sale[]
  start: number
  end: number
  metric: 'net' | 'count' | 'buyers' | 'average'
  mini?: boolean
  compact?: boolean
  color?: string
}>()
const uid = 'g' + useId().replace(/\W/g, '')
const MS = 86400000
const active = ref<number | null>(null)
const data = computed(() => {
  const days = Math.max(1, Math.round((props.end - props.start) / MS))
  const step = days === 1 ? MS / 24 : days <= 93 ? MS : days <= 490 ? 7 * MS : 30 * MS
  const bins = Array.from({ length: Math.ceil((days * MS) / step) }, (_, i) => ({
    date: props.start + i * step,
    net: 0,
    count: 0,
    people: new Set<string>(),
  }))
  for (const s of props.rows) {
    const bin = bins[Math.floor((s.at - props.start) / step)]
    if (!bin || s.status === 'cancelled') continue
    bin.net += s.net
    bin.count++
    if (s.buyer) bin.people.add(s.buyer)
  }
  return bins.map((b) => ({
    ...b,
    value:
      props.metric === 'average'
        ? b.net / (b.count || 1)
        : props.metric === 'buyers'
          ? b.people.size
          : b[props.metric],
    label:
      step < MS
        ? new Date(b.date).getUTCHours() + ' h'
        : new Date(b.date).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' }),
  }))
})
const high = computed(() => {
  const value = Math.max(1, ...data.value.map((x) => x.value))
  const m = 10 ** Math.floor(Math.log10(value / 4))
  return Math.ceil(value / (4 * m)) * 4 * m
})
const coords = computed(() =>
  data.value.map((x, i) => ({
    x: (i / (data.value.length - 1)) * 800,
    y: 200 - (198 * x.value) / high.value,
  })),
)
const line = computed(() => {
  const pts = coords.value
  return pts
    .map((p, i) => {
      if (!i) return 'M' + p.x + ',' + p.y
      const a = pts[i - 1],
        w = (p.x - a.x) * 0.38
      return 'C' + (a.x + w) + ',' + a.y + ' ' + (p.x - w) + ',' + p.y + ' ' + p.x + ',' + p.y
    })
    .join(' ')
})
const labels = computed(() => {
  const len = props.compact ? 4 : 6
  return Array.from(
    { length: len },
    (_, i) => data.value[Math.round((i * (data.value.length - 1)) / (len - 1))]?.label,
  )
})
const hover = computed(() => (active.value === null ? undefined : data.value[active.value]))
function point(e: PointerEvent) {
  if (props.mini) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  active.value = Math.round(
    Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (data.value.length - 1),
  )
}
</script>
<template>
  <div class="curve" :class="{ mini, compact }" :style="{ '--line': color || '#6947f8' }">
    <div v-if="!mini" class="axis">
      <span v-for="i in [4, 3, 2, 1, 0]" :key="i">{{ fmt((i * high) / 4, 1) }}</span>
    </div>
    <div class="plot" @pointermove="point" @pointerdown="point" @pointerleave="active = null" @click.stop>
      <svg
        viewBox="0 0 800 200"
        preserveAspectRatio="none"
        role="img"
        :aria-label="'Évolution du ' + day(start) + ' au ' + day(end - 1)"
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
            stroke="#e4e6ee"
            stroke-dasharray="4 5"
            vector-effect="non-scaling-stroke"
          />
        </g>
        <path :d="line + ' L800,200 L0,200 Z'" :fill="'url(#' + uid + ')'" />
        <path
          :d="line"
          stroke="var(--line)"
          stroke-linejoin="round"
          :stroke-width="mini ? 1.6 : 2.6"
          fill="none"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <template v-if="hover && active !== null">
        <div class="hairline" :style="{ left: coords[active].x / 8 + '%' }">
          <i :style="{ top: coords[active].y / 2 + '%' }" />
        </div>
        <div class="tip" :style="{ left: 'clamp(64px,' + coords[active].x / 8 + '%,100% - 64px)' }">
          <span>{{ hover.label }} · UTC</span><strong>{{ fmt(hover.net) }} R$</strong>{{ hover.count }} ventes
          · {{ hover.people.size }} acheteurs
        </div>
      </template>
    </div>
    <div v-if="!mini" class="xlabel">
      <span v-for="(label, i) in labels" :key="i">{{ label }}</span>
    </div>
  </div>
</template>
<style scoped>
.curve {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: 210px auto;
  gap: 12px 14px;
  margin-top: 27px;
  font-size: 11px;
  color: #818496;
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
.plot svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.plot {
  position: relative;
  touch-action: pan-y;
}
.plot svg {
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
  border: 2px solid #fff;
  box-shadow: 0 0 0 4px #6545ee28;
  border-radius: 100%;
}
.tip {
  display: grid;
  position: absolute;
  bottom: 60%;
  transform: translateX(-50%);
  background: #202130;
  color: white;
  padding: 10px 12px;
  box-shadow: 0 5px 16px #26243a20;
  border-radius: 10px;
  width: max-content;
  pointer-events: none;
  font-size: 11px;
}
.tip strong {
  font-size: 15px;
}
.tip span {
  color: #cbc6ee;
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
