<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { Link2, Undo2, LoaderCircle } from '@lucide/vue'
import type { Sale } from '../shared/model'
import { matches, type SaleMatch } from '../shared/reconcile'
import { api, fmt } from './state'
const props = defineProps<{ pid: string; rows: Sale[] }>()
const emit = defineEmits<{ reload: [] }>()
const busy = ref(false),
  error = ref(''),
  checking = ref(true)
const applied = ref<SaleMatch[]>([])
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
    applied.value = await api<SaleMatch[]>('sales/links', undefined, props.pid)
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
summary {
  cursor: pointer;
  color: var(--purple);
  font-size: 13px;
  font-weight: 650;
}
</style>
