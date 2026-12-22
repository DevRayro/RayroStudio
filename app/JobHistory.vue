<script setup lang="ts">
import { computed } from 'vue'
import { History, ChevronDown, TimerReset, ShieldCheck } from '@lucide/vue'
import type { Job, Step, JobMilestone } from '../shared/model'
const props = defineProps<{ job: Job; states: Record<Step, string> }>()
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const local = (t: number) =>
  new Date(t).toLocaleString('fr-FR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const list = computed<JobMilestone[]>(() => {
  if (props.job.history?.length) return props.job.history
  return []
})
const recovering = computed(
  () => !!props.job.tries && !['error', 'ready', 'cancelled', 'archived'].includes(props.job.step),
)
const explain = (r: JobMilestone) => {
  if (r.try && r.next) return 'Nouvel essai ' + r.try + ' sur 4 prévu le ' + local(r.next)
  if (r.uncertain) return 'Réponse de sauvegarde interrompue. Relecture sans écriture.'
  if (r.version) return 'Version ' + r.version + ' vérifiée'
  if (r.due) return 'Départ prévu le ' + local(r.due)
  return ''
}
</script>
<template>
  <div v-if="recovering" class="notice row">
    <TimerReset />
    <div>
      <b>Roblox est temporairement indisponible</b>
      <small>Nouvel essai automatique {{ job.tries }} sur 4 · {{ local(job.next) }}</small>
    </div>
  </div>
  <div v-if="job.uncertain && job.step === 'verifying'" class="notice row">
    <ShieldCheck />
    <div>
      <b>Résultat de la sauvegarde à confirmer</b
      ><small>Rayro relit la place sans renvoyer le masque. Tu peux quitter cette page.</small>
    </div>
  </div>
  <details v-if="list.length" class="journal">
    <summary class="row"><History />Historique de la préparation<ChevronDown class="arrow" /></summary>
    <small>Heure de l’appareil · {{ zone }}</small>
    <ol>
      <li v-for="(row, i) in list" :key="i">
        <div>
          <b>{{ row.edited ? 'Modifié · ' : '' }}{{ states[row.step] }}</b
          ><time :datetime="new Date(row.at).toISOString()">{{ local(row.at) }}</time>
        </div>
        <small v-if="explain(row)">{{ explain(row) }}</small>
      </li>
    </ol>
  </details>
</template>
<style scoped>
.journal {
  font-size: 13px;
  width: 100%;
  min-width: 0;
}
.journal summary {
  cursor: pointer;
  font-weight: 650;
  color: var(--purple);
  min-height: 38px;
  gap: 7px;
  width: fit-content;
  max-width: 100%;
}
.journal summary::-webkit-details-marker {
  display: none;
}
.journal summary svg {
  width: 16px;
  flex-shrink: 0;
}
.journal[open] .arrow {
  transform: rotate(180deg);
}
.journal ol {
  list-style: none;
  margin: 12px 0 4px 6px;
  padding: 0 0 0 16px;
  border-left: 1px solid var(--border);
  max-height: 300px;
  overflow: auto;
  scrollbar-width: thin;
}
.journal li {
  padding: 7px 3px 7px 0;
}
.journal li > div {
  display: flex;
  gap: 4px 16px;
  flex-wrap: wrap;
  justify-content: space-between;
}
.journal li:last-child b {
  color: var(--purple);
}
.journal time {
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.journal li small {
  display: block;
  margin-top: 3px;
}
.notice {
  font-size: 13px;
  padding: 12px;
  border-radius: 12px;
  background: #fff6e3;
}
.notice svg {
  flex-shrink: 0;
  width: 18px;
}
.notice small {
  display: block;
  margin-top: 3px;
  line-height: 1.45;
  color: #76532a;
}
</style>
