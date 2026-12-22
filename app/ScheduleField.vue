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
    ? new Date(props.seriesGap + 'Z').toLocaleString('fr-FR', {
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
      <b>{{ label || 'Date et heure' }}</b>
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
        >Ce choix vaut pour cette programmation. L’heure saisie reste la même. Pour garder ce fuseau,
        enregistre-le dans ton profil.</small
      >
    </template>
    <input
      type="datetime-local"
      :aria-label="(label || 'Date et heure') + ' · ' + zone"
      :disabled="disabled"
      :min="localInput(Date.now(), zone).slice(0, 10) + 'T00:00'"
      :max="localInput(Date.now() + (maxDays || 366) * 86400000, zone).slice(0, 10) + 'T23:59'"
      v-model="date"
      required
    />
    <small v-if="date && !times.length" class="warn" role="status"
      >Cette heure n’existe pas dans ce fuseau. Choisis une autre heure.</small
    >
    <small v-else-if="missing" class="warn" role="status"
      >Une préparation tombe le {{ missing }}. Cette heure n’existe pas dans ce fuseau. Décale la série ou
      change le rythme.</small
    >
    <div v-if="fold.length > 1" class="repeat" role="status">
      <small
        >{{ times.length === 1 ? 'Dans la série, le ' : 'Le ' }}{{ zoneStamp(fold[0], zone) }} existe deux
        fois. Choisis le passage à utiliser.</small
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
        Ce passage correspond au {{ zoneStamp(fold[second ? 1 : 0], here) }} sur cet appareil.
      </small>
    </div>
    <small class="equivalent" v-if="Number.isFinite(at) && here !== zone" aria-live="polite">
      Sur cet appareil · {{ zoneStamp(at, here) }} ({{ here.replaceAll('_', ' ') }})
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
  color: #4b34aa;
  background: #f4f2ff;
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
