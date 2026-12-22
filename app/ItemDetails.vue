<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight, ChevronRight, Download } from '@lucide/vue'
import { audience, performanceOf, pricing } from '../shared/insights'
import { by, day, escapeCsv } from '../shared/sales'
import type { Sale } from '../shared/model'
import { fmt, download } from './state'

const props = defineProps<{
  item: string
  rows: Sale[]
  history: Sale[]
  start: number
  end: number
  scope: Sale[]
  image: (id: string) => string | undefined
}>()
const emit = defineEmits<{ select: [id: string] }>()
const tabs = ['Bilan', 'Prix', 'Acheteurs', 'Comparer']
const tab = ref('Bilan'),
  rival = ref('')
const bands = computed(() => pricing(props.rows))
const buyers = computed(() => audience(props.item, props.rows, props.history, props.start, props.end))
const peers = computed(() =>
  [...by(props.scope, (r) => r.item)]
    .filter(([id]) => id !== props.item)
    .map(([id, rows]) => ({ id, name: rows[0].name, rows }))
    .sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name)),
)
const peer = computed(() => peers.value.find((x) => x.id === rival.value) || peers.value[0])
const left = computed(() => performanceOf(props.rows))
const right = computed(() => performanceOf(peer.value?.rows || []))
const metrics = [
  ['net', 'Revenus nets', ' R$'],
  ['count', 'Ventes', ''],
  ['buyers', 'Acheteurs', ''],
  ['average', 'Net par vente', ' R$'],
  ['netPerBuyer', 'Net par acheteur', ' R$'],
  ['median', 'Prix médian', ' R$'],
  ['days', 'Jours avec ventes', ''],
  ['gameShare', 'Part en jeu', ' %'],
] as const
const num = (n: number | null, suffix = '') => (n === null ? '—' : fmt(n, 1) + suffix)
const dates = (d: string) =>
  new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const percent = (n: number, d: number) => (d ? num((100 * n) / d, ' %') : '—')
function csv() {
  if (!peer.value) return
  const rows = [
    ['Indicateur', props.rows[0]?.name || props.item, peer.value.name],
    ['ID', props.item, peer.value.id],
    ...metrics.map(([k, label, unit]) => [label + unit, left.value[k], right.value[k]]),
  ]
  download(
    new Blob(['\ufeff' + rows.map((row) => row.map(escapeCsv).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
    'Comparaison-' +
      props.item +
      '-' +
      peer.value.id +
      '-' +
      day(props.start) +
      '-' +
      day(props.end - 1) +
      '.csv',
  )
}
</script>
<template>
  <div class="stack details">
    <div class="tabs sub" role="group" aria-label="Analyse par objet">
      <button
        v-for="name in tabs"
        :key="name"
        :class="{ active: tab === name }"
        :aria-pressed="tab === name"
        @click="tab = name"
      >
        {{ name }}
      </button>
    </div>
    <template v-if="tab === 'Bilan'">
      <slot />
      <div v-if="left.best" class="row wraprow milestones">
        <small
          >Meilleur jour · <b>{{ dates(left.best.date) }} · {{ fmt(left.best.net) }} R$</b></small
        >
        <small
          >Heure de pointe · <b>{{ left.peak }} h UTC</b></small
        >
        <small
          >Jours avec vente · <b>{{ left.days }}</b></small
        >
      </div>
    </template>
    <template v-else-if="tab === 'Prix'">
      <div class="numbers">
        <div>
          <small>Prix minimum payé</small><b>{{ num(bands.min, ' R$') }}</b>
        </div>
        <div>
          <small>Prix médian payé</small><b>{{ num(bands.median, ' R$') }}</b>
        </div>
        <div>
          <small>Prix maximum payé</small><b>{{ num(bands.max, ' R$') }}</b>
        </div>
        <div>
          <small>Net / brut connu</small><b>{{ num(bands.ratio, ' %') }}</b>
        </div>
      </div>
      <div v-if="bands.known" class="stack tight">
        <h3>Prix observés sur les relevés</h3>
        <div class="priceLine headingrow">
          <span>Prix</span><span>Ventes</span><span>Brut</span><span>Net</span>
        </div>
        <div class="priceLine" v-for="p in bands.bands" :key="p.price">
          <b>{{ fmt(p.price) }} R$</b>
          <span class="row"
            ><i :style="{ width: (100 * p.count) / bands.bands[0].count + '%' }" />{{ fmt(p.count) }}</span
          >
          <span>{{ fmt(p.gross) }} R$</span><strong>{{ fmt(p.net) }} R$</strong>
        </div>
      </div>
      <p class="note">
        {{ fmt(bands.known) }} ventes avec prix connu et {{ fmt(bands.missing) }} sans prix. Le calcul du
        ratio ne porte que sur les ventes au prix renseigné. Les remboursements sont exclus.
      </p>
    </template>
    <template v-else-if="tab === 'Acheteurs'">
      <div class="numbers">
        <div>
          <small>Uniques</small><b>{{ fmt(buyers.people) }}</b>
        </div>
        <div>
          <small>Déjà vus avant</small><b>{{ fmt(buyers.prior) }}</b>
        </div>
        <div>
          <small>Première apparition</small><b>{{ fmt(buyers.first) }}</b>
        </div>
        <div>
          <small>Plusieurs objets</small><b>{{ percent(buyers.cross, buyers.people) }}</b>
        </div>
      </div>
      <h3>Autres achats de ces clients sur la période</h3>
      <div v-if="buyers.also.length" class="stack tight">
        <button
          class="match row"
          :disabled="!peers.some((x) => x.id === item.id)"
          v-for="item in buyers.also.slice(0, 8)"
          :key="item.id"
          @click="
            () => {
              rival = item.id
              tab = 'Comparer'
            }
          "
        >
          <img v-if="image(item.id)" :src="image(item.id)" class="thumb" alt="" /><b class="truncate grow">{{
            item.name
          }}</b>
          <span>{{ fmt(item.buyers) }} · {{ percent(item.buyers, buyers.people) }}</span
          ><ChevronRight />
        </button>
      </div>
      <small v-else>Aucun autre achat identifié pour cette sélection.</small>
      <p class="note">
        Les achats des mêmes personnes sont rapprochés sur tous les canaux du groupe. Une première apparition
        dépend de l’historique disponible.
        <span v-if="buyers.missing">{{ fmt(buyers.missing) }} ventes sans identifiant ont été exclues.</span>
      </p>
    </template>
    <template v-else>
      <template v-if="peer">
        <div class="row">
          <select
            aria-label="Comparer avec"
            :value="peer.id"
            @change="rival = ($event.target as HTMLSelectElement).value"
            class="grow"
          >
            <option v-for="p in peers" :key="p.id" :value="p.id">{{ p.name }}</option></select
          ><button title="Exporter la comparaison" @click="csv"><Download />CSV</button>
        </div>
        <div class="comparison">
          <div class="pairhead">
            <span />
            <div v-for="p in [{ id: item, name: rows[0]?.name }, peer]" :key="p.id">
              <img class="thumb" v-if="image(p.id)" :src="image(p.id)" alt="" /><b>{{ p.name }}</b>
            </div>
          </div>
          <div v-for="[key, label, unit] in metrics" :key="key" class="pairrow">
            <span>{{ label }}</span>
            <b
              v-for="(v, n) in [left, right]"
              :key="n"
              :class="{
                emphasis:
                  v[key] !== null && (v[key] ?? 0) > (n ? (left[key] ?? Infinity) : (right[key] ?? Infinity)),
              }"
              >{{ num(v[key], unit) }}</b
            >
          </div>
        </div>
        <small
          >Comparaison sur les mêmes dates, canaux et états. La part en jeu est calculée sur les ventes dont
          le canal est connu.</small
        >
        <button @click="emit('select', peer.id)">Analyser {{ peer.name }} <ArrowRight /></button>
      </template>
      <p v-else class="note">Aucun autre objet sur la période avec ces filtres.</p>
    </template>
  </div>
</template>
<style scoped>
.details {
  gap: 15px;
  min-width: 0;
}
.sub {
  width: 100%;
}
.sub button {
  flex: 1;
}
.milestones {
  justify-content: space-between;
  padding: 12px 0 0;
  border-top: 1px solid var(--border);
}
.milestones b {
  color: var(--ink);
}
.numbers {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.numbers div {
  background: #f6f7fa;
  border-radius: 12px;
  padding: 14px;
}
.numbers b {
  display: block;
  font:
    760 19px Manrope,
    sans-serif;
  letter-spacing: -0.03em;
  margin-top: 5px;
}
.priceLine {
  display: grid;
  grid-template-columns: 1fr 1.6fr 1fr 1fr;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid var(--border);
  padding: 9px 0;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.priceLine i {
  height: 6px;
  border-radius: 6px;
  background: #7660eb;
}
.priceLine span:nth-child(n + 3),
.priceLine strong {
  text-align: right;
}
.headingrow {
  color: var(--muted);
  font-size: 12px;
  font-weight: 650;
}
.match {
  justify-content: flex-start;
  text-align: left;
}
.match span {
  font-weight: 550;
  white-space: nowrap;
  color: var(--muted);
}
.pairhead,
.pairrow {
  display: grid;
  grid-template-columns: 1.05fr 1fr 1fr;
  align-items: center;
  gap: 9px;
  text-align: right;
  font-size: 13px;
  padding: 11px 6px;
}
.pairhead div {
  display: grid;
  justify-items: end;
  overflow-wrap: anywhere;
  gap: 7px;
  min-width: 0;
}
.pairrow {
  border-top: 1px solid #eeeff5;
  font-variant-numeric: tabular-nums;
}
.pairrow span {
  text-align: left;
  color: var(--muted);
}
.emphasis {
  color: var(--purple);
}
@media (max-width: 640px) {
  .sub button {
    font-size: 11.5px;
    padding: 6px 5px;
  }
  .numbers {
    grid-template-columns: 1fr 1fr;
  }
  .priceLine {
    font-size: 12px;
    gap: 6px;
    grid-template-columns: 0.94fr 1.1fr 1fr 1fr;
  }
  .priceLine .row {
    gap: 3px;
  }
  .pairrow,
  .pairhead {
    font-size: 12px;
    gap: 5px;
  }
  .match {
    padding: 9px 8px;
  }
}
@media (max-width: 360px) {
  .sub {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .priceLine i {
    display: none;
  }
}
</style>
