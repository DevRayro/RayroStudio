<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Link2, Undo2, LoaderCircle } from '@lucide/vue'
import type { Statement } from '../shared/statements'
import type { Sale } from '../shared/model'
import { matches, type SaleMatch } from '../shared/reconcile'
import { api, fmt } from './state'
const props = defineProps<{ pid: string; rows: Sale[] }>()
const emit = defineEmits<{ reload: [] }>()
const busy = ref(false),
  error = ref(''),
  checking = ref(true)
const applied = ref<SaleMatch[]>([])
const reports = ref<Statement[]>([])
const monthName = (month: string) =>
  new Date(month + '-01T00:00:00Z').toLocaleString('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
async function preference(r: Statement) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await api(
      'sales/reports',
      { action: r.preferred ? 'restore' : 'prefer', month: r.month, signature: r.signature, confirm: true },
      props.pid,
    )
    await refresh()
    emit('reload')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
const suggestions = computed(() => matches(props.rows))
const stamp = (at: number) =>
  new Date(at).toLocaleString('fr-FR', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
async function refresh() {
  try {
    const [links, months] = await Promise.all([
      api<SaleMatch[]>('sales/links', undefined, props.pid),
      api<Statement[]>('sales/reports', undefined, props.pid),
    ])
    applied.value = links
    reports.value = months
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    checking.value = false
  }
}
onMounted(refresh)
async function change(s: SaleMatch, action: 'link' | 'unlink') {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await api('sales/links', { action, statement: s.statement.id, feed: s.feed.id, confirm: true }, props.pid)
    await refresh()
    emit('reload')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="stack tight review">
    <div v-if="reports.length" class="stack tight">
      <h3>Relevés mensuels vérifiés</h3>
      <p class="muted">
        Les dates, articles, prix, revenus et provenances ont été comparés aux fichiers importés. Les lignes
        sans prix restent disponibles.
      </p>
      <div v-for="r in reports" :key="r.month" class="month">
        <div class="row between wraprow">
          <b>{{ monthName(r.month) }}</b
          ><span>{{ fmt(r.count) }} ventes · {{ fmt(r.net) }} R$</span>
        </div>
        <details v-if="r.candidates.length" :open="!r.preferred">
          <summary>
            {{ r.candidates.length }} ligne{{ r.candidates.length > 1 ? 's' : '' }}
            {{ r.preferred ? 'hors total' : 'à vérifier' }}
          </summary>
          <div class="card review-item">
            <small
              >Des lignes plus anciennes sans prix correspondent à des ventes du relevé. Leurs horaires ou
              leurs identifiants diffèrent. Donner la priorité au relevé les écarte des totaux sans fusionner
              les acheteurs.</small
            >
            <div v-for="row in r.candidates" :key="row.item + ':' + row.at">
              <b>{{ row.name }}</b
              ><small>{{ stamp(row.at) }} UTC · {{ fmt(row.net) }} R$</small>
            </div>
            <button type="button" :disabled="busy" @click="preference(r)">
              <Undo2 v-if="r.preferred" />{{
                r.preferred ? 'Réintégrer les anciennes lignes' : 'Donner priorité au relevé'
              }}
            </button>
          </div>
        </details>
      </div>
    </div>
    <div class="row between">
      <h3>Rapprochement des ventes</h3>
      <LoaderCircle v-if="busy || checking" class="spin" />
    </div>
    <p v-if="error" class="warn" role="alert">{{ error }}</p>
    <p v-if="!checking && !suggestions.length && !error" class="muted">
      Aucun doublon probable entre les ventes JSON et les relevés détaillés.
    </p>
    <p v-if="suggestions.length" class="muted">
      Même acheteur, objet et revenu net à moins de 10 minutes d’écart. Confirme seulement s’il s’agit du même
      achat.
    </p>
    <div class="card review-item" v-for="match in suggestions" :key="match.statement.id + match.feed.id">
      <b>{{ match.statement.name }} · {{ fmt(match.statement.net) }} R$</b>
      <small>Relevé · {{ stamp(match.statement.at) }} UTC · {{ match.statement.source }}</small>
      <small>JSON · {{ stamp(match.feed.at) }} UTC</small>
      <button :disabled="busy" @click="change(match, 'link')"><Link2 /> Compter comme une vente</button>
    </div>
    <details v-if="applied.length">
      <summary>Rapprochements manuels ({{ applied.length }})</summary>
      <div class="card review-item" v-for="match in applied" :key="match.feed.id">
        <b>{{ match.statement.name }} · {{ fmt(match.statement.net) }} R$</b>
        <small>Relevé · {{ stamp(match.statement.at) }} UTC · {{ match.statement.source }}</small>
        <small>JSON · {{ stamp(match.feed.at) }} UTC</small>
        <button :disabled="busy" @click="change(match, 'unlink')"><Undo2 /> Compter séparément</button>
      </div>
    </details>
  </div>
</template>
<style scoped>
.review {
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
.review-item {
  display: grid;
  gap: 6px;
  padding: 13px;
  margin-top: 8px;
  overflow-wrap: anywhere;
}
.review-item button {
  margin-top: 5px;
}
.month {
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.month summary {
  margin-top: 7px;
}
.month .review-item small {
  display: block;
}
summary {
  cursor: pointer;
  color: var(--purple);
  font-size: 13px;
  font-weight: 650;
}
</style>
