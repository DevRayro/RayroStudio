<script setup lang="ts">
import { ref, computed, watch, shallowRef, onMounted } from 'vue'
import {
  ArrowUpRight,
  ArrowDownRight,
  Download,
  Upload,
  RefreshCw,
  Search,
  Gamepad2,
  Globe2,
  Store,
  HelpCircle,
  ChevronRight,
  ChevronLeft,
  ArrowRight,
  CalendarDays,
  Users,
  ShoppingBag,
  Coins,
  Wallet,
  Filter,
  Clock,
  ChartSpline,
  Clapperboard,
  LoaderCircle,
  FileSpreadsheet,
  X,
  Star,
  Info,
} from '@lucide/vue'
import { monthlyStatement } from '../shared/statements'
import { today, type Game, type Sale, type Product } from '../shared/model'
import { parseData, by, day, summarize, escapeCsv } from '../shared/sales'
import {
  api,
  profile,
  catalog,
  catalogError,
  fmt,
  notify,
  editItem,
  loadCatalog,
  download,
  current,
  showProfile,
} from './state'
import Modal from './Modal.vue'
import Curve from './Curve.vue'
import HourlySales from './HourlySales.vue'
import { hourTitle, indexOfHour, zoneName, slotFile, type HourSlot } from './hours'
import type { Bin } from './series'
import ItemDetails from './ItemDetails.vue'
import { avatarInsights, manageAvatar } from './creator'
import Loyalty from './Loyalty.vue'
import ReviewSales from './ReviewSales.vue'

const group = profile.value,
  pid = group.id
const sales = shallowRef<Sale[]>([]),
  games = ref<Record<string, Game>>({}),
  thumbs = ref<Record<string, string>>({})
const pasted = ref('')
const loading = ref(true),
  progress = ref(''),
  err = ref(''),
  imports = ref(false),
  busy = ref(false)
const filterSlot = ref<HourSlot>()
const sameHour = (s: Sale, slot?: HourSlot) => !slot || indexOfHour(s.at, slot.local) === slot.index
const slotLabel = (slot: HourSlot) => hourTitle(slot.index) + ' · ' + (slot.local ? zoneName() : 'UTC')
const source = ref(''),
  query = ref(''),
  status = ref(''),
  filterItem = ref(''),
  filterGame = ref(''),
  origin = ref<Sale>()
const page = ref(0),
  limit = 20
const range = ref('recent'),
  from = ref(''),
  to = ref(today()),
  tab = ref('overview'),
  openFilters = ref(false)
const selected = ref(''),
  metric = ref<'net' | 'count' | 'buyers' | 'average'>('net'),
  order = ref<'net' | 'count' | 'buyers' | 'average'>('net')
const MS = 86400000
const tabs = [
  ['overview', 'Vue d’ensemble'],
  ['items', 'Objets'],
  ['journal', 'Transactions'],
  ['sources', 'Provenance'],
  ['loyalty', 'Fidélité'],
]
const sources = ['Jeu', 'Site Roblox', 'Marketplace', 'Autre'] as const
const icons = { Jeu: Gamepad2, 'Site Roblox': Globe2, Marketplace: Store, Autre: HelpCircle }
const colors = ['#6849ec', '#28b7a0', '#ec9b4e', '#afb4c7']
const metrics = [
  { id: 'net', name: 'Revenus nets', icon: Coins, color: '#6746ed', unit: ' R$' },
  { id: 'count', name: 'Ventes', icon: ShoppingBag, color: '#0fa285', unit: '' },
  { id: 'buyers', name: 'Acheteurs uniques', icon: Users, color: '#3975e1', unit: '' },
  { id: 'average', name: 'Net par vente', icon: Wallet, color: '#e78a36', unit: ' R$' },
] as const
const labels = { held: 'En attente', released: 'Versés', cancelled: 'Annulés', other: 'Non renseigné' }
const products = computed(() => new Map(catalog.value.map((x) => [x.id, x])))
const image = (id: string) => products.value.get(id)?.image || thumbs.value[id]
const gameNotice = (place: string) => {
  const reason = games.value[place]?.unavailable
  return reason === 'title'
    ? 'Roblox ne communique pas le titre de cette expérience.'
    : reason === 'place'
      ? 'Roblox ne retrouve pas ce lieu. Son ID provient du relevé de vente.'
      : ''
}
const title = (s: Sale) =>
  s.source !== 'Jeu'
    ? s.source === 'Autre'
      ? 'Non précisée'
      : s.source
    : games.value[s.location]?.name || s.game || (s.location ? 'Lieu ' + s.location : 'Jeu non précisé')
const date = (v: number, year = false, local = false) =>
  new Date(v).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: year ? 'numeric' : undefined,
    timeZone: local ? undefined : 'UTC',
  })
const localTimestamp = (v: number) =>
  new Date(v - new Date(v).getTimezoneOffset() * 60000).toISOString().slice(0, -1)
const clock = (v: number, local = false) =>
  (local ? localTimestamp(v) : new Date(v).toISOString()).slice(11, 16)
const last = computed(() => sales.value[0]?.at || Date.now())
const end = computed(() =>
  range.value === 'custom' && to.value
    ? Date.parse(to.value) + MS
    : ['all', 'recent'].includes(range.value)
      ? Date.parse(day(last.value)) + MS
      : Date.parse(today()) + MS,
)
const start = computed(() => {
  const min = sales.value.at(-1)?.at || end.value - MS * 30
  if (range.value === 'all') return Date.parse(day(min))
  if (range.value === 'custom')
    return Math.max(
      end.value - 3650 * MS,
      Math.min(end.value - MS, Date.parse(from.value) || Date.parse(day(min))),
    )
  return end.value - (range.value === 'recent' ? 30 : Number(range.value)) * MS
})
const filtered = computed(() => {
  const q = query.value.toLowerCase().trim()
  return sales.value.filter(
    (s) =>
      (!source.value || source.value === s.source) &&
      (!status.value || s.status === status.value) &&
      (!filterItem.value || filterItem.value === s.item) &&
      (!filterGame.value || filterGame.value === s.location) &&
      (!q ||
        [s.name, s.item, title(s), s.location, games.value[s.location]?.universe]
          .join(' ')
          .toLowerCase()
          .includes(q)),
  )
})
const allHours = computed(() => filtered.value.filter((s) => s.at >= start.value && s.at < end.value))
const rows = computed(() =>
  filterSlot.value ? allHours.value.filter((s) => sameHour(s, filterSlot.value)) : allHours.value,
)
// Every comparison ends at the same observed time of day. A partial day
// must not be compared with the entirety of the preceding day.
const through = computed(() => Math.min(end.value, last.value + 1))
const shift = computed(() => end.value - start.value)
const prior = computed(() =>
  filterSlot.value
    ? []
    : filtered.value.filter((s) => s.at >= start.value - shift.value && s.at < through.value - shift.value),
)
const info = computed(() => summarize(rows.value)),
  before = computed(() => summarize(prior.value))
const activeFilters = computed(
  () =>
    [source.value, status.value, query.value, filterItem.value, filterGame.value, filterSlot.value].filter(
      Boolean,
    ).length,
)
const compareScope = computed(() =>
  sales.value.filter(
    (s) =>
      s.at >= start.value &&
      s.at < end.value &&
      s.status !== 'cancelled' &&
      (!source.value || source.value === s.source) &&
      (!status.value || s.status === status.value) &&
      (!filterGame.value || filterGame.value === s.location) &&
      sameHour(s, filterSlot.value),
  ),
)
function peerAnalysis(id: string) {
  query.value = filterItem.value = ''
  selected.value = id
}
const selectedRows = computed(() => rows.value.filter((s) => s.item === selected.value))
const priorItem = computed(() => prior.value.filter((s) => s.item === selected.value))
const interval = ref<Pick<Bin, 'start' | 'end' | 'partial'> & { slot?: HourSlot }>()
function inspectSlot(slot: HourSlot) {
  interval.value = { start: start.value, end: end.value, partial: false, slot }
}
const segment = computed(() => {
  const b = interval.value
  if (!b) return
  const list = (b.slot ? allHours.value : rows.value).filter(
    (s) => s.at >= b.start && s.at < b.end && sameHour(s, b.slot) && s.status !== 'cancelled',
  )
  const items = [...by(list, (s) => s.item)]
    .map(([id, v]) => ({ id, name: v[0].name, ...summarize(v) }))
    .sort((a, b) => b.net - a.net)
  const comparison = prior.value.filter((s) => s.at >= b.start - shift.value && s.at < b.end - shift.value)
  return {
    ...summarize(list),
    list,
    items,
    places: groupGames(list),
    sources: breakdown(list),
    previous: prevValid.value && !b.slot ? summarize(comparison) : undefined,
  }
})
function narrowPeriod(item = '', place = '') {
  const b = interval.value
  if (!b) return
  if (b.slot) {
    filterSlot.value = b.slot
    tab.value = item ? 'items' : 'journal'
    openFilters.value = true
  } else {
    from.value = day(b.start)
    to.value = day(b.end - 1)
    range.value = 'custom'
  }
  if (item) filterItem.value = item
  if (place) {
    source.value = 'Jeu'
    filterGame.value = place
  }
  if (item || place) openFilters.value = true
  interval.value = undefined
  if (b.slot && item) selected.value = item
}
const previousItem = computed(() => summarize(prior.value.filter((s) => s.item === selected.value)))
const selectedInfo = computed(() => summarize(selectedRows.value))
const product = computed(() => products.value.get(selected.value))
const itemList = computed(() =>
  [...by(sales.value, (x) => x.item)]
    .map(([id, a]) => ({ id, name: a[0].name }))
    .sort((a, b) => a.name.localeCompare(b.name)),
)
const ranked = computed(() => {
  const old = by(prior.value, (x) => x.item)
  return [...by(rows.value, (x) => x.item)]
    .map(([id, a]) => ({ id, name: a[0].name, ...summarize(a), prev: summarize(old.get(id) || []).net }))
    .sort((a, b) => b[order.value] - a[order.value])
})
function breakdown(list: Sale[]) {
  const channels = by(
    list.filter((s) => s.status !== 'cancelled'),
    (s) => s.source,
  )
  return sources
    .map((id, i) => ({ id, color: colors[i], ...summarize(channels.get(id) || []) }))
    .filter((s) => s.count)
}
const channels = computed(() => breakdown(rows.value))
function groupGames(list: Sale[]) {
  return [
    ...by(
      list.filter((x) => x.source === 'Jeu' && x.status !== 'cancelled'),
      (s) => s.location,
    ),
  ]
    .map(([id, r]) => ({ id, name: title(r[0]), ...summarize(r) }))
    .sort((a, b) => b.count - a.count)
}
const places = computed(() => groupGames(rows.value))
const gameOptions = computed(() => {
  const choices = new Map<string, string>()
  for (const sale of sales.value) {
    if (sale.source === 'Jeu' && sale.location && !choices.has(sale.location))
      choices.set(sale.location, title(sale))
  }
  const repeated = new Set<string>()
  const seen = new Set<string>()
  for (const label of choices.values()) {
    if (seen.has(label)) repeated.add(label)
    seen.add(label)
  }
  return [...choices]
    .map(([place, label]) => ({
      place,
      name: repeated.has(label) ? label + ' · ' + place : label,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
})
const pie = computed(() => {
  let pos = 0
  return (
    'conic-gradient(' +
    channels.value
      .map((x) => {
        const s = pos
        pos += (100 * x.count) / (info.value.count || 1)
        return x.color + ' ' + s + '% ' + (pos - 0.45) + '%, white ' + (pos - 0.45) + '% ' + pos + '%'
      })
      .join(',') +
    ')'
  )
})
const coverage = computed(() =>
  [...by(sales.value, (s) => day(s.at).slice(0, 7))].map(([month, a]) => ({
    month,
    count: a.length,
    from: a.at(-1)!.at,
    to: a[0].at,
  })),
)
const older = computed(() => Date.parse(today()) - Date.parse(day(last.value)) > MS)
const prevValid = computed(() => {
  if (filterSlot.value || range.value === 'all' || !prior.value.length || end.value - start.value > 180 * MS)
    return false
  const days = new Set(sales.value.map((s) => day(s.at)))
  for (let d = 2 * start.value - end.value; d < end.value; d += MS) if (!days.has(day(d))) return false
  return true
})
const diff = (a: number, b: number) =>
  b && prevValid.value ? fmt(Math.abs((100 * (a - b)) / b), 1) + ' %' : ''
const percent = (n: number, total = info.value.count) => fmt((100 * n) / (total || 1), 1) + ' %'
const opening = ref(false)
const pageRows = computed(() => rows.value.slice(page.value * limit, (page.value + 1) * limit))
watch([rows, tab], () => (page.value = 0))
watch(range, (v) => {
  if (v === 'custom' && !from.value) from.value = day(end.value - 30 * MS)
})
function clear() {
  filterSlot.value = undefined
  source.value = status.value = filterItem.value = filterGame.value = query.value = ''
}
function filterBy(id: string, place = '') {
  source.value = id
  filterGame.value = place
  openFilters.value = true
  tab.value = 'journal'
}
function selectItem(id: string) {
  selected.value = id
  origin.value = undefined
}
function itemJournal() {
  filterItem.value = selected.value
  selected.value = ''
  tab.value = 'journal'
  openFilters.value = true
}
function exportCsv() {
  exportSelection(rows.value, start.value, end.value)
}
function exportSelection(list: Sale[], first: number, until: number, slot = filterSlot.value) {
  const data = [
    [
      'Date UTC',
      'Objet',
      'ID objet',
      'Canal',
      'Origine',
      'ID lieu',
      'ID univers',
      'État',
      'Prix R$',
      'Net R$',
      ...(slot?.local ? ['Date ' + zoneName()] : []),
    ],
    ...list.map((s) => [
      new Date(s.at).toISOString(),
      s.name,
      s.item,
      s.source,
      title(s),
      s.location,
      games.value[s.location]?.universe || '',
      labels[s.status],
      s.price,
      s.net,
      ...(slot?.local ? [localTimestamp(s.at)] : []),
    ]),
  ]
  download(
    new Blob(['\ufeff' + data.map((r) => r.map(escapeCsv).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
    'Rayro-' +
      group.group +
      '-' +
      day(first) +
      '-' +
      day(until - 1) +
      (until - first < MS ? '-' + clock(first).replace(':', 'h') : '') +
      (slot ? slotFile(slot) : '') +
      '.csv',
  )
}
async function enrich() {
  const ids = [...new Set(sales.value.map((s) => s.item))]
  const loc = [...new Set(sales.value.map((s) => s.location).filter(Boolean))]
  try {
    await Promise.all(
      [
        async () => {
          for (let i = 0; i < ids.length; i += 50)
            Object.assign(thumbs.value, await api('thumbs?ids=' + ids.slice(i, i + 50), undefined, pid))
        },
        async () => {
          for (let i = 0; i < loc.length; i += 20) {
            const list = await api<Game[]>('games?ids=' + loc.slice(i, i + 20), undefined, pid)
            for (const game of list) games.value[game.place] = game
          }
        },
      ].map((f) => f()),
    )
  } catch {
    notify('Certaines vignettes ou expériences Roblox sont indisponibles.', true)
  }
}
async function load() {
  const all: Sale[] = []
  try {
    let cursor = ''
    const seen = new Set<string>()
    for (;;) {
      const batch = await api<Sale[]>('sales' + cursor, undefined, pid)
      for (const row of batch) {
        if (seen.has(row.id)) continue
        seen.add(row.id)
        all.push(row)
      }
      if (batch.length < 2000) break
      const end = batch[batch.length - 1]
      const next = '?before=' + end.at + '&after=' + encodeURIComponent(end.id)
      if (cursor === next) throw Error('Les ventes ont changé pendant le chargement. Actualise la page.')
      cursor = next
    }
    sales.value = all
    void enrich()
  } catch (e) {
    notify(e)
  } finally {
    loading.value = false
  }
}
async function pasteReport() {
  const raw = pasted.value.trim()
  if (!raw.startsWith('{') && !raw.startsWith('[')) {
    err.value = 'Colle uniquement la réponse JSON des ventes Roblox.'
    return
  }
  if (raw.includes('.ROBLOSECURITY') || /DO-NOT-SHARE|WARNING:-/i.test(raw)) {
    pasted.value = ''
    err.value = 'Les cookies Roblox sont refusés. Copie uniquement la liste des ventes.'
    return
  }
  pasted.value = ''
  await add([new File([raw], 'Transactions.json', { type: 'application/json' })])
}
async function add(files: FileList | File[] | null) {
  if (!files?.length || busy.value) return
  err.value = ''
  busy.value = true
  let added = 0,
    updated = 0,
    review = false,
    verified = 0
  try {
    for (const f of files) {
      progress.value = 'Lecture de ' + f.name
      const input = parseData(f.name, new Uint8Array(await f.arrayBuffer()), group.group)
      for (let n = 0; n < input.length; n += 400) {
        progress.value = 'Import de ' + fmt(n) + ' / ' + fmt(input.length)
        const r = await api('sales', input.slice(n, n + 400), pid)
        added += r.added
        updated += r.updated
      }
      const proof = await monthlyStatement(f.name, group.group, input)
      if (proof) {
        progress.value = 'Vérification du relevé de ' + proof.month
        const report = await api('sales/reports', { action: 'check', ...proof }, pid)
        verified++
        if (report.candidates.length && !report.preferred) review = true
      }
    }
    imports.value = false
    if (review) opening.value = true
    notify(
      fmt(added) +
        ' ventes ajoutées · ' +
        fmt(updated) +
        ' mises à jour' +
        (verified ? ' · ' + fmt(verified) + ' relevé' + (verified > 1 ? 's vérifiés' : ' vérifié') : ''),
    )
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    progress.value = ''
    busy.value = false
    await load()
  }
}
async function sync(deep = false) {
  if (!group.keys.sales) {
    imports.value = true
    return
  }
  busy.value = true
  err.value = ''
  let cursor = '',
    total = 0
  try {
    do {
      const data = await api('sync', { cursor }, pid)
      total += data.added
      cursor = data.cursor
      progress.value = fmt(total) + ' nouvelles ventes'
      if (!deep && !data.added) break
    } while (cursor && busy.value)
    imports.value = false
    notify(fmt(total) + ' nouvelles ventes')
  } catch (e) {
    err.value = (e as Error).message
    imports.value = true
  } finally {
    progress.value = ''
    busy.value = false
    await load()
  }
}
onMounted(load)
</script>
<template>
  <div class="dash">
    <div class="heading">
      <div>
        <h1>Analyse des ventes</h1>
        <p class="row">
          <i class="live" :class="{ stale: older }" />{{
            sales.length
              ? 'Dernière vente connue le ' + date(last, true) + ' à ' + clock(last) + ' UTC'
              : 'Données du groupe ' + group.groupName
          }}
          <button v-if="sales.length" class="plain" @click="opening = true" title="Périodes disponibles">
            <Info />
          </button>
        </p>
      </div>
      <div class="row wraprow">
        <button @click="exportCsv" :disabled="!rows.length"><Download />Exporter</button>
        <button v-if="group.keys.sales" @click="imports = true"><Upload /> Importer</button>
        <button class="primary" @click="sync()" :disabled="busy">
          <RefreshCw v-if="group.keys.sales || busy" :class="{ spin: busy }" /><Upload v-else />{{
            busy ? progress : group.keys.sales ? 'Actualiser' : 'Importer des ventes'
          }}
        </button>
      </div>
    </div>
    <div class="row between controls">
      <div class="subnav">
        <button
          v-for="t in tabs"
          :key="t[0]"
          :class="{ active: tab === t[0] }"
          :aria-label="t[1]"
          :aria-current="tab === t[0] ? 'page' : undefined"
          @click="tab = t[0]"
        >
          <span v-if="t[0] === 'overview'">Vue<span class="fullOverview"> d’ensemble</span></span
          ><span v-else-if="t[0] === 'sources'" class="originLabel"
            ><span>Provenance</span><span>Origine</span></span
          ><template v-else>{{ t[1] }}</template>
        </button>
      </div>
      <div class="row">
        <button @click="openFilters = !openFilters" :class="{ selected: openFilters || activeFilters }">
          <Filter />Filtres <span v-if="activeFilters">{{ activeFilters }}</span>
        </button>
        <div class="period">
          <CalendarDays /><select aria-label="Période" v-model="range">
            <option value="recent">30 j au dernier relevé</option>
            <option value="1">Aujourd’hui</option>
            <option value="7">7 derniers jours</option>
            <option value="30">30 derniers jours</option>
            <option value="90">90 derniers jours</option>
            <option value="all">Tout l’historique</option>
            <option value="custom">Dates personnalisées</option>
          </select>
        </div>
      </div>
    </div>
    <div class="row wraprow filters" v-if="range === 'custom'">
      <label class="row">Du <input type="date" v-model="from" :max="to" /></label>
      <label class="row">au <input type="date" v-model="to" :min="from" :max="today()" /></label>
      <small>Dates incluses · UTC</small>
    </div>
    <div v-if="openFilters || activeFilters" class="filters row wraprow">
      <button
        v-if="filterSlot"
        class="selected slotFilter"
        @click="filterSlot = undefined"
        title="Retirer le filtre horaire"
      >
        <Clock />{{ slotLabel(filterSlot) }}<X />
      </button>
      <div class="search grow">
        <Search /><input placeholder="Objet, jeu, ID…" v-model="query" aria-label="Rechercher une vente" />
      </div>
      <select v-model="filterItem" aria-label="Objet">
        <option value="">Tous les objets</option>
        <option v-for="s in itemList" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>
      <select v-model="source" aria-label="Source" @change="filterGame = ''">
        <option value="">Tous les canaux</option>
        <option v-for="s in sources" :key="s">{{ s }}</option>
      </select>
      <select v-model="filterGame" v-if="source === 'Jeu'" aria-label="Jeu">
        <option value="">Tous les jeux</option>
        <option v-for="g in gameOptions" :key="g.place" :value="g.place">{{ g.name }}</option>
      </select>
      <select v-model="status" aria-label="État">
        <option value="">Tous les états</option>
        <option v-for="(label, id) in labels" :key="id" :value="id">{{ label }}</option>
      </select>
      <button
        class="ghost"
        @click="
          () => {
            clear()
            openFilters = false
          }
        "
      >
        <X />Effacer
      </button>
    </div>
    <div v-if="loading" class="card empty"><LoaderCircle class="spin" /> Lecture des ventes…</div>
    <div v-else-if="!rows.length" class="empty card">
      <ChartSpline />
      <h2>{{ sales.length ? 'Aucune vente sur cette sélection' : 'Ajoute ton premier relevé' }}</h2>
      <p>
        {{
          sales.length
            ? 'Les filtres portent uniquement sur les données reçues.'
            : 'Dépose un fichier Roblox pour voir les revenus et la provenance des achats.'
        }}
      </p>
      <button
        v-if="sales.length"
        @click="
          () => {
            clear()
            range = 'all'
          }
        "
      >
        Afficher tout l’historique</button
      ><button v-else class="primary" @click="imports = true">Importer</button>
    </div>
    <div v-else class="stack">
      <Loyalty
        v-if="tab === 'loyalty'"
        :rows="rows"
        :history="sales"
        :through="last"
        :image="image"
        :games="games"
        :group="group.group"
        @item="selected = $event"
      />
      <div v-if="tab === 'overview'" class="metrics">
        <button
          class="card kpi"
          v-for="k in metrics"
          :key="k.id"
          :class="{ chosen: metric === k.id }"
          :style="{ '--accent': k.color }"
          @click="metric = k.id"
        >
          <span class="row"
            ><span class="symbol"><component :is="k.icon" /></span>{{ k.name }}</span
          >
          <div class="row between">
            <b class="num"
              >{{ fmt(info[k.id], k.id === 'average' ? 1 : 0)
              }}<small style="padding-left: 3px">{{ k.unit }}</small></b
            ><Curve
              :rows="rows"
              :start="start"
              :end="end"
              :through="through"
              :metric="k.id"
              :color="k.color"
              mini
            />
          </div>
          <div class="row small" v-if="diff(info[k.id], before[k.id])">
            <b :class="info[k.id] >= before[k.id] ? 'positive' : 'negative'"
              ><ArrowUpRight v-if="info[k.id] >= before[k.id]" /><ArrowDownRight v-else />{{
                diff(info[k.id], before[k.id])
              }}</b
            >
            période préc.
          </div>
          <small v-else>{{
            k.id === 'net'
              ? fmt(info.held) + ' R$ en attente'
              : k.id === 'count'
                ? fmt(info.days) + ' jours de ventes'
                : k.id === 'buyers'
                  ? fmt(info.repeat) + ' acheteurs récurrents'
                  : percent(info.known) + ' de prix connus'
          }}</small>
        </button>
      </div>
      <div class="split" v-if="tab === 'overview' || tab === 'sources'">
        <section class="card pad trend" v-if="tab === 'overview'">
          <div class="row between wraprow">
            <div>
              <h2>{{ metrics.find((m) => m.id === metric)?.name }}</h2>
              <small>{{ date(start) }} – {{ date(end - 1, true) }} · UTC</small>
            </div>
            <div class="tabs">
              <button
                v-for="k in metrics"
                :key="k.id"
                :class="{ active: metric === k.id }"
                @click="metric = k.id"
              >
                {{
                  k.id === 'net'
                    ? 'Revenus'
                    : k.id === 'count'
                      ? 'Ventes'
                      : k.id === 'average'
                        ? 'Moyenne'
                        : 'Acheteurs'
                }}
              </button>
            </div>
          </div>
          <Curve
            :rows="rows"
            :start="start"
            :end="end"
            :metric="metric"
            :through="through"
            :previous="prevValid ? prior : undefined"
            drill
            @inspect="interval = $event"
            :color="metrics.find((m) => m.id === metric)?.color"
          />
        </section>
        <HourlySales
          v-else
          :rows="allHours"
          :active="filterSlot"
          @inspect="inspectSlot"
          @clear="filterSlot = undefined"
        />
        <section class="card pad sourcecard">
          <div class="row between">
            <h2>Provenance</h2>
            <button v-if="tab === 'overview'" class="plain" @click="tab = 'sources'">
              Détails <ArrowRight />
            </button>
          </div>
          <div class="breakdown">
            <div class="donut" :style="{ background: info.count ? pie : undefined }">
              <div>
                <b class="num">{{ fmt(info.count) }}</b><small>ventes</small>
              </div>
            </div>
            <div class="legend">
              <button
                v-for="c in channels"
                :key="c.id"
                @click="filterBy(c.id)"
                :title="fmt(c.count) + ' ventes · ' + fmt(c.net) + ' R$'"
              >
                <i :style="{ background: c.color }" /><span>{{
                  c.id === 'Autre' ? 'Non précisée' : c.id === 'Jeu' ? 'En jeu' : c.id
                }}</span
                ><b>{{ percent(c.count) }}</b>
              </button>
            </div>
          </div>
          <div class="row between line">
            <span class="muted">Net versé</span><strong>{{ fmt(info.released) }} R$</strong>
          </div>
          <div class="row between">
            <span class="muted">En attente au relevé</span><strong>{{ fmt(info.held) }} R$</strong>
          </div>
        </section>
      </div>
      <div :class="{ split: tab === 'overview' }" v-if="tab !== 'journal' && tab !== 'loyalty'">
        <section class="card rank" v-if="tab === 'overview' || tab === 'items'">
          <div class="row between ranktop">
            <h2>{{ tab === 'items' ? 'Performance par objet' : 'Meilleures ventes' }}</h2>
            <button class="plain" v-if="tab === 'overview'" @click="tab = 'items'">
              Tout voir <ArrowRight />
            </button>
            <select v-else v-model="order" aria-label="Trier par">
              <option v-for="m in metrics" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
          </div>
          <div class="ranking header-row">
            <span>Objet</span><span>Ventes</span><span>Acheteurs</span><span>Net moyen</span
            ><span>Revenus</span><span />
          </div>
          <button
            v-for="a in ranked.slice(0, tab === 'overview' ? 5 : undefined)"
            :key="a.id"
            class="ranking"
            @click="selectItem(a.id)"
          >
            <span class="row"
              ><img v-if="image(a.id)" :src="image(a.id)" class="thumb" loading="lazy" /><span
                class="thumb"
                v-else
              /><b class="truncate"
                >{{ a.name }}<small>{{ percent(a.count) }} des ventes</small></b
              ></span
            >
            <span>{{ fmt(a.count) }}</span><span>{{ fmt(a.buyers) }}</span
            ><span>{{ fmt(a.average, 1) }} R$</span><b>{{ fmt(a.net) }} R$</b><ChevronRight />
          </button>
        </section>
        <section v-if="tab === 'overview' || tab === 'sources'" class="card rank">
          <div class="row between ranktop">
            <h2>Jeux d’origine</h2>
            <button v-if="tab === 'overview'" class="plain" @click="tab = 'sources'">
              Tout voir <ArrowRight /></button
            ><small v-else>{{ places.length }} lieux</small>
          </div>
          <div class="empty" v-if="!places.length">Aucune vente en jeu.</div>
          <button
            v-for="g in places.slice(0, tab === 'overview' ? 5 : undefined)"
            :key="g.id"
            class="gamebar"
            @click="filterBy('Jeu', g.id)"
            :title="g.name + ' · ' + g.id + ' · ' + fmt(g.net) + ' R$'"
          >
            <img class="thumb" :src="games[g.id].image" v-if="games[g.id]?.image" loading="lazy" /><Gamepad2
              v-else
            />
            <div class="grow">
              <div class="row between">
                <span class="truncate">{{ g.name }}</span><b>{{ fmt(g.count) }}</b>
              </div>
              <div class="bartrack">
                <i :style="{ width: (100 * g.count) / (places[0]?.count || 1) + '%' }" />
              </div>
            </div>
            <span class="income" v-if="tab === 'sources'">{{ fmt(g.net) }} R$</span>
            <small>{{ percent(g.count) }}</small>
          </button>
        </section>
      </div>
      <section v-if="tab === 'journal' || tab === 'overview'" class="card rank">
        <div class="row between ranktop">
          <h2>{{ tab === 'overview' ? 'Dernières transactions' : 'Transactions' }}</h2>
          <button class="plain" v-if="tab === 'overview'" @click="tab = 'journal'">
            Tout voir <ArrowRight /></button
          ><small v-else>{{ fmt(rows.length) }} lignes</small>
        </div>
        <div class="transaction header-row">
          <span>Objet</span><span>{{ filterSlot?.local ? 'Date locale' : 'Date UTC' }}</span
          ><span>Lieu de l’achat</span><span>État</span><span>Prix</span><span>Net</span>
        </div>
        <div class="transaction" v-for="s in tab === 'overview' ? rows.slice(0, 5) : pageRows" :key="s.id">
          <button class="row plain" @click="selectItem(s.item)">
            <img v-if="image(s.item)" class="thumb" :src="image(s.item)" loading="lazy" /><b
              class="truncate"
              >{{ s.name }}</b
            >
          </button>
          <span
            >{{ date(s.at, false, filterSlot?.local) }}
            <small>{{ clock(s.at, filterSlot?.local) }}</small></span
          >
          <button class="origin plain row" @click="origin = s">
            <img
              v-if="games[s.location]?.image"
              class="thumb"
              :src="games[s.location].image"
              loading="lazy"
            /><component :is="icons[s.source]" v-else />
            <span class="truncate">{{ title(s) }}</span>
            <span class="hoverinfo"
              ><b>{{ title(s) }}</b
              ><span v-if="s.location && title(s) !== 'Lieu ' + s.location">Lieu {{ s.location }}</span
              ><span v-if="games[s.location]?.universe">Univers {{ games[s.location].universe }}</span
              ><span v-if="gameNotice(s.location)">{{ gameNotice(s.location) }}</span
              ><span v-if="filterSlot?.local"
                >{{ date(s.at, true, true) }} · {{ clock(s.at, true) }} {{ zoneName() }}</span
              ><span>{{ s.source }} · {{ date(s.at, true) }} · {{ clock(s.at) }} UTC</span></span
            >
          </button>
          <span
            ><span
              class="tag"
              :class="s.status === 'released' ? 'good' : s.status === 'held' ? 'attention' : 'gray'"
              >{{ labels[s.status] }}</span
            ></span
          >
          <span>{{ s.price === null ? '—' : fmt(s.price) + ' R$' }}</span>
          <b>{{ fmt(s.net) }} R$</b>
        </div>
        <div class="row between paginate" v-if="tab === 'journal'">
          <span>{{ page * limit + 1 }} – {{ page * limit + pageRows.length }} / {{ fmt(rows.length) }}</span>
          <div class="row">
            <button title="Page précédente" :disabled="!page" @click="page--"><ChevronLeft /></button
            ><button title="Page suivante" :disabled="(page + 1) * limit >= rows.length" @click="page++">
              <ChevronRight />
            </button>
          </div>
        </div>
      </section>
      <small class="row wraprow"
        >Statistiques calculées sur les relevés reçus. Les jours sans données apparaissent à zéro.
        <button class="plain" @click="opening = true">Vérifier la couverture <ArrowRight /></button
      ></small>
    </div>
    <Modal title="Données disponibles" v-if="opening" @close="opening = false">
      <div class="stack">
        <p class="muted">
          Première et dernière vente de chaque mois importé, en UTC. Les mois absents et les relevés partiels
          peuvent fausser les comparaisons.
        </p>
        <div v-for="d in coverage" :key="d.month" class="row between">
          <b>{{ date(d.from) }} – {{ date(d.to, true) }}</b
          ><span>{{ fmt(d.count) }} ventes</span>
        </div>
        <ReviewSales :pid="pid" :rows="sales" @reload="load" />
        <p class="note">
          « Site Roblox » reprend la valeur Website. Le Marketplace est compté séparément quand Roblox le
          précise. Les montants en attente correspondent à l’état du dernier relevé reçu.
        </p>
        <button
          class="primary"
          @click="
            () => {
              opening = false
              imports = true
            }
          "
        >
          Mettre à jour les ventes
        </button>
      </div>
    </Modal>
    <Modal title="Importer des ventes" v-if="imports" @close="!busy && ((imports = false), (pasted = ''))">
      <div class="stack">
        <p>
          Les ventes sont ajoutées au profil <strong>{{ group.name }}</strong>. Les doublons sont ignorés et
          les états de versement sont mis à jour.
        </p>
        <label class="drop" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files || null)">
          <FileSpreadsheet /><strong>{{ busy ? progress : 'Choisir ou déposer des relevés' }}</strong
          ><small>CSV, ZIP ou JSON Roblox · plusieurs fichiers possibles</small>
          <input
            type="file"
            accept=".csv,.zip,.json"
            multiple
            :disabled="busy"
            @change="add(($event.target as HTMLInputElement).files)"
          />
        </label>
        <a
          target="_blank"
          rel="noopener"
          :href="'https://www.roblox.com/communities/configure?id=' + group.group + '#!/revenue/sales'"
          >Ouvrir les ventes du groupe <ArrowUpRight
        /></a>
        <p class="muted">
          Dans les revenus du groupe, sélectionne « Sales of Goods » puis télécharge les données. Le relevé
          par courriel contient notamment les lieux d’achat et les prix.
        </p>
        <div class="note">
          Depuis un navigateur connecté à Roblox, tu peux aussi ouvrir les
          <a
            :href="
              'https://economy.roblox.com/v2/groups/' +
              group.group +
              '/transactions?transactionType=Sale&limit=100'
            "
            target="_blank"
            rel="noopener"
            >100 dernières ventes</a
          >
          et importer le fichier JSON. Les informations de lieu peuvent manquer.
        </div>
        <details class="paste">
          <summary>Coller les ventes JSON du navigateur</summary>
          <div class="stack tight">
            <label
              >Réponse JSON de Roblox<textarea
                v-model="pasted"
                rows="4"
                placeholder="Colle ici la liste des transactions"
                maxlength="4000000"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <small
              >Copie uniquement le contenu de la page des transactions du groupe. Ne colle aucun cookie ni mot
              de passe.</small
            >
            <button type="button" class="primary" :disabled="!pasted.trim() || busy" @click="pasteReport">
              Importer le texte
            </button>
          </div>
        </details>
        <button v-if="group.keys.sales" @click="sync(true)" :disabled="busy">
          <RefreshCw /> Récupérer l’historique complet
        </button>
        <button
          v-else
          @click="
            () => {
              imports = false
              showProfile = true
            }
          "
        >
          Accès du profil
        </button>
        <div class="warn" v-if="err">{{ err }}</div>
      </div>
    </Modal>
    <Modal
      v-if="interval && segment"
      :title="interval.slot ? 'Détail du créneau' : 'Détail de la période'"
      @close="interval = undefined"
    >
      <div class="stack intervalBody">
        <div class="row between wraprow">
          <div v-if="interval.slot" class="slotHeader">
            <h3>{{ slotLabel(interval.slot) }}</h3>
            <small
              >Du {{ date(interval.start, true) }} au {{ date(interval.end - 1, true) }} UTC · Tous les jours
              correspondants</small
            >
          </div>
          <div v-else>
            <h3>
              {{ date(interval.start, true)
              }}<template v-if="day(interval.start) !== day(interval.end - 1)">
                – {{ date(interval.end - 1, true) }}</template
              >
            </h3>
            <small
              >De {{ clock(interval.start) }} à {{ clock(interval.end - 1) }} UTC
              <template v-if="interval.partial">· Période partielle</template></small
            >
          </div>
          <button
            v-if="segment.count"
            @click="exportSelection(segment.list, interval.start, interval.end, interval.slot)"
          >
            <Download />CSV
          </button>
        </div>
        <div class="periodMetrics">
          <div v-for="k in metrics" :key="k.id">
            <small>{{ k.name }}</small>
            <b>{{ fmt(segment[k.id], k.id === 'average' ? 1 : 0) }}{{ k.unit }}</b>
            <small v-if="segment.previous"
              >Préc. {{ fmt(segment.previous[k.id], k.id === 'average' ? 1 : 0) }}{{ k.unit }}</small
            >
          </div>
        </div>
        <small v-if="segment.previous"
          >Comparaison du {{ date(interval.start - shift) }} au {{ date(interval.end - shift - 1) }}, sur les
          mêmes horaires UTC.</small
        >
        <p v-if="!segment.count" class="note">
          Aucune vente validée sur cet intervalle avec les filtres actuels.
        </p>
        <template v-else>
          <div class="stack tight">
            <h3>Provenance</h3>
            <div class="row" v-for="s in segment.sources" :key="s.id">
              <component :is="icons[s.id]" :style="{ color: s.color }" />
              <span class="grow">{{ s.id }}</span><small>{{ fmt(s.count) }} ventes</small
              ><b>{{ fmt(s.net) }} R$</b>
            </div>
          </div>
          <div class="stack tight">
            <h3>Objets les plus rentables</h3>
            <button
              type="button"
              class="row plain periodLine"
              v-for="x in segment.items.slice(0, 5)"
              :key="x.id"
              @click="narrowPeriod(x.id)"
            >
              <img v-if="image(x.id)" class="thumb" :src="image(x.id)" alt="" />
              <span class="truncate grow">{{ x.name }}</span>
              <small>× {{ fmt(x.count) }}</small
              ><b>{{ fmt(x.net) }} R$</b><ChevronRight />
            </button>
          </div>
          <div v-if="segment.places.length" class="stack tight">
            <h3>Jeux principaux</h3>
            <button
              type="button"
              class="row plain periodLine"
              v-for="x in segment.places.slice(0, 3)"
              :key="x.id"
              @click="narrowPeriod('', x.id)"
            >
              <img v-if="games[x.id]?.image" class="thumb" :src="games[x.id].image" alt="" />
              <span class="truncate grow">{{ x.name }}</span>
              <small>× {{ fmt(x.count) }}</small
              ><b>{{ fmt(x.net) }} R$</b><ChevronRight />
            </button>
          </div>
        </template>
        <button class="primary" @click="narrowPeriod()">
          {{
            interval.slot
              ? 'Voir les transactions du créneau'
              : interval.end - interval.start < MS
                ? 'Analyser la journée'
                : 'Analyser ces dates'
          }}
          <ArrowRight />
        </button>
      </div>
    </Modal>
    <Modal v-if="origin" title="Détail de l’achat" @close="origin = undefined">
      <div class="stack">
        <div class="row">
          <img :src="image(origin.item)" v-if="image(origin.item)" class="thumb" /><b>{{ origin.name }}</b>
        </div>
        <div class="row">
          <img v-if="games[origin.location]?.image" class="largeicon" :src="games[origin.location].image" />
          <div>
            <h2>{{ title(origin) }}</h2>
            <small v-if="filterSlot?.local"
              >{{ date(origin.at, true, true) }} · {{ clock(origin.at, true) }} {{ zoneName() }}<br
            /></small>
            <small>{{ origin.source }} · {{ date(origin.at, true) }} · {{ clock(origin.at) }} UTC</small>
          </div>
        </div>
        <a
          v-if="origin.location"
          :href="'https://www.roblox.com/games/' + origin.location"
          target="_blank"
          rel="noopener"
          >Lieu {{ origin.location }} <ArrowUpRight
        /></a>
        <p v-if="games[origin.location]?.universe">Univers {{ games[origin.location].universe }}</p>
        <p v-if="gameNotice(origin.location)" class="note">{{ gameNotice(origin.location) }}</p>
        <div class="row between">
          <span>{{ labels[origin.status] }}</span><b
            >{{ origin.net }} R$ {{ origin.price !== null ? 'sur ' + origin.price + ' R$' : '' }}</b
          >
        </div>
        <button @click="selectItem(origin.item)">Analyser l’objet <ArrowRight /></button>
      </div>
    </Modal>
    <Modal v-if="selected" title="Analyse de l’objet" wide @close="selected = ''">
      <div class="stack">
        <div class="row between wraprow">
          <div class="row">
            <img v-if="image(selected)" :src="image(selected)" class="largeicon" />
            <div>
              <h2>{{ product?.name || selectedRows[0]?.name }}</h2>
              <a :href="'https://www.roblox.com/catalog/' + selected" target="_blank" rel="noopener"
                >{{ selected }} <ArrowUpRight
              /></a>
              <small v-if="product"
                >{{ product.price ?? '—' }} R$ au catalogue · <Star />
                {{ fmt(product.favorites || 0) }} favoris</small
              >
            </div>
          </div>
          <button
            class="primary"
            @click="
              () => {
                editItem(selected)
                selected = ''
              }
            "
          >
            <Clapperboard />Créer une vidéo
          </button>
        </div>
        <div class="row wraprow creatorLinks">
          <a
            target="_blank"
            rel="noopener noreferrer"
            :href="avatarInsights(selected, range === '7' ? 7 : 90)"
          >
            Plateformes et pays · {{ range === '7' ? 7 : 90 }} j <ArrowUpRight />
          </a>
          <a target="_blank" rel="noopener noreferrer" :href="manageAvatar(selected)"
            >Gérer la vente <ArrowUpRight
          /></a>
          <small>Creator Hub de Roblox</small>
        </div>
        <div v-if="filterSlot">
          <span class="tag">{{ slotLabel(filterSlot) }}</span>
        </div>
        <ItemDetails
          :key="selected"
          :item="selected"
          :rows="selectedRows"
          :history="sales"
          :scope="compareScope"
          :start="start"
          :end="end"
          :image="image"
          @select="peerAnalysis"
        >
          <div class="detail-grid">
            <div v-for="m in metrics" :key="m.id">
              <small>{{ m.name }}</small><b class="num">{{ fmt(selectedInfo[m.id], 1) }}{{ m.unit }}</b>
            </div>
          </div>
          <small
            >{{ date(start, true) }} – {{ date(end - 1, true) }} ·
            {{ percent(selectedInfo.net, info.net) }} des revenus · {{ selectedInfo.repeat }} acheteurs
            récurrents</small
          >
          <p v-if="prevValid" class="note">
            Période précédente · {{ fmt(previousItem.net) }} R$ sur {{ previousItem.count }} ventes. Écart de
            {{ fmt(selectedInfo.net - previousItem.net) }} R$.
          </p>
          <Curve
            :rows="selectedRows"
            :start="start"
            :end="end"
            :through="through"
            :previous="prevValid ? priorItem : undefined"
            metric="net"
            compact
          />
          <div class="fields">
            <div class="stack tight">
              <h3>Provenance</h3>
              <div class="row between" v-for="a in breakdown(selectedRows)" :key="a.id">
                <span>{{ a.id }}</span><b>{{ a.count }} · {{ fmt(a.net) }} R$</b>
              </div>
              <small
                >Brut connu {{ fmt(selectedInfo.gross) }} R$ pour {{ selectedInfo.known }} ventes. En attente
                {{ fmt(selectedInfo.held) }} R$.</small
              >
            </div>
            <div class="stack tight">
              <h3>Jeux principaux</h3>
              <div class="row" v-for="g in groupGames(selectedRows).slice(0, 5)" :key="g.id">
                <img v-if="games[g.id]?.image" class="thumb" :src="games[g.id].image" /><span
                  class="grow truncate"
                  :title="g.name"
                  >{{ g.name }}</span
                ><b>{{ g.count }}</b>
              </div>
            </div>
          </div>
        </ItemDetails>
        <button @click="itemJournal">Voir les transactions de cet objet <ArrowRight /></button>
      </div>
    </Modal>
  </div>
</template>
<style scoped>
.creatorLinks {
  gap: 8px 18px;
  font-size: 13px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 12px;
}
.creatorLinks small {
  margin-left: auto;
}
.periodMetrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.periodMetrics > div {
  background: var(--bg);
  border-radius: 12px;
  padding: 12px;
  display: grid;
  gap: 3px;
}
.periodMetrics b {
  font: 800 21px Manrope;
}
.intervalBody .periodLine {
  width: 100%;
  text-align: left;
  color: var(--ink);
  padding: 3px 0;
  justify-content: start;
}
.periodLine .thumb {
  width: 36px;
  height: 36px;
}
.periodLine b,
.periodLine small {
  white-space: nowrap;
  flex-shrink: 0;
}
.periodLine span {
  text-align: left;
}
.periodLine b {
  min-width: 70px;
  text-align: right;
}
.periodLine:hover span {
  color: var(--purple);
}
@media (max-width: 440px) {
  .intervalBody .periodLine {
    font-size: 12px;
    gap: 6px;
  }
  .periodLine .thumb {
    width: 30px;
    height: 30px;
  }
  .periodLine small {
    font-size: 11px;
  }
  .periodLine b {
    min-width: 54px;
  }
  .periodMetrics b {
    font-size: 18px;
  }
}
.paste summary {
  cursor: pointer;
  font-size: 14px;
  font-weight: 650;
  color: var(--purple);
}
.paste[open] summary {
  margin-bottom: 13px;
}
.live {
  width: 7px;
  height: 7px;
  background: #1fbc8a;
  border-radius: 100%;
}
.live.stale {
  background: #e8a64c;
}
.heading .plain svg {
  width: 15px;
  height: 15px;
}
.controls {
  margin-bottom: 20px;
  gap: 15px;
}
.subnav {
  display: flex;
  gap: 22px;
  align-items: center;
}
.subnav button {
  padding: 10px 0 11px;
  border: none;
  border-radius: 0;
  color: var(--muted);
  background: none;
  box-shadow: none;
  font-size: 14px;
  position: relative;
}
.subnav button.active {
  color: var(--purple);
}
.subnav button.active:after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 2px;
  background: var(--purple);
  border-radius: 8px;
}
.period,
.search {
  position: relative;
  min-width: 0;
}
.period svg,
.search svg {
  position: absolute;
  top: 50%;
  left: 13px;
  transform: translateY(-50%);
  pointer-events: none;
  color: var(--muted);
}
.period select,
.search input {
  padding-left: 38px;
  max-width: 100%;
}
.filters {
  margin: 0 0 16px;
}
.filters .grow {
  min-width: 180px;
}
.filters select {
  max-width: 220px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.kpi {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-content: stretch;
  gap: 12px;
  padding: 19px 21px;
  text-align: left;
  overflow: hidden;
  font-size: 13px;
  min-width: 0;
  box-shadow: var(--shadow);
}
.kpi > span {
  color: #5d6172;
  font-weight: 600;
}
.kpi:hover,
.kpi.chosen {
  background: #fff;
  border-color: color-mix(in srgb, var(--accent), white 60%);
}
.kpi .symbol {
  border-radius: 10px;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent), white 91%);
}
.num {
  font-size: clamp(23px, 2.1vw, 32px);
  font-weight: 780;
  letter-spacing: -0.05em;
  white-space: nowrap;
  line-height: 1.12;
}
.num small {
  display: inline;
  font-size: 16px;
  font-weight: 660;
  letter-spacing: -0.02em;
  color: inherit;
}
.kpi .mini {
  max-width: 36%;
}
.kpi .small svg {
  width: 15px;
  height: 15px;
}
.split {
  display: grid;
  grid-template-columns: minmax(0, 1.79fr) minmax(335px, 1fr);
  gap: 18px;
}
.trend small {
  margin-top: 5px;
}
.breakdown {
  display: flex;
  gap: 7%;
  align-items: center;
  justify-content: center;
  margin: 24px 0;
}
.legend {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 5px;
  max-width: 220px;
}
.legend button {
  display: grid;
  grid-template-columns: 10px 1fr auto;
  border: none;
  box-shadow: none;
  text-align: left;
  font-size: 13px;
  gap: 9px;
  min-height: 32px;
  padding: 6px 0;
  color: #505365;
}
.legend b {
  color: var(--ink);
}
.legend i {
  border-radius: 100%;
  width: 9px;
  height: 9px;
}
.donut {
  width: 39%;
  max-width: 162px;
  aspect-ratio: 1;
  border-radius: 100%;
  display: grid;
  place-items: center;
  background: var(--bg);
}
.donut > div {
  border-radius: 100%;
  width: 75%;
  aspect-ratio: 1;
  background: white;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 2px;
}
.donut .num {
  font-size: clamp(20px, 1.8vw, 27px);
}
.line {
  border-top: 1px solid var(--border);
  padding-top: 15px;
  margin-bottom: 9px;
}
.sourcecard > .row:not(:first-child) {
  font-size: 13px;
}
.ranktop {
  padding: 19px 22px 15px;
}
.ranktop .plain,
.sourcecard .plain {
  color: var(--purple);
  font-weight: 650;
  font-size: 13px;
}
.ranktop svg,
.sourcecard .plain svg {
  width: 16px;
  height: 16px;
}
.ranking,
.transaction {
  display: grid;
  align-items: center;
  gap: 13px;
  padding: 11px 22px;
  border: none;
  border-top: 1px solid #eeeff4;
  box-shadow: none;
  border-radius: 0;
  width: 100%;
  font-size: 13px;
  font-weight: 500;
  min-height: 60px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ranking {
  grid-template-columns: minmax(135px, 2.4fr) 0.68fr 0.94fr 1fr 1fr 15px;
}
.ranking .row,
.transaction .row {
  text-align: left;
}
.ranking .thumb,
.transaction .thumb {
  width: 39px;
  height: 39px;
}
.ranking span,
.ranking b {
  white-space: nowrap;
}
.ranking .truncate {
  display: block;
}
.ranking svg {
  width: 15px;
  color: #86899a;
}
.ranking small {
  font-size: 11px;
  margin-top: 3px;
}
.transaction {
  grid-template-columns: 1.4fr 0.7fr 1.5fr 0.85fr 0.5fr 0.5fr;
  text-align: left;
}
.transaction > :nth-last-child(-n + 2) {
  text-align: right;
}
.transaction button {
  justify-content: flex-start;
  font-weight: 530;
  font-size: 13px;
  color: var(--ink);
}
.transaction button:hover {
  color: var(--purple);
}
.transaction .origin {
  color: #555a6f;
  position: relative;
}
.origin .thumb {
  width: 27px;
  height: 27px;
  border-radius: 7px;
}
.hoverinfo {
  display: none;
  pointer-events: none;
  background: #232437;
  color: white;
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  padding: 12px 15px;
  border-radius: 12px;
  box-shadow: 0 4px 12px #1113;
  z-index: 2;
  width: max-content;
  max-width: 270px;
  line-height: 1.65;
  font-size: 12px;
}
.origin:hover .hoverinfo,
.origin:focus-visible .hoverinfo {
  display: grid;
}
.header-row {
  color: var(--muted);
  font-size: 12px;
  min-height: 35px;
  font-weight: 580;
  background: #fafbfc;
  padding-block: 9px;
  white-space: nowrap;
}
.header-row span:first-child {
  text-align: left;
}
.rank {
  padding-bottom: 7px;
}
.gamebar {
  display: flex;
  justify-content: flex-start;
  border: 0;
  width: 100%;
  border-radius: 0;
  box-shadow: none;
  padding: 12px 22px;
  gap: 13px;
  text-align: left;
  min-height: 65px;
}
.gamebar .thumb {
  width: 42px;
  height: 42px;
}
.gamebar small {
  min-width: 48px;
  text-align: right;
}
.gamebar b {
  font-weight: 650;
}
.gamebar .grow .row {
  margin-bottom: 9px;
}
.bartrack {
  position: relative;
  height: 5px;
  border-radius: 6px;
  background: #f0f1f6;
}
.bartrack i {
  display: block;
  height: 100%;
  border-radius: 6px;
  background: #8267f3;
  min-width: 3px;
}
.slotFilter {
  max-width: 100%;
  overflow-wrap: anywhere;
}
.slotHeader {
  flex: 1 1 190px;
  overflow-wrap: anywhere;
}
.paginate {
  padding: 14px 22px 9px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 13px;
}
.largeicon {
  width: 74px;
  height: 74px;
  border-radius: 16px;
  background: #f1f2f7;
}
.detail-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.detail-grid div {
  background: #f6f7fa;
  border-radius: 12px;
  padding: 14px;
}
.detail-grid .num {
  font-size: 19px;
  display: block;
  margin-top: 5px;
}
@media (max-width: 1120px) {
  .kpi {
    padding: 15px;
  }
  .metrics {
    gap: 10px;
  }
  .split {
    gap: 12px;
  }
  .legend button {
    font-size: 12px;
  }
  .breakdown {
    gap: 4%;
  }
  .split .ranking {
    grid-template-columns: minmax(135px, 2fr) 0.8fr 1fr 15px;
  }
  .split .ranking > :nth-child(3),
  .split .ranking > :nth-child(4) {
    display: none;
  }
  .ranktop,
  .gamebar,
  .ranking,
  .transaction {
    padding-inline: 16px;
  }
  .sourcecard {
    display: flex;
    flex-direction: column;
  }
  .breakdown {
    flex: 1;
  }
}
@media (max-width: 930px) {
  .controls {
    flex-wrap: wrap;
  }
  .subnav {
    width: 100%;
    overflow: auto;
    scrollbar-width: none;
  }
  .kpi .mini {
    display: none;
  }
  .kpi > span {
    font-size: 12px;
  }
  .transaction {
    grid-template-columns: 1.3fr 0.8fr 1.2fr 1fr 0.65fr;
  }
  .transaction > :nth-child(5) {
    display: none;
  }
  .split {
    grid-template-columns: minmax(0, 1.5fr) minmax(285px, 1fr);
  }
  .kpi .symbol {
    width: 27px;
    height: 27px;
  }
  .kpi .symbol svg {
    width: 15px;
  }
}
@media (max-width: 760px) {
  .subnav {
    gap: 18px;
  }
  .subnav button {
    font-size: 13px;
  }
  .controls {
    gap: 11px;
    margin-bottom: 14px;
  }
  .controls > .row {
    width: 100%;
    justify-content: space-between;
  }
  .controls button,
  .period select {
    font-size: 13px;
  }
  .period select {
    width: 100%;
  }
  .metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .kpi {
    padding: 13px;
    gap: 10px;
  }
  .kpi .mini {
    display: block;
    height: 25px;
    max-width: 28%;
  }
  .kpi .num {
    font-size: 21px;
  }
  .num small {
    font-size: 12px;
  }
  .kpi > span {
    gap: 6px;
    font-size: 11px;
  }
  .kpi .small,
  .kpi small {
    font-size: 11px;
  }
  .kpi .symbol {
    width: 24px;
    height: 24px;
    border-radius: 7px;
  }
  .split {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .trend .tabs {
    margin-top: 4px;
    display: grid;
    width: 100%;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .trend .tabs button {
    font-size: clamp(10px, 3vw, 12px);
    padding: 8px 2px;
    white-space: nowrap;
  }
  .filters select {
    flex: 1;
    min-width: 100px;
    font-size: 13px;
  }
  .donut {
    max-width: 125px;
  }
  .breakdown {
    margin: 16px 0;
    gap: 9%;
  }
  .legend button {
    font-size: 13px;
  }
  .ranking,
  .split .ranking {
    grid-template-columns: minmax(0, 1.8fr) 0.6fr 1fr 12px;
    gap: 8px;
    font-size: 12px;
    padding: 9px 13px;
  }
  .ranking > :nth-child(3),
  .ranking > :nth-child(4) {
    display: none;
  }
  .ranking .thumb,
  .transaction .thumb {
    width: 33px;
    height: 33px;
  }
  .transaction.header-row {
    display: none;
  }
  .transaction {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: 'item net' 'origin date' 'status price';
    gap: 7px 10px;
    padding: 13px 15px;
  }
  .transaction > :first-child {
    grid-area: item;
  }
  .transaction > :nth-child(2) {
    grid-area: date;
    font-size: 12px;
    text-align: right;
    color: var(--muted);
  }
  .transaction small {
    display: inline;
  }
  .transaction > :nth-child(3) {
    grid-area: origin;
  }
  .transaction > :nth-child(4) {
    grid-area: status;
  }
  .transaction > :nth-child(5) {
    grid-area: price;
    display: block;
    font-size: 11px;
    color: var(--muted);
  }
  .transaction > :nth-child(5):before {
    content: 'Prix ';
  }
  .transaction > b {
    grid-area: net;
  }
  .origin .thumb {
    width: 22px;
    height: 22px;
  }
  .detail-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .ranktop h2 {
    font-size: 15px;
  }
  .ranktop select {
    max-width: 120px;
    font-size: 12px;
  }
  .gamebar {
    padding: 9px 14px;
    gap: 8px;
  }
  .gamebar .thumb {
    width: 34px;
    height: 34px;
  }
  .income {
    display: none;
  }
}
@media (max-width: 390px) {
  .kpi .mini {
    display: none;
  }
  .kpi {
    padding: 11px 9px;
  }
  .subnav {
    gap: 13px;
  }
  .subnav button {
    font-size: 12px;
  }
}
@media (max-width: 360px) {
  .fullOverview {
    display: none;
  }
  .subnav {
    justify-content: space-between;
    gap: 5px;
  }
}

.originLabel span + span {
  display: none;
}
@media (max-width: 550px) {
  .subnav {
    gap: 9px;
    justify-content: space-between;
  }
  .subnav button {
    white-space: nowrap;
    flex-shrink: 0;
    font-size: 12px;
  }
  .subnav .fullOverview,
  .originLabel span:first-child {
    display: none;
  }
  .originLabel span + span {
    display: inline;
  }
}
@media (max-width: 360px) {
  .subnav {
    gap: 7px;
  }
  .subnav button {
    font-size: 11px;
  }
}
</style>
