<script setup lang="ts">
import ScheduleField from './ScheduleField.vue'
import { deviceZone, localInput, occurrences, zoneStamp } from '../shared/time'

import { computed, ref, shallowRef } from 'vue'
import { CalendarClock, RefreshCw, LoaderCircle } from '@lucide/vue'
import {
  batchTime,
  missingTime,
  repeatedTime,
  paceOptions,
  type StepTime,
  type BatchPlan,
} from '../shared/batches'
import type { Job, Profile } from '../shared/model'
import { canPlan } from './queue'
import { api, jobThumbnail } from './state'
import Modal from './Modal.vue'

const props = defineProps<{ profile: Profile; jobs: Job[] }>()
const emit = defineEmits<{ close: []; done: [jobs: Job[]]; reload: [] }>()
// Freeze the snapshot shown to the user on opening. A polling response in the
// parent must never substitute a different set of rows under the submit button.
const available = props.jobs.filter(canPlan).map((j) => ({ ...j }))
const chosen = ref(available.map((j) => j.id))
const picked = computed(() => available.filter((j) => chosen.value.includes(j.id)))
const connected = computed(
  () => props.profile.keys.place && (props.profile.keys.assets || picked.value.every((j) => !!j.image)),
)
const mode = ref<BatchPlan['action']>(connected.value ? 'later' : 'draft')
const pace = ref<StepTime>('day')
const initial = available.find((j) => j.step === 'scheduled' && j.due > Date.now() + 60000)
const zone = ref(props.profile.timeZone || deviceZone())
const date = ref(localInput(initial?.due || Date.now() + 3600000, zone.value))
const second = ref(
  !!initial && occurrences(date.value, zone.value)[1] === Math.floor(initial.due / 60000) * 60000,
)
const fold = computed(() => repeatedTime(date.value, pace.value, picked.value.length, zone.value))
const gap = computed(() => missingTime(date.value, pace.value, picked.value.length, zone.value))
const time = (at: number) => zoneStamp(at, zone.value, true)
const proposed = computed(
  () =>
    new Map(
      picked.value.map((j, i) => [j.id, batchTime(date.value, pace.value, i, zone.value, second.value)]),
    ),
)
function future(j: Job) {
  if (!chosen.value.includes(j.id)) return ''
  if (mode.value === 'now') return 'Now'
  if (mode.value === 'draft') return 'Draft'
  const due = proposed.value.get(j.id)
  return due && Number.isFinite(due) ? time(due) : 'Invalid time'
}
const busy = ref(false)
const stored = shallowRef<BatchPlan>()
const error = ref('')
const stale = ref(false)
const frozen = computed(() => busy.value || !!stored.value || stale.value)
const disabled = computed(
  () =>
    !picked.value.length ||
    (mode.value !== 'draft' && !connected.value) ||
    (mode.value === 'draft' && !picked.value.some((j) => j.step === 'scheduled')),
)
const submitText = computed(
  () =>
    (mode.value === 'now' ? 'Prepare' : mode.value === 'later' ? 'Schedule' : 'Move to drafts') +
    ' · ' +
    picked.value.length,
)
async function apply() {
  if (disabled.value || busy.value || stale.value) return
  busy.value = true
  error.value = ''
  try {
    if (!stored.value) {
      const now = Date.now()
      const items = picked.value.map((j) => {
        const next = mode.value === 'later' ? proposed.value.get(j.id) : undefined
        if (
          mode.value === 'later' &&
          (!next || !Number.isSafeInteger(next) || next <= now || next > now + 366 * 86400000)
        )
          throw Error('Each date must exist and be within 366 days.')
        return { id: j.id, current: j.step, due: j.due, next, expectedRevision: j.revision || 0 }
      })
      const { id, place, universe } = props.profile
      stored.value = {
        id: crypto.randomUUID(),
        batch: picked.value[0].batch!.id,
        profile: id,
        place,
        universe,
        action: mode.value,
        items,
      }
    }
    const plan = stored.value
    const saved = await api<Job[]>('jobs/plan', plan, plan.profile)
    if (
      saved.length !== plan.items.length ||
      saved.some((j, i) => j.id !== plan.items[i].id || j.profile !== plan.profile)
    )
      throw Error('Incomplete response.')
    emit('done', saved)
  } catch (e) {
    const status = (e as Error & { status?: number }).status
    if (status && status >= 400 && status < 500) stored.value = undefined
    stale.value = status === 409
    error.value = stored.value
      ? 'Connection interrupted. Take the same request to check the dates.'
      : (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Modal title="Schedule of the series" @close="!busy && emit('close')">
    <div class="stack plan">
      <div>
        <h3>{{ profile.groupName }} · UGC</h3>
        <small>Only drafts and preparations that have not started are editable.</small>
      </div>
      <div class="stack tight" :inert="frozen">
        <div class="tabs">
          <button :class="{ active: mode === 'draft' }" @click="mode = 'draft'">Drafts</button>
          <button :class="{ active: mode === 'now' }" :disabled="!connected" @click="mode = 'now'">
            Now
          </button>
          <button :class="{ active: mode === 'later' }" :disabled="!connected" @click="mode = 'later'">
            Schedule
          </button>
        </div>
        <small v-if="!connected" class="warn"
          >Sending requires the space and image keys of the profile.</small
        >
        <template v-if="mode === 'later'">
          <ScheduleField
            label="First preparation"
            v-model="date"
            v-model:zone="zone"
            v-model:second="second"
            :series-fold="fold"
            :series-gap="gap"
            :disabled="frozen"
            :preferred="profile.timeZone"
          />
          <label
            >Timing
            <select v-model="pace">
              <option v-for="p in paceOptions" :value="p.value" :key="p.value">{{ p.label }}</option>
            </select>
          </label>
        </template>
        <div class="row between">
          <b>{{ picked.length }} on {{ available.length }}</b>
          <button
            class="plain"
            @click="chosen = chosen.length === available.length ? [] : available.map((j) => j.id)"
          >
            {{ chosen.length === available.length ? 'All uncheck' : 'All checkers' }}
          </button>
        </div>
        <div class="roster">
          <label class="row" v-for="j in available" :key="j.id">
            <input type="checkbox" v-model="chosen" :value="j.id" :aria-label="j.name" />
            <img class="thumb" :src="jobThumbnail(j)" alt="" />
            <div class="grow">
              <b>{{ j.name }}</b>
              <small :class="{ old: chosen.includes(j.id) }">{{
                j.step === 'draft' ? 'Draft' : time(j.due)
              }}</small>
              <small v-if="chosen.includes(j.id)" class="new">{{ future(j) }}</small>
            </div>
          </label>
        </div>
        <small v-if="mode === 'draft'"
          >The checked preparations will be suspended, and their files and order will remain in Rayro.</small
        >
        <small v-else
          >The checked PNGs will be sent to Roblox and copied to UGC. Submission to the Marketplace remains to
          be confirmed in Studio.</small
        >
      </div>
      <p v-if="error" class="warn" role="alert">{{ error }}</p>
      <button v-if="stale" class="primary" @click="emit('reload')"><RefreshCw />Reload File</button>
      <button v-else class="primary" :disabled="busy || disabled" @click="apply">
        <LoaderCircle v-if="busy" class="spin" /><CalendarClock v-else />{{
          stored && !busy ? 'Resuming the request' : submitText
        }}
      </button>
    </div>
  </Modal>
</template>
<style scoped>
.tabs {
  width: 100%;
}
.tabs button {
  flex: 1;
}
.roster {
  overflow: auto;
  max-height: clamp(170px, 33dvh, 345px);
  border: 1px solid var(--border);
  border-radius: 12px;
}
.roster label {
  padding: 9px 10px;
  cursor: pointer;
}
.roster label + label {
  border-top: 1px solid var(--border);
}
.roster b {
  display: block;
  overflow-wrap: anywhere;
}
.roster .new {
  color: var(--purple);
  font-weight: 680;
}
.roster .old {
  text-decoration: line-through;
}
.plan select,
.plan input[type='datetime-local'] {
  min-height: 43px;
  max-width: 100%;
  width: 100%;
}
@media (max-width: 390px) {
  .plan .tabs button {
    font-size: 11px;
    padding-inline: 3px;
  }
  .roster .thumb {
    height: 29px;
    width: 29px;
  }
  .roster small {
    font-size: 11px;
  }
}
</style>
