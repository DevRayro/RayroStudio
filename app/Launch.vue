<script setup lang="ts">
import { originLabel } from '../shared/model'
import { computed, ref, shallowRef, watch, nextTick } from 'vue'
import {
  ArrowLeft,
  ChartNoAxesCombined,
  ChevronRight,
  Download,
  Gamepad2,
  LoaderCircle,
  Search,
  ShoppingBag,
} from '@lucide/vue'
import type { Game, Product, Sale } from '../shared/model'
import type { Statement } from '../shared/statements'
import {
  confirmedMonths,
  launchIndex,
  launchTable,
  medianCurve,
  rankStarts,
  launchCsv,
  windows,
  coverageLabels,
  type Horizon,
  type Metric,
  type Start,
  type StartRow,
} from '../shared/launch'
import { api, download, fmt } from './state'
import Modal from './Modal.vue'
import LaunchCurve from './LaunchCurve.vue'
const props = defineProps<{
  pid: string
  name: string
  sales: Sale[]
  products: Product[]
  games: Record<string, Game>
  initial: string
  image: (id: string) => string | undefined
}>()
defineEmits<{ close: [] }>()
const checked = shallowRef(new Set<string>())
const busy = ref(false),
  checkError = ref(false)
const strict = ref(false),
  anchor = ref<Start>('first'),
  horizon = ref<Horizon>(7),
  metric = ref<Metric>('count')
const search = ref(''),
  chosen = ref(props.initial),
  compare = ref(''),
  detail = ref(!!props.initial)
const root = ref<HTMLElement>()
const labels = { count: 'Sales', net: 'Net R$', buyers: 'Buyers' }
const measures = ['count', 'net', 'buyers'] as const
const names = { first: 'First sale', created: 'Creation Roblox' }
const modes = ['first', 'created'] as const
const clock = (at?: number) =>
  at === undefined || !Number.isFinite(at)
    ? '—'
    : new Date(at).toLocaleString('en-GB', {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
let generation = 0
async function confirmMonths() {
  const seq = ++generation
  busy.value = true
  checkError.value = false
  checked.value = new Set<string>()
  const rows = props.sales
  try {
    const reports = await api<Statement[]>('sales/reports', undefined, props.pid)
    const months = await confirmedMonths(rows, reports)
    if (seq === generation) checked.value = months
  } catch {
    if (seq === generation) checkError.value = true
  } finally {
    if (seq === generation) busy.value = false
  }
}
watch(() => props.sales, confirmMonths, { immediate: true })
const data = computed(() => launchIndex(props.products, props.sales, checked.value))
const table = computed(() => launchTable(data.value, anchor.value, horizon.value))
const order = computed(() => rankStarts(table.value, metric.value, strict.value))
const list = computed(() => order.value.all)
const repeated = computed(() => {
  const all = new Set<string>(),
    twice = new Set<string>()
  for (const r of list.value) {
    if (all.has(r.name)) twice.add(r.name)
    all.add(r.name)
  }
  return twice
})
const objectName = (r: StartRow) => (repeated.value.has(r.name) ? r.name + ' · ' + r.id : r.name)
const focus = computed(() => list.value.find((r) => r.id === chosen.value) || list.value[0])
const peers = computed(() => order.value.ranked.filter((r) => r.id !== focus.value?.id))
const reference = computed(() => peers.value.find((r) => r.id === compare.value))
const peerValues = computed(
  () => reference.value?.trend.map((p) => p[metric.value]) ?? medianCurve(order.value.ranked, metric.value),
)
const peerName = computed(() => reference.value?.name || 'Median ranking')
const peerValue = computed(() => peerValues.value.at(-1))
const focusValues = computed(() => focus.value?.trend.map((p) => p[metric.value]) || [])
const gap = computed(() => {
  const s = focus.value?.stats
  const b = peerValue.value
  if (!s || b === undefined || !focus.value.rank) return undefined
  return s[metric.value] - b
})
const norm = (s: string) => s.toLocaleLowerCase('en').normalize('NFD').replace(/\p{M}/gu, '')
const compact = computed(() => {
  const q = norm(search.value.trim())
  return q ? list.value.filter((r) => norm(r.name + ' ' + r.id).includes(q)) : list.value
})
const gameName = (g: StartRow['games'][number]) =>
  props.games[g.place]?.name || g.title || (g.place ? 'Location ' + g.place : 'Game not specified')
const value = (n?: number) => (n === undefined ? '—' : fmt(n, 1) + (metric.value === 'net' ? ' R$' : ''))
function toTop() {
  void nextTick(() => {
    const dialog = root.value?.closest('dialog')
    if (dialog && matchMedia('(max-width:760px)').matches) dialog.scrollTop = 0
  })
}
function show(id: string) {
  if (id === compare.value) compare.value = ''
  chosen.value = id
  detail.value = true
  toTop()
}
function back() {
  detail.value = false
  toTop()
}
function exportStarts() {
  const csv = launchCsv(table.value, metric.value, strict.value, gameName)
  download(
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    'Launch-' + props.pid + '-' + horizon.value + 'j-' + anchor.value + '.csv',
  )
}
watch(peers, (list) => {
  if (!list.some((r) => r.id === compare.value)) compare.value = ''
})
</script>
<template>
  <Modal wide title="Starting objects" @close="$emit('close')">
    <div ref="root" class="launch stack">
      <div class="row between compact">
        <small class="grow">{{ name }} · Whole history<br />Until {{ clock(table.through) }} UTC</small>
        <button class="csv" :disabled="busy || !list.length" @click="exportStarts"><Download />CSV</button>
      </div>
      <div class="launch-controls">
        <div role="group" aria-label="Starting point" class="tabs">
          <button
            v-for="k in modes"
            :key="k"
            :aria-pressed="anchor === k"
            :class="{ active: anchor === k }"
            @click="anchor = k"
          >
            {{ names[k] }}
          </button>
        </div>
        <div role="group" aria-label="Observed duration" class="tabs">
          <button
            v-for="n in windows"
            :key="n"
            :aria-pressed="horizon === n"
            :class="{ active: horizon === n }"
            @click="horizon = n"
          >
            {{ n === 1 ? '24 h' : n + ' j' }}
          </button>
        </div>
        <select aria-label="Classification measure" v-model="metric">
          <option v-for="k in measures" :key="k" :value="k">{{ labels[k] }}</option>
        </select>
      </div>
      <div class="row between wraprow note-row">
        <small v-if="busy" class="row"><LoaderCircle class="spin" />Checking for months…</small>
        <small v-else-if="checkError"
          >Verification of months unavailable.
          <button class="plain" @click="confirmMonths">Retry</button></small
        >
        <small v-else-if="order.ranked.length"
          ><b>{{ fmt(order.ranked.length) }} {{ order.ranked.length === 1 ? 'classified' : 'classified' }}</b>
          on {{ fmt(list.length)
          }}<span v-if="order.provisional">
            · {{ fmt(order.provisional) }} {{ order.provisional === 1 ? 'provisoire' : 'provisoires' }}</span
          ></small
        >
        <small v-else>No comparable object over this period.</small>
        <label class="row"
          ><input type="checkbox" v-model="strict" :disabled="busy" />Months checked alone</label
        >
      </div>
      <div class="launch-body" :class="{ details: detail }" v-if="focus">
        <div class="stack tight ranking-list">
          <label class="row search-items"
            ><Search /><input
              placeholder="Object name or ID"
              aria-label="Search in startups"
              v-model="search"
              type="search"
          /></label>
          <div class="row between median" v-if="order.typical !== undefined">
            <small>Median · {{ labels[metric] }}</small
            ><b>{{ value(order.typical) }}</b>
          </div>
          <div class="results">
            <button
              v-for="r in compact"
              :key="r.id"
              class="entry"
              :class="{ chosen: r.id === focus.id }"
              @click="show(r.id)"
              :aria-pressed="r.id === focus.id"
            >
              <span class="rank-num">{{ r.rank ?? '·' }}</span>
              <img v-if="image(r.id)" class="thumb" :src="image(r.id)" alt="" loading="lazy" /><ShoppingBag
                v-else
              />
              <span class="grow"
                ><b class="truncate">{{ r.name }}</b>
                <small class="truncate">{{ coverageLabels[r.state] }}</small>
              </span>
              <b class="score">{{ value(r.stats?.[metric]) }}</b>
              <ChevronRight class="chev" />
            </button>
            <p v-if="!compact.length" class="muted">No items found.</p>
          </div>
        </div>
        <section class="start-detail stack tight">
          <button class="plain back" @click="back"><ArrowLeft />Classification</button>
          <div class="row focus-head">
            <img v-if="image(focus.id)" class="thumb" :src="image(focus.id)" alt="" /><ShoppingBag v-else />
            <div class="grow">
              <select
                :value="focus.id"
                aria-label="To be analysed"
                @change="show(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="r in list" :key="r.id" :value="r.id">{{ objectName(r) }}</option>
              </select>
              <small
                ><b v-if="focus.rank">No. {{ focus.rank }} / {{ order.ranked.length }} · </b
                >{{ coverageLabels[focus.state] }}</small
              >
            </div>
          </div>
          <div class="row period" v-if="focus.from !== undefined">
            <small
              >{{ anchor === 'first' ? 'First sale observed' : 'Creation Roblox'
              }}<b>{{ clock(focus.from) }} UTC</b></small
            >
            <small v-if="focus.until !== undefined"
              >End of {{ horizon === 1 ? '24 h' : horizon + ' days'
              }}<b>{{ clock(focus.until) }} UTC</b></small
            >
          </div>
          <div v-if="!focus.stats" class="note">
            <template v-if="focus.state === 'gap'"
              >The beginning of the period is missing or a day is not covered by any group record or
              transaction.</template
            >
            <template v-else-if="focus.state === 'unsold'"
              >No first known sale. Choose ”Creation Roblox” to see the period after creation.</template
            >
            <template v-else-if="focus.state === 'after'"
              >The creation is after the last data of the group.</template
            >
            <template v-else
              >The date of creation is missing or contradicts sales. Choose ”First sale” to compare this
              object.</template
            >
          </div>
          <template v-else>
            <div v-if="focus.state === 'partial'" class="note">
              Current period. Totals stop at available data. No rank for the moment.
            </div>
            <div class="numbers">
              <button
                v-for="k in measures"
                :key="k"
                :class="{ current: metric === k }"
                @click="
                  () => {
                    chosen = focus.id
                    metric = k
                  }
                "
              >
                <small>{{ labels[k] }}</small><b class="num">{{ fmt(focus.stats[k]) }}</b>
              </button>
            </div>
            <div class="compare-line row" v-if="order.ranked.length">
              <ChartNoAxesCombined />
              <select v-model="compare" aria-label="Compare with">
                <option value="">Median ranking</option>
                <option v-for="o in peers" :key="o.id" :value="o.id">{{ objectName(o) }}</option>
              </select>
            </div>
            <LaunchCurve
              v-if="focusValues.length > 1"
              :main="focusValues"
              :compare="peerValues"
              :ticks="table.ticks"
              :metric="metric"
              :step="table.step"
              :label="peerName"
            />
            <small v-else>The curve will appear after the first complete interval.</small>
            <div v-if="gap !== undefined" class="delta">
              <b>{{ gap > 0 ? '+' : '' }}{{ value(gap) }}</b>
              {{
                metric === 'count'
                  ? Math.abs(gap) > 1
                    ? 'sales '
                    : 'sale '
                  : metric === 'buyers'
                    ? Math.abs(gap) > 1
                      ? 'buyers '
                      : 'buyer '
                    : ''
              }}compared with
              {{ reference ? reference.name : 'median' }}
            </div>
            <details class="channels" open v-if="focus.stats.count" :key="focus.id">
              <summary>
                {{
                  focus.stats.count === 1
                    ? 'Source of sale'
                    : 'Sources for ' + fmt(focus.stats.count) + ' sales'
                }}
              </summary>
              <div class="source" v-for="s in focus.sources" :key="s.key">
                <span>{{ originLabel(s.key) }}</span><span class="share-track"
                  ><i :style="{ width: (s.count / focus.stats.count) * 100 + '%' }"
                /></span>
                <b>{{ fmt(s.count) }}</b><small>{{ fmt(s.net) }} R$</small>
              </div>
              <div class="game-list">
                <div v-for="g in focus.games" :key="g.place" class="row">
                  <img
                    v-if="games[g.place]?.image"
                    :src="games[g.place].image"
                    alt=""
                    class="thumb"
                    loading="lazy"
                  /><Gamepad2 v-else /> <span class="grow">{{ gameName(g) }}</span><b>{{ fmt(g.count) }}</b
                  ><small>{{ fmt(g.net) }} R$</small>
                </div>
              </div>
            </details>
            <small
              >Net observed · {{ fmt(focus.stats.released) }} R$ paid and {{ fmt(focus.stats.held) }} R$ on
              hold<span v-if="focus.stats.net !== focus.stats.released + focus.stats.held">
                · {{ fmt(focus.stats.net - focus.stats.released - focus.stats.held) }} R$ without status</span
              ></small
            >
          </template>
        </section>
      </div>
      <p v-else class="note">No objects in the catalogue and readings.</p>
      <details class="method">
        <summary>How are objects compared?</summary>
        <p>
          The creation of the object can precede its sale. The first sale is that of the available records,
          without cancellations. The comparison uses all the history of the group, without the filters of the
          dashboard.
        </p>
        <p>
          Items are compared over the same number of hours since launch. Each point shows the running total at
          the end of one interval. The green line shows the median at that age or the selected item.
        </p>
        <p>
          For the audited months, visible sales correspond to the controlled monthly statements. The other
          results remain provisional, even if the group has sales every day. A day without verified data or
          records is sufficient to exclude the subject matter from the classification. A zero indicates the
          absence of observed sales.
        </p>
        <p>
          Separate buyers require an ID. ”Roblox Site” remains separate from ”Marketplace” when the statement
          does not specify the channel. The CSV includes objects out of ranking without giving them a rank.
        </p>
      </details>
    </div>
  </Modal>
</template>
<style scoped>
.launch {
  gap: 13px;
  font-variant-numeric: tabular-nums;
}
.compact .grow {
  overflow-wrap: anywhere;
}
.csv {
  min-height: 36px;
  font-size: 13px;
  padding: 7px 12px;
}
.launch-controls {
  display: grid;
  grid-template-columns: 1fr 1fr 130px;
  gap: 7px;
  align-items: center;
}
.launch-controls .tabs {
  width: 100%;
  padding: 4px;
  gap: 2px;
}
.launch-controls .tabs button {
  flex: 1;
  min-width: 0;
  padding: 7px 4px;
  min-height: 34px;
}
.launch-controls select,
.focus-head select,
.compare-line select {
  max-width: 100%;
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
  width: 100%;
  min-width: 0;
  font: inherit;
  font-weight: 650;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  min-height: 40px;
  padding: 8px 25px 8px 10px;
}
.note-row {
  gap: 7px;
}
.note-row label,
.note-row button {
  font-size: 12px;
  gap: 7px;
  font-weight: 600;
}
.note-row small {
  color: var(--muted);
}
.note-row b {
  color: var(--ink);
}
.launch-body {
  display: grid;
  grid-template-columns: minmax(0, 0.91fr) minmax(0, 1.15fr);
  gap: 22px;
  align-items: start;
}
.ranking-list {
  position: sticky;
  top: 82px;
}
.results {
  max-height: min(480px, 54dvh);
  overflow-y: auto;
  scrollbar-width: thin;
  padding-right: 2px;
  overscroll-behavior: contain;
}
.search-items {
  background: var(--bg);
  border-radius: 11px;
  gap: 7px;
  border: 1px solid transparent;
  padding: 0 12px;
}
.search-items:focus-within {
  border-color: var(--purple);
}
.search-items svg {
  color: var(--muted);
  width: 16px;
}
.search-items input {
  background: transparent;
  outline: 0;
  box-shadow: none;
  border: 0;
  height: 40px;
  min-width: 0;
  padding: 5px 0;
}
.median {
  padding-inline: 6px;
  min-height: 24px;
}
.median b {
  color: var(--purple);
}
.entry {
  display: flex;
  width: 100%;
  text-align: left;
  background: transparent;
  box-shadow: none;
  justify-content: flex-start;
  align-items: center;
  border: 1px solid transparent;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 500;
  gap: 8px;
  padding: 8px 7px;
  min-height: 60px;
}
.entry .truncate {
  display: block;
}
.entry small {
  font-size: 11px;
  margin-top: 3px;
}
.entry:hover {
  background: var(--surface);
}
.entry.chosen {
  border-color: #54487c;
  background: var(--raised);
  color: var(--purple);
}
.rank-num {
  color: var(--muted);
  font-size: 11px;
  min-width: 19px;
  text-align: center;
}
.chev {
  width: 13px !important;
  color: var(--muted);
}
.score {
  white-space: nowrap;
}
.start-detail {
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 15px;
  min-width: 0;
}
.start-detail .back {
  display: none;
}
.focus-head img {
  width: 50px;
  height: 50px;
  background: var(--bg);
  border-radius: 12px;
}
.focus-head select {
  border: 0;
  border-bottom: 1px solid var(--border);
  padding-left: 0;
  border-radius: 0;
  font-size: 14px;
  min-height: 33px;
  padding-block: 4px;
}
.focus-head small {
  display: block;
  margin-top: 4px;
}
.focus-head small b {
  color: var(--purple);
}
.period {
  justify-content: space-between;
  font-size: 12px;
}
.period small {
  font-size: 11px;
}
.period b {
  display: block;
  color: var(--ink);
  font-weight: 550;
}
.numbers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.numbers button {
  padding: 10px 5px;
  flex-direction: column;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 3px;
  box-shadow: none;
}
.numbers .current {
  border-color: #54487c;
  color: var(--purple);
  background: var(--raised);
}
.numbers small {
  font-size: 11px;
  font-weight: 500;
}
.numbers b {
  font-size: 17px;
}
.compare-line {
  gap: 7px;
}
.compare-line svg {
  color: var(--green);
}
.compare-line select {
  color: var(--green);
  border-color: #2e5b4e;
}
.delta {
  padding: 9px 11px;
  background: var(--light);
  color: var(--purple);
  border-radius: 10px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.delta b {
  font-size: 13px;
  margin-right: 2px;
}
summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 660;
  line-height: 1.55;
}
.channels,
.method {
  padding-top: 12px;
  border-top: 1px solid var(--border);
  line-height: 1.55;
}
.channels[open] summary {
  margin-bottom: 6px;
}
.source {
  display: grid;
  grid-template-columns: 82px 1fr auto minmax(56px, auto);
  align-items: center;
  padding: 4px 0;
  font-size: 12px;
  gap: 9px;
}
.share-track {
  background: var(--bg);
  border-radius: 3px;
}
.share-track i {
  display: block;
  background: var(--accent);
  height: 6px;
  border-radius: inherit;
}
.source small,
.game-list small {
  min-width: 58px;
  text-align: right;
  font-size: 11px;
}
.game-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 147px;
  overflow: auto;
  scrollbar-width: thin;
  margin-top: 5px;
}
.game-list .row {
  font-size: 12px;
  overflow-wrap: anywhere;
}
.game-list .thumb {
  width: 26px;
  height: 26px;
  border-radius: 7px;
}
.method {
  font-size: 13px;
  color: var(--muted);
}
.method summary {
  color: var(--ink);
}
.method p {
  margin: 8px 0;
}
@media (max-width: 760px) {
  .launch {
    gap: 10px;
  }
  .launch-body {
    display: block;
  }
  .launch-controls {
    grid-template-columns: 1fr minmax(106px, 0.7fr);
  }
  .launch-controls > div:first-child {
    grid-column: span 2;
  }
  .launch-controls .tabs button {
    min-height: 34px;
  }
  .launch-controls select {
    font-size: 14px;
  }
  .launch-body.details .ranking-list,
  .launch-body:not(.details) .start-detail {
    display: none;
  }
  .ranking-list {
    position: static;
  }
  .results {
    max-height: none;
    overflow: visible;
    padding: 0;
  }
  .start-detail {
    border: 0;
    padding: 0;
  }
  .start-detail .back {
    display: flex;
    align-self: start;
    padding: 5px 0;
    min-height: 30px;
  }
  .focus-head select,
  .compare-line select {
    font-size: 16px;
  }
  .focus-head .thumb {
    width: 44px;
    height: 44px;
  }
  .note-row {
    gap: 4px 10px;
  }
  .note-row label {
    min-height: 30px;
  }
  .entry {
    padding: 8px 4px;
    gap: 7px;
  }
  .entry .chev {
    display: none;
  }
  .entry.chosen {
    border-color: transparent;
    background: transparent;
    color: inherit;
  }
  .period {
    gap: 6px;
  }
}
@media (max-width: 410px) {
  .launch-controls {
    grid-template-columns: minmax(0, 1fr) 108px;
  }
  .launch-controls .tabs button {
    font-size: 12px;
    padding-inline: 1px;
  }
  .launch-controls select {
    font-size: 13px;
    padding-left: 6px;
    padding-right: 20px;
  }
  .source,
  .game-list .row {
    gap: 6px;
  }
  .entry .rank-num {
    min-width: 15px;
  }
  .numbers b {
    font-size: 16px;
  }
  .period small {
    font-size: 10px;
  }
}
@media (max-width: 355px) {
  .launch-controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .launch-controls > div:first-child {
    grid-column: auto;
  }
  .launch-controls select {
    font-size: 16px;
  }
  .entry {
    gap: 5px;
    font-size: 12px;
  }
  .entry .thumb {
    width: 31px;
    height: 31px;
  }
  .numbers b {
    font-size: 14px;
  }
}
</style>
