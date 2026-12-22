<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { ChevronRight, TrendingUp } from '@lucide/vue'
import type { Sale } from '../shared/model'
import { fmt } from './state'
import {
  hourly,
  peakHour,
  hourTitle,
  moveHour,
  week,
  zoneName,
  type HourCell,
  type HourMeasure,
  type HourSlot,
} from './hours'

const props = defineProps<{ rows: Sale[]; active?: HourSlot }>()
const emit = defineEmits<{ inspect: [s: HourSlot]; clear: [] }>()
const grid = ref<HTMLElement>()
const metric = ref<HourMeasure>('count')
const local = ref(props.active?.local ?? false)
const timezone = zoneName()
const cells = computed(() => hourly(props.rows, local.value))
const peak = computed(() => peakHour(cells.value, metric.value))
const extent = computed(() => Math.max(...cells.value.map((c) => Math.abs(c[metric.value])), 1))
const cursor = ref(0)
const current = computed(() => cells.value[cursor.value])
const columns = ref(8)
const first = computed(() => Math.floor((cursor.value % 24) / columns.value) * columns.value)
const lines = computed(() =>
  week.map((_, i) => cells.value.slice(24 * i + first.value, 24 * i + first.value + columns.value)),
)
const labels = [
  { id: 'count', name: 'Ventes' },
  { id: 'net', name: 'Revenus nets' },
  { id: 'buyers', name: 'Acheteurs uniques' },
] as const
const ink = { count: '96,68,237', buyers: '38,103,206', net: '4,148,121' }
watch(
  peak,
  (p) => {
    cursor.value = props.active?.local === local.value ? props.active.index : (p?.index ?? 0)
  },
  { immediate: true },
)
function slide(h: number) {
  const p = peak.value
  cursor.value =
    p && p.index % 24 >= h && p.index % 24 < h + columns.value
      ? p.index
      : Math.floor(cursor.value / 24) * 24 + h
}
function color(c: HourCell) {
  const v = c[metric.value]
  return !v
    ? '#f0f1f6'
    : 'rgba(' +
        (v < 0 ? '197,64,69' : ink[metric.value]) +
        ',' +
        (0.1 + (0.9 * Math.abs(v)) / extent.value) +
        ')'
}
function label(c: HourCell) {
  return (
    hourTitle(c.index) +
    ' · ' +
    fmt(c.count) +
    (c.count === 1 ? ' vente' : ' ventes') +
    ' · ' +
    fmt(c.net) +
    ' R$ · ' +
    fmt(c.buyers) +
    (c.buyers === 1 ? ' acheteur' : ' acheteurs')
  )
}
async function navigate(index: number, event: KeyboardEvent) {
  const next = moveHour(index, event.key)
  if (next === undefined) return
  event.preventDefault()
  cursor.value = next
  await nextTick()
  grid.value?.querySelector<HTMLButtonElement>('[data-cell="' + next + '"]')?.focus({ preventScroll: true })
}
function inspect(c: HourCell) {
  cursor.value = c.index
  emit('inspect', { index: c.index, local: local.value })
}
let observer: ResizeObserver
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width
    columns.value = width >= 697 ? 24 : width >= 399 ? 12 : 8
  })
  if (grid.value) observer.observe(grid.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section class="card pad hours">
    <div class="row between wraprow topLine">
      <h2>Ventes par heure</h2>
      <button v-if="peak" class="tag peak" @click="inspect(peak)" :title="label(peak)">
        <TrendingUp /> Pic · {{ week[Math.floor(peak.index / 24)].slice(0, 3) }} {{ peak.index % 24 }} h
      </button>
    </div>
    <div class="row between wraprow controls">
      <select aria-label="Indicateur horaire" v-model="metric">
        <option v-for="m in labels" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
      <div class="tabs" role="group" aria-label="Fuseau horaire">
        <button :class="{ active: !local }" :aria-pressed="!local" @click="local = false">UTC</button>
        <button :class="{ active: local }" :aria-pressed="local" :title="timezone" @click="local = true">
          Heure locale
        </button>
      </div>
    </div>
    <div v-if="columns < 24" class="tabs slices" role="group" aria-label="Tranche horaire">
      <button
        v-for="n in 24 / columns"
        :key="n"
        :aria-pressed="first === (n - 1) * columns"
        :class="{ active: first === (n - 1) * columns }"
        @click="slide((n - 1) * columns)"
      >
        {{ (n - 1) * columns }} – {{ n * columns - 1 }} h
      </button>
    </div>
    <div
      ref="grid"
      :style="{ '--columns': columns }"
      class="heat"
      role="group"
      aria-label="Ventes par jour et par heure. Parcourir avec les flèches et ouvrir avec Entrée."
    >
      <div class="heatline hours-labels" aria-hidden="true">
        <span />
        <span v-for="n in columns" :key="n">{{ first + n - 1 }}</span>
      </div>
      <div class="heatline" v-for="(line, d) in lines" :key="d">
        <span aria-hidden="true">{{ week[d].slice(0, 3) }}</span>
        <button
          type="button"
          class="cell"
          v-for="c in line"
          :key="c.index"
          :aria-label="label(c)"
          aria-haspopup="dialog"
          :data-cell="c.index"
          :tabindex="cursor === c.index ? 0 : -1"
          :class="{ here: c.index === current.index }"
          :style="{ background: color(c) }"
          @pointerenter="
            (e) => {
              if (e.pointerType === 'mouse') cursor = c.index
            }
          "
          @focus="cursor = c.index"
          @keydown="navigate(c.index, $event)"
          @click="inspect(c)"
        />
      </div>
    </div>
    <button class="readout" @click="inspect(current)">
      <span class="grow">
        <b>{{ hourTitle(current.index) }}</b>
        <small
          >{{ fmt(current.count) }} {{ current.count === 1 ? 'vente' : 'ventes' }} · {{ fmt(current.net) }} R$
          · {{ fmt(current.buyers) }} {{ current.buyers === 1 ? 'acheteur' : 'acheteurs' }}</small
        >
      </span>
      <ChevronRight />
    </button>
    <small v-if="active"
      >Toutes les heures · {{ local ? timezone : 'UTC' }}. Choisir une case pour changer de créneau.
      <button class="plain" @click="emit('clear')">Retirer le filtre horaire</button></small
    >
    <small v-else
      >Cumuls des relevés · {{ local ? timezone + ' · Dates filtrées en UTC' : 'Heures UTC' }}. Touche une
      case pour voir le détail.</small
    >
  </section>
</template>
<style scoped>
.hours {
  container-type: inline-size;
}
.hours > small {
  display: block;
  line-height: 1.5;
}
.topLine {
  margin-bottom: 13px;
}
.peak {
  border: 0;
  min-height: 32px;
  box-shadow: none;
}
.peak:hover {
  background: #e9e4ff;
}
.controls {
  gap: 8px;
  margin-bottom: 10px;
}
.controls select {
  appearance: none;
  -webkit-appearance: none;
  background-image:
    linear-gradient(45deg, transparent 50%, #55596b 50%),
    linear-gradient(135deg, #55596b 50%, transparent 50%);
  background-position:
    calc(100% - 14px) 52%,
    calc(100% - 10px) 52%;
  background-size: 4px 4px;
  background-repeat: no-repeat;
  padding-right: 24px;
  padding-block: 6px;
  min-height: 37px;
  font-size: 13px;
  max-width: 100%;
}
.slices {
  width: 100%;
  margin-bottom: 9px;
}
.slices button {
  flex: 1;
}
.heat {
  display: grid;
  gap: 4px;
  touch-action: manipulation;
}
.heatline {
  display: grid;
  grid-template-columns: 29px repeat(var(--columns), minmax(0, 1fr));
  gap: 4px;
  align-items: center;
  font-size: 12px;
  color: var(--muted);
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
.hours-labels {
  text-align: center;
  font-size: 11px;
}
.cell {
  min-height: 0;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 4px;
  transition: none;
  box-shadow: none;
}
.cell.here {
  outline: 2px solid #252540;
  outline-offset: 1px;
}
.cell:focus-visible {
  outline: 3px solid #151327;
}
.readout {
  width: 100%;
  align-items: center;
  text-align: left;
  background: var(--bg);
  padding: 10px 12px;
  border: none;
  box-shadow: none;
  margin: 14px 0 8px;
}
.readout b {
  font-weight: 730;
  margin-right: 12px;
}
.readout small {
  font-size: 12px;
  font-weight: 500;
  line-height: 1.55;
}
.readout:hover {
  background: var(--light);
}
.readout svg {
  color: var(--purple);
}
@container (max-width: 696px) {
  .cell {
    height: 32px;
    border-radius: 6px;
  }
  .readout small {
    display: block;
    margin-top: 3px;
  }
}
@container (max-width: 348px) {
  .topLine {
    gap: 6px;
  }
  .peak {
    font-size: 11px;
    padding-inline: 6px;
  }
  .controls select {
    flex: 1;
    padding-inline: 8px 24px;
  }
  .controls button {
    padding-inline: 8px;
  }
  .heatline {
    gap: 3px;
    grid-template-columns: 27px repeat(var(--columns), minmax(0, 1fr));
  }
}
@container (max-width: 288px) {
  .controls select,
  .controls .tabs {
    flex: 1 0 100%;
    width: 100%;
  }
  .controls button {
    flex: 1;
  }
}
</style>
