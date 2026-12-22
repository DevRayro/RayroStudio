<script setup lang="ts">
import { computed, ref, shallowRef, onMounted, onBeforeUnmount } from 'vue'
import {
  ArrowUpRight,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  ArrowLeft,
  Check,
  X,
  LoaderCircle,
} from '@lucide/vue'
import type { Profile } from '../shared/model'
import { api, current, fmt, notify, sharedMedia } from './state'
import { inspectReports, nextRows, overlapping, type Preflight } from './reportFiles'
import Modal from './Modal.vue'
const props = defineProps<{ group: Profile; syncing: boolean; info: string; problem: string }>()
const emit = defineEmits<{ close: []; sync: []; access: []; refresh: [review: boolean] }>()
const docs = shallowRef<Preflight[]>([])
const pasted = ref('')
const error = ref('')
const reading = ref('')
const sending = ref(false)
const started = ref(false)
const finished = ref(false)
const review = ref(false)
const unconfirmed = ref(false)
const skipped = ref<string[]>([])
const repeats = ref(0)
const progress = ref({ doc: 0, row: 0, done: 0, added: 0, updated: 0, checked: 0 })
const busy = computed(() => props.syncing || !!reading.value || sending.value)
const total = computed(() => docs.value.reduce((n, f) => n + f.rows.length, 0))
const conflicts = computed(() => overlapping(docs.value))
const unknown = computed(() => docs.value.some((f) => !f.identified))
const message = computed(() => {
  const p = progress.value
  return (
    fmt(p.added) +
    ' ajoutée' +
    (p.added === 1 ? '' : 's') +
    ' · ' +
    fmt(p.updated) +
    ' mise' +
    (p.updated === 1 ? '' : 's') +
    ' à jour' +
    (p.checked ? ' · ' + fmt(p.checked) + ' relevé' + (p.checked === 1 ? ' vérifié' : 's vérifiés') : '')
  )
})
const label = (v: string) =>
  new Date(v + 'T00:00:00Z').toLocaleDateString('fr-FR', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
let live = true
onBeforeUnmount(() => {
  live = false
  docs.value = []
  pasted.value = ''
})
onMounted(() => {
  const data = sharedMedia.value
  if (data?.reports?.length) {
    sharedMedia.value = undefined
    void add(data.reports)
  }
})
function close() {
  if (busy.value) return
  if (started.value) emit('refresh', review.value)
  emit('close')
}
function reset() {
  if (busy.value || started.value) return
  docs.value = []
  error.value = ''
  repeats.value = 0
}
function remove(doc: Preflight) {
  if (busy.value || started.value) return
  docs.value = docs.value.filter((d) => d !== doc)
  if (!docs.value.length) reset()
}
async function pasteReport() {
  const raw = pasted.value.trim()
  pasted.value = ''
  if (/ROBLOSECURITY|DO-NOT-SHARE|WARNING:-|#acces=|[?&](?:access_token|auth|token)=/i.test(raw)) {
    error.value = 'Les cookies Roblox sont refusés. Copie uniquement la liste des ventes.'
    return
  }
  if (!raw.startsWith('{') && !raw.startsWith('[')) {
    error.value = 'Colle uniquement la réponse JSON des ventes Roblox.'
    return
  }
  await add([new File([raw], 'Transactions.json', { type: 'application/json' })])
}
async function add(files: FileList | File[] | null) {
  if (!files?.length || busy.value || started.value) return
  reset()
  try {
    reading.value = 'Lecture des fichiers'
    const result = await inspectReports([...files], props.group.group, (n, count) => {
      reading.value = 'Vérification du fichier ' + n + ' sur ' + count
    })
    if (!live) return
    docs.value = result.docs
    repeats.value = result.repetitions
  } catch (e) {
    error.value = (e as Error).message + ' Aucune vente envoyée.'
  } finally {
    reading.value = ''
  }
}
function choose(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const list = Array.from(input.files || [])
  input.value = ''
  void add(list)
}
async function save() {
  if (busy.value || !total.value || conflicts.value.size || finished.value) return
  const group = props.group.id
  started.value = sending.value = true
  error.value = ''
  const p = progress.value
  const active = () => live && current.value === group
  try {
    while (active() && p.doc < docs.value.length) {
      const doc = docs.value[p.doc]
      while (p.row < doc.rows.length) {
        if (!active()) return
        const chunk = nextRows(doc.rows, p.row)
        if (!chunk.length) throw Error('Une ligne dépasse la taille maximale.')
        const result = await api<{ count: number; added: number; updated: number }>('sales', chunk, group)
        if (result.count !== chunk.length) throw Error('Confirmation du serveur incomplète.')
        p.added += result.added
        p.updated += result.updated
        p.done += chunk.length
        p.row += chunk.length
      }
      if (doc.proof && active()) {
        try {
          const r = await api('sales/reports', { action: 'check', ...doc.proof }, group)
          p.checked++
          if (r.candidates.length && !r.preferred) review.value = true
        } catch (e) {
          if ((e as { status?: number }).status !== 409) throw e
          skipped.value.push(doc.proof.month)
          review.value = true
        }
      }
      p.row = 0
      p.doc++
    }
    if (!active()) return
    finished.value = true
  } catch (e) {
    if (!live) return
    unconfirmed.value = true
    error.value =
      ((e as Error).message === 'Failed to fetch' || e instanceof TypeError
        ? 'Connexion interrompue.'
        : (e as Error).message) + ' Reprends ici. Les lots déjà confirmés seront conservés.'
  } finally {
    sending.value = false
  }
  if (finished.value && active() && !skipped.value.length && !unconfirmed.value) {
    notify('Ventes · ' + message.value)
    close()
  }
}
</script>
<template>
  <Modal
    :title="finished ? 'Import terminé' : docs.length ? 'Vérifier l’import' : 'Importer des ventes'"
    @close="close"
  >
    <div class="stack prepare">
      <div class="row dest">
        <img v-if="group.icon" :src="group.icon" alt="" class="thumb" />
        <div class="grow">
          <small>Groupe destinataire</small>
          <div class="receiver">
            <strong>{{ group.groupName || group.name }}</strong> <small>{{ group.group }}</small>
          </div>
        </div>
        <ShieldCheck />
      </div>
      <div v-if="error || problem" class="warn" role="alert">{{ error || problem }}</div>
      <template v-if="!docs.length">
        <label class="drop" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files || null)">
          <FileSpreadsheet /><strong>{{ busy ? reading || info : 'Choisir ou déposer des relevés' }}</strong>
          <small>CSV, ZIP ou JSON Roblox · 48 Mo au total</small>
          <input type="file" accept=".csv,.zip,.json" multiple :disabled="busy" @change="choose" />
        </label>
        <p class="muted">
          Rayro vérifie d’abord les fichiers sur cet appareil. Tu peux revoir les dates et le groupe avant
          tout envoi.
        </p>
        <a
          target="_blank"
          rel="noopener noreferrer"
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
            rel="noopener noreferrer"
            >100 dernières ventes</a
          >
          et importer le JSON. Les lieux d’achat peuvent manquer.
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
              Vérifier le texte
            </button>
          </div>
        </details>
        <button v-if="group.keys.sales" @click="emit('sync')" :disabled="busy">
          <RefreshCw /> Récupérer l’historique complet
        </button>
        <button v-else :disabled="busy" @click="emit('access')">Accès du profil</button>
      </template>
      <template v-else>
        <div class="row between wraprow" aria-live="polite">
          <h3>
            {{ fmt(docs.length) }} relevé{{ docs.length === 1 ? '' : 's' }} · {{ fmt(total) }} ligne{{
              total === 1 ? '' : 's'
            }}
          </h3>
          <button v-if="!started" class="plain" @click="reset"><ArrowLeft />Changer</button>
        </div>
        <div v-if="!started && unknown" class="note">
          Au moins un fichier ne porte pas de numéro de groupe. Vérifie que ses ventes appartiennent à
          {{ group.groupName || group.name }}.
        </div>
        <div v-if="repeats" class="note">
          {{ fmt(repeats) }} copie{{ repeats === 1 ? ' identique ignorée' : 's identiques ignorées' }} dans
          cette sélection.
        </div>
        <div v-if="conflicts.size" class="warn" role="alert">
          Plusieurs versions du même mois. Garde un seul relevé par mois signalé avant de continuer.
        </div>
        <div v-if="started" class="stack tight progress" role="status">
          <progress :max="total" :value="progress.done" />
          <b>{{ fmt(progress.done) }} / {{ fmt(total) }} lignes confirmées</b>
          <small>{{ message }}</small>
          <p v-if="unconfirmed">
            Une réponse du serveur a manqué. Les ajouts et modifications indiqués correspondent aux
            confirmations reçues. Les doublons sont ignorés.
          </p>
          <p v-if="skipped.length" class="warn">
            Relevé différent des données déjà présentes pour {{ skipped.join(', ') }}. Les ventes ont été
            traitées. Aucune ancienne ligne n’a été écartée pour ces mois.
          </p>
        </div>
        <div class="list stack tight">
          <article
            class="report"
            v-for="(d, i) in docs"
            :key="d.fingerprint"
            :class="{ conflict: conflicts.has(d.month) }"
          >
            <div class="row between">
              <strong>{{
                d.from === d.until ? label(d.from) : label(d.from) + ' – ' + label(d.until)
              }}</strong>
              <button
                v-if="!started"
                class="icon"
                :aria-label="'Retirer le relevé ' + (i + 1)"
                @click="remove(d)"
              >
                <X />
              </button>
              <Check v-else-if="progress.doc > i" class="positive" />
            </div>
            <div class="totals">
              {{ fmt(d.count) }} vente{{ d.count === 1 ? '' : 's' }} · {{ fmt(d.net) }} R$ nets
            </div>
            <small>{{ fmt(d.locations) }} avec provenance · {{ fmt(d.known) }} avec prix</small>
            <small class="name">{{ d.name }}</small>
            <small v-if="d.proof" :class="skipped.includes(d.month) ? 'negative' : 'positive'"
              >Mois clos ·
              {{
                progress.doc > i
                  ? skipped.includes(d.month)
                    ? 'écart détecté'
                    : 'vérifié'
                  : 'contrôle après import'
              }}</small
            >
          </article>
        </div>
        <p class="muted" v-if="!started">
          Dates en UTC, montants hors annulations. Seules les lignes de vente sont transmises. Les doublons
          déjà présents sont ignorés et les versements actualisés.
        </p>
        <div class="actions">
          <button v-if="finished" class="primary" @click="close">
            {{ review ? 'Vérifier les données' : 'Voir les ventes' }}<Check />
          </button>
          <button v-else class="primary" :disabled="busy || !!conflicts.size" @click="save">
            <LoaderCircle v-if="busy" class="spin" /><Check v-else />
            {{ sending ? 'Envoi en cours…' : started ? 'Reprendre l’import' : 'Confirmer l’import' }}
          </button>
          <small v-if="busy">Garde cet onglet ouvert jusqu’à la fin.</small>
        </div>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.prepare {
  font-size: 14px;
}
.prepare p {
  line-height: 1.55;
}
.dest {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
}
.dest strong {
  display: inline;
  overflow-wrap: anywhere;
}
.dest .grow {
  min-width: 0;
}
.receiver {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.receiver small {
  white-space: nowrap;
}
.dest small:first-child {
  display: block;
  margin-bottom: 2px;
}
.dest > svg {
  color: var(--purple);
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
.paste textarea {
  font-size: 16px;
}
.progress {
  padding: 12px;
  background: var(--light);
  border-radius: 12px;
}
.progress progress {
  width: 100%;
  height: 8px;
  accent-color: var(--purple);
}
.list {
  overflow-y: auto;
  overscroll-behavior: contain;
  max-height: min(350px, 38dvh);
  min-height: 110px;
}
.list .report {
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 13px;
}
.list .report.conflict {
  border-color: #e87884;
}
.report .totals {
  margin: 3px 0;
  font-weight: 700;
  color: var(--purple);
}
.report small {
  display: block;
  overflow-wrap: anywhere;
  margin-top: 3px;
}
.report .name {
  font-size: 11px;
}
.report .icon {
  flex: none;
}
.actions {
  display: grid;
  gap: 6px;
  text-align: center;
}
@media (max-width: 500px) {
  .prepare {
    font-size: 13px;
  }
  .prepare .list .report {
    padding: 9px 11px;
  }
  .dest {
    padding: 9px;
  }
}
</style>
