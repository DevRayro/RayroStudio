<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { ChevronLeft, ChevronRight, Clock3, Plus, CalendarDays } from '@lucide/vue'
import type { Job } from '../shared/model'
import { deviceZone, localInput, offsetText, zoneStamp } from '../shared/time'
import { adjacentMonth, agenda, monthGrid, dayOf, monthOf, calendarDay, calendarMonth } from './planning'
import { jobThumbnail } from './state'

const props = defineProps<{ jobs: Job[]; preferred: string; filtered: boolean }>()
const emit = defineEmits<{ reschedule: [job: Job, zone: string]; choose: [day: string, zone: string] }>()
const here = ref(deviceZone())
const byDevice = ref(false)
const zone = computed(() => (byDevice.value ? here.value : props.preferred))
const now = ref(Date.now())
let timer = 0
onMounted(
  () =>
    (timer = window.setInterval(() => {
      now.value = Date.now()
      here.value = deviceZone()
    }, 30000)),
)
onBeforeUnmount(() => clearInterval(timer))
const today = computed(() => dayOf(now.value, zone.value))
const end = computed(() => dayOf(now.value + 366 * 86400_000, zone.value))
const book = computed(() => agenda(props.jobs, zone.value))
const selected = ref(book.value.dates[0] || today.value)
const month = computed(() => monthOf(selected.value))
const heading = computed(() => calendarMonth(month.value))
const items = computed(() => book.value.byDay.get(selected.value) || [])
const nearby = computed(() => ({
  previous: book.value.dates.filter((x) => x < selected.value).at(-1),
  next: book.value.dates.find((x) => x > selected.value),
}))
const days = computed(() =>
  monthGrid(month.value).map((key) => {
    const count = book.value.byDay.get(key)?.length || 0
    return {
      key,
      count,
      current: monthOf(key) === month.value,
      title: calendarDay(key) + ' · ' + plural(count),
    }
  }),
)
const inRange = computed(() => selected.value >= today.value && selected.value <= end.value)
const changing = ref('')
const moving = computed(() => props.jobs.find((j) => j.id === changing.value)?.due)
function edit(job: Job) {
  changing.value = job.id
  emit('reschedule', job, zone.value)
}
watch(moving, (due, previous) => {
  if (due && previous && previous !== due) {
    selected.value = dayOf(due, zone.value)
    changing.value = ''
  }
})
watch(zone, (_, old) => {
  const first = agenda(props.jobs, old).byDay.get(selected.value)?.[0]
  if (first) selected.value = dayOf(first.due, zone.value)
  else if (selected.value === dayOf(now.value, old)) selected.value = today.value
})
function move(delta: number) {
  const next = adjacentMonth(month.value, delta)
  selected.value =
    book.value.dates.find((d) => monthOf(d) === next) ??
    (monthOf(today.value) === next ? today.value : next + '-01')
}
function go(day?: string) {
  if (day) selected.value = day
}
const plural = (n: number) => n + ' masque' + (n > 1 ? 's' : '')
</script>
<template>
  <section class="planning" aria-label="Planning des masques">
    <div class="grid-side">
      <div class="row between month-nav">
        <button class="icon" title="Mois précédent" :disabled="month <= monthOf(today)" @click="move(-1)">
          <ChevronLeft />
        </button>
        <div aria-live="polite">
          <h3>{{ heading }}</h3>
          <small>{{ plural(book.byMonth.get(month) || 0) }} {{ filtered ? '· file filtrée' : '' }}</small>
        </div>
        <button class="icon" title="Mois suivant" :disabled="month >= monthOf(end)" @click="move(1)">
          <ChevronRight />
        </button>
      </div>
      <div class="days">
        <span
          v-for="name in ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']"
          :key="name"
          aria-hidden="true"
          >{{ name }}</span
        >
        <button
          v-for="d in days"
          :key="d.key"
          :aria-label="d.title"
          :title="d.title"
          :aria-current="d.key === today ? 'date' : undefined"
          :aria-pressed="d.key === selected"
          :class="{ outside: !d.current, full: d.count, chosen: d.key === selected, now: d.key === today }"
          @click="go(d.key)"
          :disabled="!d.count && (d.key < today || d.key > end)"
        >
          <span>{{ Number(d.key.slice(-2)) }}</span><small v-if="d.count">{{ d.count }}</small>
        </button>
      </div>
      <div class="row between quick">
        <button class="plain" @click="go(today)">Aujourd’hui</button>
        <button class="plain" @click="go(book.dates[0])"><CalendarDays />Prochaine date</button>
      </div>
      <div class="tabs times" v-if="here !== preferred">
        <button
          v-for="(z, i) in [preferred, here]"
          :key="z"
          :class="{ active: byDevice === !!i }"
          :aria-pressed="byDevice === !!i"
          @click="byDevice = !!i"
        >
          {{ z.replaceAll('_', ' ') }}{{ i === 1 ? ' · ici' : '' }}
        </button>
      </div>
      <small v-else class="zone">{{ zone.replaceAll('_', ' ') }}</small>
    </div>
    <div class="day-side">
      <div class="row between day-nav">
        <button
          class="icon"
          title="Date programmée précédente"
          :disabled="!nearby.previous"
          @click="go(nearby.previous)"
        >
          <ChevronLeft />
        </button>
        <h3 aria-live="polite">{{ calendarDay(selected) }}</h3>
        <button
          class="icon"
          title="Date programmée suivante"
          :disabled="!nearby.next"
          @click="go(nearby.next)"
        >
          <ChevronRight />
        </button>
      </div>
      <div class="day-list" v-if="items.length">
        <article v-for="(job, index) in items" :key="job.id" class="row appointment">
          <img
            v-if="jobThumbnail(job)"
            :src="jobThumbnail(job)"
            alt=""
            class="swatch"
            loading="lazy"
            decoding="async"
          />
          <div class="grow">
            <div class="row time">
              <strong>{{ localInput(job.due, zone).slice(-5) }}</strong>
              <span>{{ offsetText(job.due, zone) }}</span>
            </div>
            <b>{{ job.name }}</b>
            <small v-if="here !== zone">Ici · {{ zoneStamp(job.due, here) }}</small>
            <small v-else-if="preferred !== here">Atelier · {{ zoneStamp(job.due, preferred) }}</small>
            <small v-if="job.batch">N° {{ job.batch.index }} sur {{ job.batch.count }}</small>
            <small v-if="index && items[index - 1].due === job.due">À la suite du précédent</small>
          </div>
          <button
            title="Changer la date"
            :aria-label="'Modifier la date de ' + job.name"
            class="icon"
            :disabled="!!job.started"
            @click="edit(job)"
          >
            <Clock3 />
          </button>
        </article>
      </div>
      <p v-else class="none">Aucune préparation {{ filtered ? 'dans cette sélection ' : '' }}ce jour-là.</p>
      <button class="add" v-if="inRange" @click="emit('choose', selected, zone)">
        <Plus />Préparer à cette date
      </button>
      <small
        >La date concerne la copie du masque dans UGC. L’envoi au Marketplace se confirme dans Studio.</small
      >
    </div>
  </section>
</template>
<style scoped>
.planning {
  background: #fafaff;
  border: 1px solid #e7e5f6;
  border-radius: 17px;
  display: grid;
  grid-template-columns: minmax(295px, 0.9fr) minmax(0, 1.1fr);
  gap: 22px;
  padding: 16px;
  align-items: start;
}
.grid-side,
.day-side {
  min-width: 0;
  display: grid;
  gap: 12px;
}
.planning h3 {
  font-size: 15px;
  line-height: 1.35;
  text-align: center;
  margin: 0;
}
.planning h3:first-letter {
  text-transform: uppercase;
}
.planning small {
  font-size: 12px;
  line-height: 1.5;
}
.month-nav,
.day-nav {
  text-align: center;
  min-height: 44px;
}
.planning .icon {
  min-width: 40px;
  min-height: 40px;
  flex-shrink: 0;
}
.days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  text-align: center;
}
.days > span {
  font-size: 11px;
  color: var(--muted);
  padding-bottom: 3px;
}
.days button {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 48px;
  min-height: 0;
  padding: 0;
  border: 1px solid transparent;
  box-shadow: none;
  background: transparent;
  border-radius: 11px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
}
.days button.outside {
  color: var(--muted);
}
.days button.full {
  background: #eae7ff;
  color: #4b32b1;
}
.days button.now {
  border-color: var(--purple);
}
.days button.chosen {
  color: white;
  background: var(--purple);
}
.days button:hover:not(:disabled, :active, .chosen) {
  border-color: #9c8bfa;
}
.days button small {
  color: inherit;
  font-size: 11px;
  line-height: 14px;
  min-width: 18px;
  padding: 0 4px;
  background: #fff;
  border-radius: 20px;
}
.days button.chosen small {
  background: #ffffff33;
}
.days button:disabled {
  opacity: 0.42;
}
.quick .plain {
  font-size: 12px;
  min-height: 35px;
  padding: 2px 0;
}
.quick svg {
  width: 15px;
  height: 15px;
}
.times {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
}
.times button {
  flex: 1;
  min-width: 100px;
  justify-content: center;
  font-size: 12px;
  overflow-wrap: anywhere;
  white-space: normal;
  padding: 8px 4px;
}
.zone {
  text-align: center;
}
.day-list {
  max-height: 344px;
  overflow: auto;
  overscroll-behavior: contain;
}
.appointment {
  padding: 10px;
  border: 1px solid var(--border);
  background: white;
  border-radius: 13px;
  gap: 12px;
}
.appointment + .appointment {
  margin-top: 7px;
}
.appointment b {
  display: block;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.appointment img {
  width: 50px;
  height: 50px;
  object-fit: cover;
  border-radius: 11px;
  background: white;
  flex-shrink: 0;
}
.appointment .time {
  font-variant-numeric: tabular-nums;
  gap: 6px;
  color: #4d37bf;
}
.time strong {
  font-size: 16px;
}
.time span {
  font-size: 11px;
}
.none {
  color: var(--muted);
  font-size: 14px;
  text-align: center;
  padding: 35px 2px;
}
.add {
  justify-content: center;
  color: #5139bb;
  background: white;
  min-height: 43px;
  font-size: 13px;
}
@media (max-width: 780px) {
  .planning {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    padding: 12px;
    margin-inline: -4px;
  }
  .day-side {
    border-top: 1px solid var(--border);
    padding-top: 12px;
  }
  .days {
    gap: 2px;
  }
  .days button {
    height: 44px;
  }
  .appointment {
    padding: 8px;
    gap: 8px;
  }
  .appointment img {
    width: 40px;
    height: 40px;
  }
  .day-nav h3 {
    font-size: 14px;
  }
}
@media (max-width: 355px) {
  .planning {
    padding: 8px;
    margin-inline: -8px;
  }
  .planning .icon {
    min-width: 36px;
    padding: 7px;
  }
  .quick .plain {
    font-size: 11px;
  }
  .appointment img {
    width: 32px;
    height: 32px;
  }
  .days button {
    height: 41px;
  }
}
</style>
