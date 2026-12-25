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
    ' added' +
    (p.added === 1 ? '' : 's') +
    ' · ' +
    fmt(p.updated) +
    ' mise' +
    (p.updated === 1 ? '' : 's') +
    ' up to date' +
    (p.checked ? ' · ' + fmt(p.checked) + ' statement' + (p.checked === 1 ? ' verified' : 's checked') : '')
  )
})
const label = (v: string) =>
  new Date(v + 'T00:00:00Z').toLocaleDateString('en-GB', {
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
    error.value = 'Roblox cookies are refused. Copy only the sales list.'
    return
  }
  if (!raw.startsWith('{') && !raw.startsWith('[')) {
    error.value = 'Paste only the JSON response of Roblox sales.'
    return
  }
  await add([new File([raw], 'Transactions.json', { type: 'application/json' })])
}
async function add(files: FileList | File[] | null) {
  if (!files?.length || busy.value || started.value) return
  reset()
  try {
    reading.value = 'Reading files…'
    const result = await inspectReports([...files], props.group.group, (n, count) => {
      reading.value = 'Checking file ' + n + ' of ' + count
    })
    if (!live) return
    docs.value = result.docs
    repeats.value = result.repetitions
  } catch (e) {
    error.value = (e as Error).message + ' No sales sent.'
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
        if (!chunk.length) throw Error('One line exceeds the maximum size.')
        const result = await api<{ count: number; added: number; updated: number }>('sales', chunk, group)
        if (result.count !== chunk.length) throw Error('Incomplete server confirmation.')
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
        ? 'Connection interrupted.'
        : (e as Error).message) + ' Take it back here. The already confirmed batches will be kept.'
  } finally {
    sending.value = false
  }
  if (finished.value && active() && !skipped.value.length && !unconfirmed.value) {
    notify('Sales · ' + message.value)
    close()
  }
}
</script>
<template>
  <Modal
    :title="finished ? 'Import completed' : docs.length ? 'Check import' : 'Import sales'"
    @close="close"
  >
    <div class="stack prepare">
      <div class="row dest">
        <img v-if="group.icon" :src="group.icon" alt="" class="thumb" />
        <div class="grow">
          <small>Recipient group</small>
          <div class="receiver">
            <strong>{{ group.groupName || group.name }}</strong> <small>{{ group.group }}</small>
          </div>
        </div>
        <ShieldCheck />
      </div>
      <div v-if="error || problem" class="warn" role="alert">{{ error || problem }}</div>
      <template v-if="!docs.length">
        <label class="drop" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files || null)">
          <FileSpreadsheet /><strong>{{ busy ? reading || info : 'Choose or drop sales reports' }}</strong>
          <small>CSV, ZIP or JSON Roblox · 48 MB total</small>
          <input type="file" accept=".csv,.zip,.json" multiple :disabled="busy" @change="choose" />
        </label>
        <p class="muted">
          Rayro first checks the files on this device. You can review the dates and group before sending.
        </p>
        <a
          target="_blank"
          rel="noopener noreferrer"
          :href="'https://www.roblox.com/communities/configure?id=' + group.group + '#!/revenue/sales'"
          >Open Group Sales <ArrowUpRight
        /></a>
        <p class="muted">
          In the group's revenue, select ”Sales of Goods” and download the data. The e-mail statement includes
          places of purchase and prices.
        </p>
        <div class="note">
          From a browser connected to Roblox, you can also open the
          <a
            :href="
              'https://economy.roblox.com/v2/groups/' +
              group.group +
              '/transactions?transactionType=Sale&limit=100'
            "
            target="_blank"
            rel="noopener noreferrer"
            >Last 100 sales</a
          >
          and import the JSON. Shopping places may be missing.
        </div>
        <details class="paste">
          <summary>Paste JSON browser sales</summary>
          <div class="stack tight">
            <label
              >Roblox's JSON response<textarea
                v-model="pasted"
                rows="4"
                placeholder="Paste here the list of transactions"
                maxlength="4000000"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <small
              >Copy only the content of the group transaction page. Do not paste any cookie or
              password.</small
            >
            <button type="button" class="primary" :disabled="!pasted.trim() || busy" @click="pasteReport">
              Check text
            </button>
          </div>
        </details>
        <button v-if="group.keys.sales" @click="emit('sync')" :disabled="busy">
          <RefreshCw /> Recover Full History
        </button>
        <button v-else :disabled="busy" @click="emit('access')">Profile access</button>
      </template>
      <template v-else>
        <div class="row between wraprow" aria-live="polite">
          <h3>
            {{ fmt(docs.length) }} statement{{ docs.length === 1 ? '' : 's' }} · {{ fmt(total) }} row{{
              total === 1 ? '' : 's'
            }}
          </h3>
          <button v-if="!started" class="plain" @click="reset"><ArrowLeft />Change</button>
        </div>
        <div v-if="!started && unknown" class="note">
          At least one file does not have a group number. Check that its sales belong to
          {{ group.groupName || group.name }}.
        </div>
        <div v-if="repeats" class="note">
          {{ fmt(repeats) }} copy{{ repeats === 1 ? ' identical ignored' : 's identical ignored' }} in this
          selection.
        </div>
        <div v-if="conflicts.size" class="warn" role="alert">
          Several versions of the same month. Keep only one statement per month reported before continuing.
        </div>
        <div v-if="started" class="stack tight progress" role="status">
          <progress :max="total" :value="progress.done" />
          <b>{{ fmt(progress.done) }} / {{ fmt(total) }} lines confirmed</b>
          <small>{{ message }}</small>
          <p v-if="unconfirmed">
            A server response was missing. The additions and changes indicated correspond to the confirmations
            received. Duplicates are ignored.
          </p>
          <p v-if="skipped.length" class="warn">
            Different from the data already available for {{ skipped.join(', ') }}. Sales processed. No
            previous transactions were removed for these months.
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
                :aria-label="'Remove report ' + (i + 1)"
                @click="remove(d)"
              >
                <X />
              </button>
              <Check v-else-if="progress.doc > i" class="positive" />
            </div>
            <div class="totals">
              {{ fmt(d.count) }} sale{{ d.count === 1 ? '' : 's' }} · {{ fmt(d.net) }} Net R$
            </div>
            <small>{{ fmt(d.locations) }} with provenance · {{ fmt(d.known) }} with price</small>
            <small class="name">{{ d.name }}</small>
            <small v-if="d.proof" :class="skipped.includes(d.month) ? 'negative' : 'positive'"
              >Closed month ·
              {{
                progress.doc > i
                  ? skipped.includes(d.month)
                    ? 'deviation detected'
                    : 'verified'
                  : 'post-import control'
              }}</small
            >
          </article>
        </div>
        <p class="muted" v-if="!started">
          Dates use UTC. Totals exclude cancellations. Rayro sends only sales rows, skips duplicates and
          updates payout status.
        </p>
        <div class="actions">
          <button v-if="finished" class="primary" @click="close">
            {{ review ? 'Check data' : 'See sales' }}<Check />
          </button>
          <button v-else class="primary" :disabled="busy || !!conflicts.size" @click="save">
            <LoaderCircle v-if="busy" class="spin" /><Check v-else />
            {{ sending ? 'Importing…' : started ? 'Resume import' : 'Confirm import' }}
          </button>
          <small v-if="busy">Keep this tab open until the end.</small>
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
