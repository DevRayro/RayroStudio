<script setup lang="ts">
import { computed, ref } from 'vue'
import { Globe2, ChevronDown } from '@lucide/vue'
import { deviceZone, occurrences, localInput, offsetText, zoneStamp } from '../shared/time'
import ZonePicker from './ZonePicker.vue'

const date = defineModel<string>({ required: true })
const zone = defineModel<string>('zone', { required: true })
const second = defineModel<boolean>('second', { required: true })
const props = defineProps<{
  label?: string
  preferred?: string
  disabled?: boolean
  maxDays?: number
  seriesFold?: number[]
  seriesGap?: string
}>()
const opened = ref(false)
const here = deviceZone()
const times = computed(() => occurrences(date.value, zone.value))
const fold = computed(() => (times.value.length > 1 ? times.value : props.seriesFold || []))
const at = computed(() => times.value[second.value ? times.value.length - 1 : 0])
const missing = computed(() =>
  props.seriesGap
    ? new Date(props.seriesGap + 'Z').toLocaleString('en-GB', {
        timeZone: 'UTC',
        dateStyle: 'long',
        timeStyle: 'short',
      })
    : '',
)
</script>
<template>
  <div class="schedule-field">
    <div class="row between wraprow">
      <b>{{ label || 'Date and time' }}</b>
      <button
        type="button"
        class="plain zone-button"
        :aria-expanded="opened"
        :disabled="disabled"
        @click="opened = !opened"
      >
        <Globe2 />{{ zone.replaceAll('_', ' ') }}<ChevronDown />
      </button>
    </div>
    <template v-if="opened">
      <ZonePicker v-model="zone" :preferred="preferred" :disabled="disabled" />
      <small
        >Changing the time zone keeps the same clock time. Save a default time zone in your profile.</small
      >
    </template>
    <input
      type="datetime-local"
      :aria-label="(label || 'Date and time') + ' · ' + zone"
      :disabled="disabled"
      :min="localInput(Date.now(), zone).slice(0, 10) + 'T00:00'"
      :max="localInput(Date.now() + (maxDays || 366) * 86400000, zone).slice(0, 10) + 'T23:59'"
      v-model="date"
      required
    />
    <small v-if="date && !times.length" class="warn" role="status"
      >This time doesn't exist in this zone. Choose another time.</small
    >
    <small v-else-if="missing" class="warn" role="status"
      >A preparation falls on {{ missing }}. This time does not exist in this time zone. Shift the batch or
      change the interval.</small
    >
    <div v-if="fold.length > 1" class="repeat" role="status">
      <small
        >{{ times.length === 1 ? 'In the series, the ' : 'On ' }}{{ zoneStamp(fold[0], zone) }} occurs twice.
        Choose which time to use.</small
      >
      <div class="tabs">
        <button
          v-for="(value, i) in fold"
          :key="value"
          type="button"
          :class="{ active: second === !!i }"
          :aria-pressed="second === !!i"
          :disabled="disabled"
          @click="second = !!i"
        >
          {{ i ? '2ᵉ' : '1ᵉʳ' }} · {{ offsetText(value, zone) }}
        </button>
      </div>
      <small v-if="times.length === 1 && here !== zone" aria-live="polite">
        On this device, the selected time is {{ zoneStamp(fold[second ? 1 : 0], here) }}.
      </small>
    </div>
    <small class="equivalent" v-if="Number.isFinite(at) && here !== zone" aria-live="polite">
      On this device · {{ zoneStamp(at, here) }} ({{ here.replaceAll('_', ' ') }})
    </small>
  </div>
</template>
<style scoped>
.schedule-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 7px;
  min-width: 0;
}
.schedule-field b {
  font-size: 13px;
  font-weight: 650;
}
.zone-button {
  padding: 3px 0;
  gap: 4px;
  max-width: 100%;
  font-size: 12px;
  min-height: 28px;
  overflow-wrap: anywhere;
}
.zone-button svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}
.schedule-field input {
  min-width: 0;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
}
.schedule-field small {
  font-size: 12px;
  line-height: 1.55;
}
.schedule-field .equivalent {
  color: var(--purple);
  background: var(--raised);
  padding: 7px 10px;
  border-radius: 10px;
}
.repeat {
  display: grid;
  gap: 6px;
}
.repeat .tabs {
  width: 100%;
}
.repeat button {
  flex: 1;
  justify-content: center;
  font-size: 13px;
  padding: 7px 4px;
  min-height: 44px;
}
</style>
