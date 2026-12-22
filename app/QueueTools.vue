<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarClock, CalendarPlus, Clapperboard, Search, X, Layers3 } from '@lucide/vue'
import type { Job, Profile } from '../shared/model'
import {
  type QueueFilter,
  type QueueGroup,
  type selectJobs,
  queueCalendar,
  queueLabels,
  inBatch,
  canPlan,
  initialQueue,
} from './queue'
import { download, notify, stamp, editBatch, jobThumbnail } from './state'
import PlanBatch from './PlanBatch.vue'
import Planning from './Planning.vue'
import { deviceZone, zoneStamp } from '../shared/time'

const filter = defineModel<QueueFilter>({ required: true })
const props = defineProps<{ jobs: Job[]; profile: Profile; list: ReturnType<typeof selectJobs> }>()
const emit = defineEmits<{
  reload: []
  done: [rows: Job[]]
  reschedule: [job: Job, zone: string]
  choose: [day: string, zone: string]
}>()
const planning = ref(false)
const calendar = ref(false)
const states = computed(() =>
  (Object.keys(queueLabels) as QueueGroup[]).filter((s) => props.list.counts[s] || s === filter.value.state),
)
const packs = computed(() => {
  const map = new Map<string, Job>()
  for (const j of props.jobs) {
    if (!j.batch) continue
    const known = map.get(j.batch.id)
    if (!known || known.batch!.index > j.batch.index) map.set(j.batch.id, j)
  }
  return [...map.values()].sort((a, b) => b.created - a.created)
})
const batch = computed(() => (filter.value.batch ? inBatch(props.jobs, filter.value.batch) : []))
const clips = computed(() => batch.value.filter((j) => j.step !== 'cancelled' && jobThumbnail(j)))
const future = computed(() => props.list.results.filter((j) => j.step === 'scheduled'))
const pending = computed(() => batch.value.filter(canPlan))
const zone = computed(() => props.profile.timeZone || deviceZone())
function exportCalendar() {
  try {
    const content = queueCalendar(future.value, props.profile.groupName)
    download(
      new Blob([content], { type: 'text/calendar;charset=utf-8' }),
      'Rayro-' + props.profile.group + '-UGC.ics',
    )
    notify('Copie du calendrier. Exporte à nouveau après toute modification.')
  } catch (e) {
    notify(e)
  }
}
function openBatch(id: string) {
  filter.value = { ...initialQueue(), batch: id, past: filter.value.past }
}
function setGroup(value: QueueGroup | 'all') {
  filter.value.state = filter.value.state === value ? 'all' : value
}
function done(jobs: Job[]) {
  planning.value = false
  openBatch(filter.value.batch)
  emit('done', jobs)
}
function reload() {
  planning.value = false
  emit('reload')
}
</script>
<template>
  <div class="card pad stack tight options" v-if="jobs.length">
    <div class="row wraprow searchLine">
      <label class="find grow">
        <Search /><input
          v-model="filter.query"
          type="search"
          aria-label="Rechercher dans la file"
          placeholder="Nom, description, ID…"
        />
      </label>
      <select aria-label="Trier la file" v-model="filter.order">
        <option value="recent">Plus récents</option>
        <option value="date">Par échéance</option>
        <option value="priority">À traiter d’abord</option>
      </select>
      <select
        v-if="packs.length"
        aria-label="Filtrer par série"
        class="packs"
        :value="filter.batch"
        @change="openBatch(($event.target as HTMLSelectElement).value)"
      >
        <option value="">Toutes les séries</option>
        <option v-for="p in packs" :value="p.batch!.id" :key="p.batch!.id">
          {{ stamp(p.created) }} · {{ p.name }} · {{ p.batch!.count }}
        </option>
      </select>
    </div>
    <div class="row wraprow groupFilters" role="group" aria-label="État des préparations">
      <button :class="{ selected: filter.state === 'all' }" @click="setGroup('all')">
        Tout · {{ list.total }}
      </button>
      <button
        v-for="s in states"
        :key="s"
        :class="{ selected: filter.state === s }"
        :aria-pressed="filter.state === s"
        @click="setGroup(s)"
      >
        {{ queueLabels[s] }} · {{ list.counts[s] }}
      </button>
    </div>
    <div class="row between wraprow next" v-if="list.next">
      <div class="grow">
        <small>Prochaine préparation · {{ zone }}</small>
        <b>{{ zoneStamp(list.next.due, zone, true) }} · {{ list.next.name }}</b>
      </div>
      <button class="reveal" :aria-expanded="calendar" @click="calendar = !calendar">
        <CalendarClock />{{ calendar ? 'Masquer le planning' : 'Voir le planning' }}
      </button>
      <button title="Exporter les préparations affichées au format iCalendar" @click="exportCalendar">
        <CalendarPlus />Calendrier (.ics)
      </button>
    </div>
    <Planning
      v-if="calendar && future.length"
      :jobs="future"
      :preferred="zone"
      :filtered="!!(filter.batch || filter.query)"
      @reschedule="(j, z) => emit('reschedule', j, z)"
      @choose="(d, z) => emit('choose', d, z)"
    />
    <div class="batch stack tight" v-if="batch.length">
      <div class="row between">
        <b><Layers3 /> Série de {{ batch.length }} masque{{ batch.length > 1 ? 's' : '' }}</b>
        <button class="plain" @click="openBatch('')"><X />Quitter la série</button>
      </div>
      <div class="row wraprow runBatch" v-if="pending.length || clips.length">
        <button v-if="pending.length" @click="planning = true"><CalendarClock />Planifier la série</button>
        <button class="primary" v-if="clips.length" @click="editBatch(clips)">
          <Clapperboard />Montage · {{ clips.length }} masque{{ clips.length > 1 ? 's' : '' }}
        </button>
      </div>
      <small v-if="filter.state !== 'all' || filter.query"
        >Les actions de la série couvrent tous ses masques admissibles.</small
      >
    </div>
  </div>
  <PlanBatch
    v-if="planning"
    :profile="profile"
    :jobs="batch"
    @close="planning = false"
    @reload="reload"
    @done="done"
  />
</template>
<style scoped>
.find {
  position: relative;
  min-width: 190px;
}
.find svg {
  position: absolute;
  top: 50%;
  left: 12px;
  transform: translateY(-50%);
  color: var(--muted);
}
.find input {
  padding-left: 38px;
  min-height: 43px;
}
.searchLine select {
  min-height: 43px;
  max-width: 100%;
  font-size: 13px;
  border-radius: 10px;
  overflow: hidden;
}
.packs {
  width: min(270px, 100%);
}
.groupFilters {
  gap: 7px;
}
.groupFilters button {
  min-height: 34px;
  padding: 7px 11px;
  font-size: 12px;
}
.next,
.batch {
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 3px;
}
.next .grow {
  flex-basis: 160px;
  overflow-wrap: anywhere;
}
.next .reveal {
  color: #553bd0;
}
.batch b svg {
  color: var(--purple);
  margin-right: 5px;
}
@media (max-width: 680px) {
  .find {
    flex-basis: 100%;
  }
  .searchLine select {
    width: auto;
    flex: 1;
  }
  .runBatch button {
    flex-grow: 1;
    font-size: 12px;
    padding-inline: 9px;
  }
  .batch .plain,
  .batch b {
    font-size: 12px;
  }
  .groupFilters button {
    padding-inline: 9px;
  }
  .next button {
    font-size: 12px;
    padding-inline: 8px;
    flex-grow: 1;
    justify-content: center;
  }
  .next .grow {
    flex-basis: 100%;
  }
}
@media (max-width: 374px) {
  .runBatch button {
    width: 100%;
  }
  .batch .row {
    flex-wrap: wrap;
  }
}
</style>
