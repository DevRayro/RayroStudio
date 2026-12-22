<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  RefreshCw,
  Download,
  Search,
  Check,
  Plus,
  Wallet,
  LoaderCircle,
} from '@lucide/vue'
import {
  costFields,
  costProblem,
  costTable,
  labels,
  resultFor,
  rollup,
  sameCosts,
  emptyCosts,
  costCsv,
  type Expense,
  type Costs,
  type CostEntry,
  type CostRow,
} from '../shared/costs'
import { api, download, fmt, stamp } from './state'
import { avatarInsights } from './creator'
import type { Sale, Product } from '../shared/model'
import Modal from './Modal.vue'

const props = defineProps<{
  pid: string
  group: string
  sales: Sale[]
  products: Product[]
  initial: string
  image: (id: string) => string | undefined
}>()
const emit = defineEmits<{ close: [] }>()
type Draft = Record<Expense, string>
const draft = (c?: Costs | null): Draft =>
  Object.fromEntries(costFields.map((k) => [k, c && c[k] ? String(c[k]) : ''])) as Draft
const money = (n: number) => fmt(n, 2) + ' R$'
const fields = ref(draft()),
  costs = ref<CostRow[]>([]),
  target = ref(''),
  bulk = ref(false)
const busy = ref(false),
  loaded = ref(false),
  conflict = ref(false),
  error = ref(''),
  message = ref(''),
  review = ref(false)
const query = ref(''),
  filter = ref('all'),
  take = ref(25),
  chosen = ref<string[]>([])
const table = computed(() => costTable(props.sales, props.products, costs.value))
const totals = computed(() => rollup(table.value))
const current = computed(() => table.value.find((t) => t.id === target.value))
const lastFees = computed(
  () =>
    costs.value
      .filter((x) => x.costs && (x.costs.advance || x.costs.upload) && x.item !== target.value)
      .sort((a, b) => b.updated - a.updated)[0]?.costs,
)
const fold = (s: string) => s.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu, '')
const remaining = computed(() => table.value.filter((i) => !i.costs))
const batchRows = computed(() => remaining.value.filter((i) => chosen.value.includes(i.id)))
const list = computed(() => {
  const q = fold(query.value.trim())
  const pool = bulk.value ? remaining.value : table.value
  return pool.filter((i) => {
    if (q && !fold(i.name + ' ' + i.id).includes(q)) return false
    if (bulk.value) return true
    if (filter.value === 'pending') return !i.costs
    if (filter.value === 'saved') return !!i.costs
    if (filter.value === 'covered') return i.result && i.result.balance >= 0
    if (filter.value === 'gap') return i.result && i.result.balance < 0
    return true
  })
})
const values = computed(() => {
  const x = emptyCosts()
  for (const k of costFields) {
    const text = fields.value[k].trim().replace(/\s/g, '')
    x[k] = /^\d{0,9}$/.test(text) ? Number(text) : NaN
  }
  return x
})
const issue = computed(() => costProblem(values.value))
const typed = computed(() => costFields.some((k) => fields.value[k].trim()))
const changed = computed(
  () =>
    !!(current.value || bulk.value) &&
    (bulk.value
      ? chosen.value.length > 0 || typed.value
      : current.value?.costs
        ? !sameCosts(current.value.costs, values.value)
        : typed.value),
)
const result = computed(() =>
  current.value && !issue.value && (typed.value || current.value.costs)
    ? resultFor(current.value.sales, values.value)
    : null,
)
const latest = computed(() => props.sales.reduce((max, s) => Math.max(s.at, max), 0))
const confirm = ref<'remove' | 'close' | 'back' | ''>('')
const panel = ref<HTMLElement>()
const restored = ref<Draft>()
const batchTotal = computed(() => chosen.value.length * (values.value.advance + values.value.upload))
const pattern: Expense[] = ['upload', 'advance']
watch([filter, query, bulk], () => {
  take.value = 25
  review.value = false
})
watch(
  [fields, chosen],
  () => {
    message.value = ''
    review.value = false
    confirm.value = ''
  },
  { deep: true },
)
function top() {
  void nextTick(() => {
    panel.value?.closest('dialog')?.scrollTo(0, 0)
    panel.value?.closest('article')?.scrollTo(0, 0)
  })
}
function open(item?: CostEntry) {
  if (busy.value) return
  target.value = item?.id || ''
  fields.value = draft(item?.costs)
  restored.value = undefined
  bulk.value = !item
  if (!item) query.value = ''
  chosen.value = []
  confirm.value = ''
  error.value = ''
  conflict.value = false
  message.value = ''
  top()
}
function close(next: 'back' | 'close') {
  if (busy.value) return
  if (changed.value && confirm.value !== next) {
    confirm.value = next
    top()
    return
  }
  if (next === 'close') return emit('close')
  bulk.value = false
  target.value = ''
  conflict.value = false
  error.value = ''
  confirm.value = ''
  review.value = false
  restored.value = undefined
  chosen.value = []
  top()
}
function reuse() {
  const last = lastFees.value
  if (last) for (const key of pattern) fields.value[key] = String(last[key])
}
function toggle(entry: CostEntry) {
  if (busy.value) return
  if (chosen.value.includes(entry.id)) chosen.value = chosen.value.filter((v) => v !== entry.id)
  else if (chosen.value.length < 100) chosen.value.push(entry.id)
}
function choosePage() {
  if (busy.value) return
  const append = list.value.slice(0, take.value).map((i) => i.id)
  chosen.value = [...new Set([...chosen.value, ...append])].slice(0, 100)
}
async function load(initial = false) {
  if (busy.value) return
  const restore = conflict.value,
    prev = fields.value
  busy.value = true
  error.value = ''
  try {
    costs.value = await api<CostRow[]>('item-costs', undefined, props.pid)
    loaded.value = true
    conflict.value = false
    message.value = ''
    if (restore) {
      if (bulk.value) {
        chosen.value = chosen.value.filter((id) => remaining.value.some((c) => c.id === id))
        review.value = false
      } else {
        fields.value = draft(current.value?.costs)
        restored.value = { ...prev }
      }
    }
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
  if (initial && loaded.value && props.initial) {
    const entry = table.value.find((e) => e.id === props.initial)
    if (entry) open(entry)
  }
}
function exportCsv() {
  download(
    new Blob([costCsv(list.value, props.group)], { type: 'text/csv;charset=utf-8' }),
    'Rentabilite-' + props.group + '.csv',
  )
}
async function save(clear = false) {
  if (busy.value || conflict.value || (!clear && (issue.value || (!typed.value && !current.value?.costs))))
    return
  if (clear && confirm.value !== 'remove') {
    confirm.value = 'remove'
    return
  }
  if (bulk.value && (!chosen.value.length || !review.value)) {
    review.value = !!chosen.value.length
    return
  }
  const selection = bulk.value
    ? remaining.value.filter((c) => chosen.value.includes(c.id))
    : current.value
      ? [current.value]
      : []
  if (!selection.length || (bulk.value && chosen.value.length !== selection.length)) return
  const changes = selection.map((row) => ({
    item: row.id,
    version: row.version,
    costs: clear ? null : values.value,
  }))
  error.value = ''
  message.value = ''
  busy.value = true
  confirm.value = ''
  try {
    costs.value = await api<CostRow[]>('item-costs', { changes }, props.pid)
    restored.value = undefined
    if (bulk.value) {
      bulk.value = false
      query.value = ''
      filter.value = 'saved'
      chosen.value = []
      fields.value = draft()
    } else fields.value = draft(current.value?.costs)
    await nextTick()
    message.value = clear
      ? 'Frais retirés. Les ventes sont conservées.'
      : selection.length > 1
        ? 'Frais enregistrés pour ' + selection.length + ' objets.'
        : 'Frais enregistrés.'
    top()
  } catch (e) {
    conflict.value = (e as { status?: number }).status === 409
    error.value = (e as Error).message
    top()
  } finally {
    busy.value = false
  }
}
onMounted(() => load(true))
</script>
<template>
  <Modal title="Rentabilité des objets" wide @close="close('close')">
    <section ref="panel" class="stack costs">
      <div v-if="current || bulk" class="row between">
        <button class="plain" :disabled="busy" @click="close('back')"><ArrowLeft />Tous les objets</button>
        <span class="tag gray">{{
          bulk ? 'Série' : changed ? 'Simulation' : current?.costs ? 'Enregistré' : 'À renseigner'
        }}</span>
      </div>
      <div v-if="confirm === 'back' || confirm === 'close'" class="notice stack" role="alert">
        <strong>Les frais saisis ne sont pas enregistrés.</strong>
        <div class="row wraprow">
          <button @click="confirm = ''">Continuer à modifier</button>
          <button class="danger" @click="close(confirm === 'back' ? 'back' : 'close')">
            Quitter sans enregistrer
          </button>
        </div>
      </div>
      <p v-if="!loaded && busy" class="row"><LoaderCircle class="spin" />Lecture des frais…</p>
      <div v-if="error" class="stack notice" role="alert">
        <strong>{{ error }}</strong>
        <button v-if="conflict || !loaded" :disabled="busy" @click="load(!loaded)">
          <RefreshCw />Recharger les montants
        </button>
        <small v-if="conflict">{{
          bulk
            ? 'La série n’a pas été modifiée. Les objets déjà renseignés seront retirés de la sélection.'
            : 'Tu pourras comparer les nouveaux montants à ta saisie.'
        }}</small>
      </div>
      <div v-if="restored" class="notice stack">
        <b>Les montants du groupe ont été rechargés.</b>
        <div v-for="k of costFields" :key="k" class="row between">
          <small>{{ labels[k] }}</small><b>{{ restored[k] || 0 }} → {{ fields[k] || 0 }} R$</b>
        </div>
        <small>À gauche, ta saisie. À droite, les valeurs du groupe.</small>
        <div class="row wraprow">
          <button
            @click="
              () => {
                if (restored) fields = { ...restored }
                restored = undefined
              }
            "
          >
            Reprendre ma saisie
          </button>
          <button @click="restored = undefined">Garder les valeurs du groupe</button>
        </div>
      </div>
      <div v-if="message" class="row ok" role="status"><Check />{{ message }}</div>
      <template v-if="loaded">
        <div v-if="current" class="row ident">
          <img v-if="image(current.id)" class="largeicon" :src="image(current.id)" alt="" />
          <div class="grow">
            <h3>{{ current.name }}</h3>
            <small>{{ current.id }} · {{ fmt(current.sales.count) }} ventes</small>
          </div>
        </div>
        <div class="source" v-if="!bulk">
          <b>Tout l’historique importé</b>
          <span
            >{{ latest ? 'Dernière vente du groupe le ' + stamp(latest) : 'Aucune vente importée' }}. Les
            filtres de dates et de provenance sont ignorés.</span
          >
        </div>
        <template v-if="!current && !bulk">
          <div v-if="totals.count" class="stack summary">
            <div class="row between wraprow">
              <strong>{{ fmt(totals.count) }} objets avec frais sur {{ fmt(table.length) }}</strong>
              <span class="tag green">{{ fmt(totals.positive) }} à l’équilibre ou en gain</span>
            </div>
            <div class="kpis">
              <div>
                <small>Résultat versé</small
                ><b :class="totals.totals.balance < 0 ? 'negative' : 'positive'">{{
                  money(totals.totals.balance)
                }}</b>
              </div>
              <div>
                <small>Avec les ventes en attente</small><b>{{ money(totals.totals.includingHeld) }}</b>
              </div>
              <div>
                <small>Dépenses</small><b>{{ money(totals.totals.spent) }}</b>
              </div>
              <div>
                <small>Avances remboursées</small><b>{{ money(totals.costs.repaid) }}</b>
              </div>
            </div>
            <small>Totaux du groupe pour les objets renseignés, hors ventes au statut inconnu.</small>
          </div>
          <div v-else class="summary stack">
            <h3>Quels objets ont couvert leurs frais ?</h3>
            <p>
              Choisis un objet ou renseigne les frais de plusieurs masques à la fois. Seuls les objets
              renseignés entrent dans le résultat du groupe.
            </p>
          </div>
          <div class="row wraprow">
            <button class="primary" :disabled="busy" v-if="remaining.length" @click="open()">
              <Plus />Saisir en série
            </button>
            <button @click="exportCsv" :disabled="!list.length || busy"><Download />Exporter la liste</button>
            <button class="icon" title="Relire les frais du groupe" :disabled="busy" @click="load()">
              <RefreshCw :class="{ spin: busy }" />
            </button>
          </div>
        </template>
        <template v-else>
          <div v-if="current" class="kpis">
            <div>
              <small>Net versé</small><b>{{ money(current.sales.released) }}</b>
            </div>
            <div>
              <small>En attente au relevé</small><b>{{ money(current.sales.held) }}</b>
            </div>
          </div>
          <small v-if="current?.sales.unconfirmed"
            >{{ fmt(current.sales.unconfirmed) }} ventes à l’état inconnu exclues du calcul ({{
              money(current.sales.other)
            }}).</small
          >
          <div class="row between wraprow">
            <h3>{{ bulk ? 'Frais par objet' : 'Dépenses et remboursements' }} · R$</h3>
            <button class="plain" v-if="lastFees && !typed" :disabled="busy" @click="reuse">
              Reprendre l’envoi et l’avance ({{ fmt(lastFees.upload) }} + {{ fmt(lastFees.advance) }})
            </button>
          </div>
          <div class="costform">
            <label v-for="k of bulk ? pattern : costFields" :key="k">
              {{ labels[k] }}
              <input
                inputmode="numeric"
                autocomplete="off"
                type="text"
                maxlength="13"
                v-model="fields[k]"
                placeholder="0"
                :disabled="busy"
                :aria-invalid="!Number.isFinite(values[k])"
              />
            </label>
          </div>
          <p v-if="issue" class="warn" role="alert">{{ issue }}</p>
          <small v-if="bulk"
            >Les frais indiqués seront identiques pour chaque objet coché. Seuls les objets sans frais
            enregistrés sont proposés. Les remboursements, la promotion et la création restent à zéro jusqu’à
            leur saisie.</small
          >
          <template v-else-if="current">
            <small
              >Chaque case vide vaut zéro. Saisis les montants cumulés pour cet objet. Compte uniquement les
              remboursements d’avance déjà crédités, séparés du net des ventes.</small
            >
            <div class="row wraprow refs">
              <a :href="avatarInsights(current.id, 90)" target="_blank" rel="noopener noreferrer"
                >Statistiques Roblox <ArrowUpRight
              /></a>
              <a
                href="https://create.roblox.com/docs/marketplace/marketplace-fees-and-commissions"
                target="_blank"
                rel="noopener noreferrer"
                >Frais et avances <ArrowUpRight
              /></a>
            </div>
            <div v-if="result" class="summary stack">
              <div class="kpis">
                <div>
                  <small>Résultat versé</small>
                  <b class="settled" :class="result.balance < 0 ? 'negative' : 'positive'">{{
                    money(result.balance)
                  }}</b>
                </div>
                <div>
                  <small>Avec les ventes en attente</small
                  ><b class="potential">{{ money(result.includingHeld) }}</b>
                </div>
              </div>
              <small
                >Net versé + {{ money(values.repaid) }} remboursés − {{ money(result.spent) }} de dépenses.
                Les ventes en attente sont ajoutées uniquement dans la seconde colonne.</small
              >
              <div class="row between">
                <span>Avance non récupérée</span><strong>{{ money(result.outstanding) }}</strong>
              </div>
              <div class="row between" v-if="result.rate !== null">
                <span>Résultat / dépenses</span><strong>{{ fmt(result.rate, 1) }} %</strong>
              </div>
              <p v-if="result.balance >= 0">Les versements couvrent les dépenses saisies.</p>
              <p v-else-if="result.includingHeld >= 0">
                Les ventes en attente suffiraient à couvrir les dépenses si elles sont versées.
              </p>
              <template v-else>
                <strong
                  >Reste à couvrir après les ventes en attente · {{ money(-result.includingHeld) }}</strong
                >
                <p v-if="result.needed !== null && result.average !== null" class="units">
                  Environ {{ fmt(result.needed) }}
                  {{ result.needed === 1 ? 'vente supplémentaire' : 'ventes supplémentaires' }} au net moyen
                  de {{ money(result.average) }}.
                </p>
                <small v-if="result.needed"
                  >Estimation sur les ventes versées et en attente, sans nouveau remboursement d’avance ni
                  dépense supplémentaire.</small
                >
                <small v-else
                  >Il faut un net moyen positif pour estimer le nombre de ventes nécessaires.</small
                >
              </template>
            </div>
            <small v-if="current.costs">Frais enregistrés le {{ stamp(current.updated) }}.</small>
            <div v-if="confirm === 'remove'" class="notice stack">
              <b>Retirer les frais de cet objet du groupe ?</b>
              <div class="row wraprow">
                <button @click="confirm = ''">Annuler</button>
                <button class="danger" :disabled="busy" @click="save(true)">Confirmer le retrait</button>
              </div>
            </div>
            <div v-else class="row wraprow">
              <button
                class="primary grow"
                :disabled="
                  busy || !!issue || (!changed && !!current.costs) || (!typed && !current.costs) || conflict
                "
                @click="save()"
              >
                <Check />Enregistrer les frais
              </button>
              <button
                v-if="current.costs"
                class="plain danger"
                :disabled="busy || conflict"
                @click="save(true)"
              >
                Retirer
              </button>
            </div>
          </template>
        </template>

        <template v-if="!current">
          <div class="row wraprow">
            <label class="find grow"
              ><Search /><input
                placeholder="Nom ou ID d’un objet"
                aria-label="Rechercher dans les coûts"
                v-model="query"
                type="search"
                maxlength="160"
            /></label>
            <select v-if="!bulk" aria-label="État des frais" v-model="filter">
              <option value="all">Tous les objets</option>
              <option value="pending">À renseigner</option>
              <option value="saved">Frais enregistrés</option>
              <option value="covered">Frais couverts</option>
              <option value="gap">À couvrir</option>
            </select>
          </div>
          <div v-if="bulk" class="stack actions">
            <div class="row wraprow">
              <button :disabled="busy || !list.length || chosen.length >= 100" @click="choosePage">
                Cocher les {{ Math.min(take, list.length) }} visibles
              </button>
              <button class="plain" :disabled="busy || !chosen.length" @click="chosen = []">
                Tout décocher
              </button>
            </div>
            <div class="row between wraprow">
              <strong>{{ chosen.length }} / 100 sélectionnés</strong>
              <strong v-if="typed && !issue">Dépenses · {{ money(batchTotal) }}</strong>
            </div>
            <div class="batch-review" v-if="review" aria-label="Objets choisis">
              <button
                v-for="i of batchRows"
                :key="i.id"
                :disabled="busy"
                @click="toggle(i)"
                :title="'Retirer ' + i.name + ' de la série'"
              >
                <img class="thumb" v-if="image(i.id)" :src="image(i.id)" alt="" /><span class="truncate">{{
                  i.name
                }}</span
                ><span aria-hidden="true">×</span>
              </button>
            </div>
            <small v-if="review"
              >Les {{ chosen.length }} objets cochés recevront chacun {{ money(values.upload) }} de frais
              d’envoi et {{ money(values.advance) }} d’avance. Cette opération enregistre les montants dans
              Rayro sans toucher aux Robux.</small
            >
            <button
              class="primary"
              :disabled="busy || conflict || !!issue || !typed || !chosen.length"
              @click="save()"
            >
              <Check />{{ review ? 'Enregistrer la série' : 'Vérifier la sélection' }}
            </button>
          </div>
          <div v-if="list.length" class="list">
            <button
              v-for="i of list.slice(0, take)"
              :key="i.id"
              class="cost-row"
              :class="{ chosen: bulk && chosen.includes(i.id) }"
              :aria-pressed="bulk ? chosen.includes(i.id) : undefined"
              :disabled="busy || (bulk && chosen.length >= 100 && !chosen.includes(i.id))"
              @click="bulk ? toggle(i) : open(i)"
            >
              <img v-if="image(i.id)" class="thumb" :src="image(i.id)" alt="" loading="lazy" /><span
                v-else
                class="thumb"
                ><Wallet
              /></span>
              <span class="truncate"
                ><b>{{ i.name }}</b
                ><small>{{ money(i.sales.released) }} versés</small></span
              >
              <span v-if="!bulk" class="end">
                <template v-if="i.result">
                  <strong :class="i.result.balance < 0 ? 'negative' : 'positive'">{{
                    money(i.result.balance)
                  }}</strong>
                  <small>Résultat versé</small>
                </template>
                <small v-else>À renseigner</small>
              </span>
              <span v-if="bulk" class="tick"><Check v-if="chosen.includes(i.id)" /></span>
              <ChevronRight v-else />
            </button>
            <button v-if="list.length > take" @click="take += 25">
              Afficher la suite · {{ list.length - take }}
            </button>
          </div>
          <small v-else>Aucun objet pour cette sélection.</small>
        </template>
      </template>
    </section>
  </Modal>
</template>
<style scoped>
.costs {
  gap: 14px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  min-width: 0;
}
.source,
.summary,
.notice,
.actions {
  background: var(--light);
  padding: 16px;
  border-radius: 14px;
  min-width: 0;
  gap: 12px;
}
.actions,
.summary {
  background: #f6f5ff;
}
.notice {
  background: #fff5e3;
  color: #8f4e0a;
}
.refs {
  gap: 10px 24px;
  font-size: 13px;
}
.refs svg {
  width: 14px;
  height: 14px;
}
.source {
  display: grid;
  gap: 4px;
  padding: 12px;
  font-size: 13px;
}
.source span,
.summary small,
.costs small {
  line-height: 1.55;
}
.source span {
  color: var(--muted);
}
.kpis,
.costform {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.kpis div {
  display: grid;
  align-content: space-between;
  gap: 5px;
}
.kpis b {
  font:
    800 21px Manrope,
    sans-serif;
  letter-spacing: -0.03em;
  overflow-wrap: anywhere;
}
.kpis b:not(.negative, .positive) {
  color: var(--ink);
}
.costform label {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
input[aria-invalid='true'] {
  border-color: #bb314c;
}
.list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
}
.cost-row {
  display: flex;
  width: 100%;
  padding: 10px 5px;
  border: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 8px;
  justify-content: flex-start;
  text-align: left;
  gap: 12px;
}
.cost-row:hover,
.chosen {
  background: #f6f5ff;
}
.cost-row .truncate {
  display: grid;
  flex: 1;
}
.cost-row .truncate > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.cost-row svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.cost-row .end {
  text-align: right;
  max-width: 42%;
  overflow-wrap: anywhere;
}
.cost-row small {
  display: block;
  font-weight: 500;
  font-size: 12px;
}
.batch-review {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 5px;
  max-height: 180px;
  overflow: auto;
}
.batch-review button {
  font-size: 12px;
  padding: 4px 8px;
  min-width: 0;
}
.batch-review .thumb {
  width: 27px;
  height: 27px;
  flex-shrink: 0;
}
.batch-review button span:last-child {
  margin-left: auto;
  font-size: 16px;
}
.largeicon {
  width: clamp(54px, 16vw, 76px);
  aspect-ratio: 1;
  flex: none;
  object-fit: contain;
  background: #f7f7fb;
  border-radius: 14px;
}
.ident .grow {
  min-width: 0;
}
.ident h3 {
  overflow-wrap: anywhere;
}
.find {
  position: relative;
  min-width: 160px;
}
.find svg {
  position: absolute;
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 18px;
  color: var(--muted);
}
.find input {
  padding-left: 34px;
}
select {
  max-width: 100%;
  width: auto;
}
.tick {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1px solid #d5d3ea;
  border-radius: 6px;
  flex-shrink: 0;
}
.chosen .tick {
  background: var(--purple);
  color: white;
  border-color: transparent;
}
.ok {
  padding: 10px 13px;
  border-radius: 10px;
  background: #e8f9f2;
  color: #176447;
}
.costs button {
  white-space: normal;
}
.costs .cost-row {
  white-space: normal;
}
@media (max-width: 620px) {
  .costs {
    font-size: 13px;
    gap: 12px;
  }
  .kpis b {
    font-size: 17px;
  }
  .cost-row {
    gap: 7px;
    padding: 10px 0;
    font-size: 12px;
  }
  .cost-row small {
    font-size: 11px;
  }
  .cost-row .thumb {
    width: 32px;
    height: 32px;
  }
  .summary,
  .notice,
  .actions {
    padding: 12px;
    gap: 10px;
  }
  .kpis,
  .costform {
    gap: 10px;
  }
  .kpis small,
  .costs label {
    font-size: 12px;
  }
  .costs button {
    font-size: 12px;
  }
  .cost-row > svg {
    display: none;
  }
}
</style>
