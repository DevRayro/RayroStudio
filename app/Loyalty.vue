<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  Download,
  ArrowRight,
  Image as Picture,
  Users,
  RotateCcw,
  Gamepad2,
  ChevronRight,
  CircleHelp,
} from '@lucide/vue'
import {
  windows,
  indexBuyers,
  analyze,
  loyaltyCsv,
  delayLabel,
  type Horizon,
  type Slice,
} from '../shared/loyalty'
import type { Sale, Game } from '../shared/model'
import { download, fmt } from './state'
const props = defineProps<{
  rows: Sale[]
  history: Sale[]
  through: number
  image: (id: string) => string | undefined
  games: Record<string, Game>
  group: string
}>()
const emit = defineEmits<{ item: [id: string] }>()
const table = computed(() => indexBuyers(props.rows, props.history, props.through))
const days = ref<Horizon>(7)
const month = ref('')
const mode = ref<'rate' | 'count' | 'net'>('rate')
const focus = ref<'follow' | 'origins' | 'channels'>('follow')
const limit = ref(6)
const breakdown = ref<HTMLElement>()
const grid = ref<HTMLElement>()
const detail = computed(() =>
  analyze(
    month.value ? table.value.months.get(month.value) || [] : table.value.buyers,
    props.through,
    days.value,
    true,
  ),
)
const stats = computed(() => detail.value.stats)
const list = computed(() => detail.value[focus.value])
const columns = [
  ['follow', 'Achats suivants'],
  ['origins', 'Premier objet'],
  ['channels', 'Provenance'],
] as const
const name = (m: string) =>
  m
    ? new Date(m + '-01T00:00:00Z').toLocaleDateString('fr-FR', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : 'Tous les mois'
const horizon = (d: number) => (d === 1 ? '24 h' : d + ' j')
const ratio = (s: Slice) => (s.ratio === undefined ? '—' : fmt(s.ratio, 2) + ' %')
const label = (s: Slice) =>
  s.mature ? (mode.value === 'rate' ? ratio(s) : fmt(mode.value === 'count' ? s.again : s.net)) : '—'
const maximum = computed(() =>
  Math.max(0.00001, ...table.value.periods.flatMap((p) => [...p.points.values()].map(score))),
)
function score(s: Slice) {
  return mode.value === 'rate' ? s.ratio || 0 : mode.value === 'net' ? s.net : s.again
}
function describe(s: Slice) {
  return !s.mature
    ? 'Suivi trop court'
    : fmt(s.again) + ' sur ' + fmt(s.mature) + ' acheteurs · ' + ratio(s) + ' · ' + fmt(s.net) + ' R$'
}
async function pick(m: string, n: Horizon) {
  month.value = m
  days.value = n
  await nextTick()
  if (matchMedia('(max-width: 950px)').matches) {
    breakdown.value?.focus({ preventScroll: true })
    breakdown.value?.scrollIntoView({ block: 'start' })
  }
}
function back() {
  const el =
    grid.value?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ||
    grid.value?.querySelector<HTMLButtonElement>('button')
  el?.focus({ preventScroll: true })
  el?.scrollIntoView({ block: 'center' })
}
function exportWindows() {
  download(
    new Blob([loyaltyCsv(table.value.periods, props.through)], { type: 'text/csv;charset=utf-8' }),
    'Fidelite-' + props.group + '.csv',
  )
}
function imageFor(x: { item: string }) {
  return focus.value === 'channels' ? props.games[x.item]?.image : props.image(x.item)
}
function labelFor(x: { item: string; name: string }) {
  if (focus.value !== 'channels') return x.name
  if (/^\d+$/.test(x.item)) return props.games[x.item]?.name || (x.name !== 'Jeu' ? x.name : 'Lieu ' + x.item)
  return x.item === 'Autre' ? 'Non précisée' : x.item
}
watch(table, () => {
  month.value = ''
  limit.value = 6
})
watch([days, month, focus], () => (limit.value = 6))
</script>
<template>
  <div class="stack loyalty">
    <section class="card pad stack tight">
      <div class="row between wraprow">
        <div>
          <h2>Combien d’acheteurs reviennent ?</h2>
          <p>
            Les filtres portent sur le premier achat observé. Les achats suivants couvrent tout le groupe,
            même après la période choisie.
          </p>
        </div>
        <button @click="exportWindows" :disabled="!table.periods.length">
          <Download />Exporter le suivi
        </button>
      </div>
      <div v-if="!table.buyers.length" class="empty">
        <Users />Aucun premier achat identifiable dans cette sélection.
      </div>
      <template v-else>
        <div class="row between wraprow metricsTop">
          <label class="sr-only" for="first-month">Mois du premier achat</label>
          <select id="first-month" v-model="month" aria-label="Mois du premier achat">
            <option value="">Tous les mois</option>
            <option v-for="p in table.periods" :key="p.month" :value="p.month">{{ name(p.month) }}</option>
          </select>
          <div class="periods" role="group" aria-label="Durée du suivi">
            <button v-for="n in windows" :key="n" :aria-pressed="days === n" @click="days = n">
              {{ horizon(n) }}
            </button>
          </div>
        </div>
        <div class="stats">
          <div>
            <small>Suivi complet</small><b class="num">{{ fmt(stats.mature) }}</b
            ><small>sur {{ fmt(stats.buyers) }} acheteurs</small>
          </div>
          <div class="primaryMetric">
            <small>Nouvel achat</small><b class="num">{{ ratio(stats) }}</b
            ><small>{{ fmt(stats.again) }} acheteur{{ stats.again === 1 ? '' : 's' }}</small>
          </div>
          <div>
            <small>Net des rachats</small><b class="num">{{ stats.mature ? fmt(stats.net) + ' R$' : '—' }}</b
            ><small>{{ fmt(stats.count) }} vente{{ stats.count === 1 ? '' : 's' }}</small>
          </div>
          <div>
            <small>Délai médian</small><b class="num">{{ delayLabel(stats.median) }}</b
            ><small>jusqu’au 2ᵉ achat</small>
          </div>
        </div>
        <p role="status" v-if="!stats.mature" class="explain">
          Aucun acheteur n’a encore {{ horizon(days) }} de suivi. Choisis un délai plus court ou élargis la
          période.
        </p>
        <p role="status" v-else class="explain">
          {{ fmt(stats.buyers - stats.mature) }} acheteur{{
            stats.buyers - stats.mature === 1 ? ' écarté' : 's écartés'
          }}
          faute de recul jusqu’au
          {{ new Date(through).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) }}.<template
            v-if="days > 1 && stats.again"
          >
            Parmi les {{ fmt(stats.again) }} qui ont racheté, {{ fmt(stats.afterDay) }} ont passé au moins une
            commande 24 h ou plus après la première.</template
          >
        </p>
      </template>
    </section>
    <div v-if="table.periods.length" class="both">
      <section class="card pad stack">
        <div class="row between wraprow switches">
          <h2>Par mois d’arrivée</h2>
          <select v-model="mode" aria-label="Mesure de fidélité">
            <option value="rate">Taux de rachat</option>
            <option value="count">Acheteurs revenus</option>
            <option value="net">Net des rachats (R$)</option>
          </select>
        </div>
        <div class="matrix" ref="grid">
          <div class="cells labels">
            <small>1ᵉʳ achat</small><b v-for="n in windows" :key="n">{{ horizon(n) }}</b>
          </div>
          <div class="cells" v-for="r in table.periods" :key="r.month">
            <span
              >{{ name(r.month) }}<small>{{ fmt(r.points.get(1)!.buyers) }} achet.</small></span
            >
            <button
              v-for="[n, s] in r.points"
              :key="n"
              :aria-label="name(r.month) + ' · ' + horizon(n) + ' · ' + describe(s)"
              :title="describe(s)"
              :aria-pressed="month === r.month && days === n"
              @click="pick(r.month, n)"
              :data-period="r.month"
              :data-days="n"
              :style="{
                background: !s.mature
                  ? 'var(--bg)'
                  : 'rgba(96,68,237,' + (0.04 + (0.4 * Math.max(0, score(s))) / maximum) + ')',
                color: 'var(--ink)',
              }"
            >
              {{ label(s) }}
            </button>
          </div>
        </div>
        <small
          >Sélectionne une case pour afficher son détail. Un tiret indique un suivi incomplet pour tout le
          mois. Les colonnes sont cumulatives et ne s’additionnent pas.</small
        >
        <button v-if="month" class="plain" @click="month = ''"><RotateCcw />Revenir à tous les mois</button>
      </section>
      <section
        class="card pad stack tight breakdown"
        ref="breakdown"
        tabindex="-1"
        aria-labelledby="loyalty-title"
      >
        <div class="row between wraprow">
          <h2 id="loyalty-title">{{ name(month) }} · {{ horizon(days) }}</h2>
          <span class="tag">{{ fmt(stats.again) }} sur {{ fmt(stats.mature) }}</span>
        </div>
        <p v-if="stats.mature" class="summary" role="status">
          {{ ratio(stats) }} de rachat · {{ fmt(stats.net) }} R$
          <template v-if="stats.median !== undefined"> · Médiane {{ delayLabel(stats.median) }}</template>
        </p>
        <p v-else role="status">Suivi trop court pour calculer ce taux.</p>
        <button class="back plain" @click="back"><RotateCcw />Revenir au tableau</button>
        <div class="categories" role="group" aria-label="Détail des rachats">
          <button v-for="d in columns" :key="d[0]" :aria-pressed="focus === d[0]" @click="focus = d[0]">
            {{ d[1] }}
          </button>
        </div>
        <p v-if="focus === 'origins'">
          Premier objet des acheteurs revenus. Les achats initiaux simultanés de plusieurs objets sont exclus
          de ce classement.
        </p>
        <p v-else>
          {{
            focus === 'channels'
              ? 'Canaux et lieux des achats suivants.'
              : 'Objets achetés après le premier achat.'
          }}
          Un acheteur peut apparaître dans plusieurs lignes.
        </p>
        <small v-if="!list.length" class="empty">Aucun rachat mesurable sur cette durée.</small>
        <div v-for="x in list.slice(0, limit)" :key="x.item" class="row entry">
          <img v-if="imageFor(x)" :src="imageFor(x)" alt="" class="thumb" loading="lazy" />
          <div v-else class="thumb emptyIcon"><Gamepad2 v-if="focus === 'channels'" /><Picture v-else /></div>
          <div class="grow">
            <b :title="labelFor(x)" class="truncate">{{ labelFor(x) }}</b>
            <small
              >{{ fmt(x.buyers) }} acheteur{{ x.buyers !== 1 ? 's' : ''
              }}<template v-if="focus !== 'origins'">
                · {{ fmt(x.count) }} achat{{ x.count !== 1 ? 's' : '' }}</template
              ></small
            >
          </div>
          <button
            class="plain"
            :aria-label="'Analyser le premier objet · ' + x.name"
            v-if="focus === 'origins'"
            @click="emit('item', x.item)"
          >
            <ChevronRight />
          </button>
          <strong v-else>{{ fmt(x.net) }} R$</strong>
        </div>
        <button v-if="list.length > limit" @click="limit += 8">Voir plus<ArrowRight /></button>
      </section>
    </div>
    <details class="card pad math">
      <summary><CircleHelp /> Comment lire ces chiffres ?</summary>
      <p>
        Le suivi commence au premier achat non annulé d’un acheteur dans l’historique importé. Des mois
        manquants peuvent masquer des achats antérieurs. Si deux transactions ont exactement la même heure au
        millième de seconde, elles forment un seul point de départ.
      </p>
      <p>
        Seuls les acheteurs qui ont toute la durée de suivi jusqu’à la dernière transaction importée entrent
        dans le taux. Pour chaque délai, le nombre d’acheteurs ayant racheté est divisé par le nombre
        d’acheteurs observables sur cette durée. Le délai médian concerne ceux qui ont racheté.
      </p>
      <p>
        Les montants excluent la première commande et les annulations. Ils comprennent les Robux en attente.
        Toutes les périodes sont en UTC. {{ fmt(table.excluded) }} transaction{{
          table.excluded === 1 ? ' exclue' : 's exclues'
        }}
        dans la sélection faute d’identifiant d’acheteur. Les exports contiennent uniquement des totaux.
      </p>
    </details>
  </div>
</template>
<style scoped>
.loyalty {
  font-size: 14px;
}
.loyalty p {
  font-size: 13px;
  line-height: 1.55;
  color: var(--muted);
  max-width: 76ch;
}
.loyalty h2 + p {
  margin-top: 5px;
}
.metricsTop {
  margin-top: 8px;
}
.metricsTop select,
.switches select {
  max-width: 100%;
  width: auto;
  font-size: 13px;
}
.periods,
.categories {
  display: flex;
  padding: 4px;
  gap: 4px;
  background: var(--bg);
  border-radius: 11px;
}
.periods button,
.categories button {
  flex-grow: 1;
  background: none;
  box-shadow: none;
  padding: 6px 12px;
  border: 0;
  color: var(--muted);
  min-height: 34px;
}
.periods [aria-pressed='true'],
.categories [aria-pressed='true'] {
  background: white;
  color: var(--purple);
  box-shadow: 0 1px 5px #18183611;
}
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin: 6px 0;
}
.stats > div {
  background: var(--bg);
  padding: 17px;
  border-radius: 13px;
  min-width: 0;
}
.stats b {
  display: block;
  font-size: clamp(21px, 2.1vw, 30px);
  margin: 7px 0;
  overflow-wrap: anywhere;
}
.stats .primaryMetric {
  background: var(--light);
  color: var(--purple);
}
.explain {
  padding: 9px 12px;
  border-left: 3px solid #ccc2fd;
}
.both {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.breakdown {
  scroll-margin-top: 85px;
}
.breakdown .summary {
  color: var(--ink);
  font-weight: 600;
}
.back.plain {
  display: none;
}
.cells {
  display: grid;
  grid-template-columns: 1.2fr repeat(4, minmax(0, 1fr));
  gap: 6px;
  font-size: 13px;
  align-items: center;
  margin-bottom: 6px;
  text-align: center;
}
.cells span,
.cells small:first-child {
  text-align: left;
}
.cells span {
  font-size: 12px;
  font-weight: 650;
}
.cells span small {
  display: block;
  font-weight: 450;
}
.cells button {
  min-width: 0;
  min-height: 44px;
  padding: 4px 2px;
  font-size: 13px;
  letter-spacing: -0.02em;
  border: 1px solid transparent;
  box-shadow: none;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cells button[aria-pressed='true'],
.cells button:hover {
  border-color: var(--purple);
  box-shadow: inset 0 0 0 1px var(--purple);
}
.categories button {
  font-size: 12px;
  padding: 6px 4px;
}
.entry {
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.entry .grow {
  min-width: 0;
}
.entry .plain {
  height: 40px;
  min-width: 38px;
}
.back.plain {
  min-height: 36px;
}
.entry .truncate {
  display: block;
}
.entry strong {
  white-space: nowrap;
  font-size: 13px;
}
.emptyIcon {
  display: grid;
  place-items: center;
}
.math summary {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 650;
  cursor: pointer;
}
.math p {
  margin: 10px 0;
}
.math p:last-child {
  margin-bottom: 0;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
@media (max-width: 950px) {
  .both {
    grid-template-columns: 1fr;
  }
  .back.plain {
    display: inline-flex;
    align-self: flex-start;
    font-size: 12px;
  }
}
@media (max-width: 680px) {
  .periods,
  .metricsTop select {
    width: 100%;
  }
  .periods button {
    padding: 5px;
    min-height: 39px;
  }
  .categories button {
    min-height: 38px;
  }
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }
  .stats > div {
    padding: 12px;
  }
  .stats small {
    font-size: 11px;
  }
  .stats b {
    font-size: 21px;
  }
  .cells {
    gap: 4px;
    font-size: 11px;
    grid-template-columns: minmax(57px, 1.16fr) repeat(4, minmax(0, 1fr));
  }
  .cells button {
    font-size: 11px;
    letter-spacing: -0.04em;
    border-radius: 7px;
  }
  .cells span,
  .cells span small {
    font-size: 10px;
  }
  .categories button {
    font-size: 11px;
  }
  .breakdown .thumb {
    width: 36px;
    height: 36px;
  }
}
@media (max-width: 365px) {
  .cells button {
    font-size: 10px;
  }
  .matrix {
    margin-inline: -6px;
  }
  .stats > div {
    padding: 10px;
  }
  .stats b {
    font-size: 18px;
  }
  .categories button {
    font-size: 10px;
  }
}
</style>
