<script setup lang="ts">
import { computed } from 'vue'
import { deviceZone, isZone } from '../shared/time'
const model = defineModel<string>({ required: true })
const props = defineProps<{ device?: boolean; preferred?: string; disabled?: boolean }>()
const local = deviceZone()
const supported = Intl.supportedValuesOf?.('timeZone') || []
const common = computed(() => [
  ...new Set(
    [
      props.preferred,
      local,
      supported.includes(model.value) ? undefined : model.value,
      'Europe/Paris',
      'Asia/Tokyo',
      'Europe/London',
      'America/New_York',
      'America/Los_Angeles',
      'America/Toronto',
      'Asia/Dubai',
      'Asia/Seoul',
      'Australia/Sydney',
      'UTC',
    ].filter(isZone),
  ),
])
const zones = computed(() => {
  return supported.filter((z) => !common.value.includes(z)).sort((a, b) => a.localeCompare(b, 'fr'))
})
</script>
<template>
  <select
    v-model="model"
    :disabled="disabled"
    :aria-label="device ? 'Fuseau de l’atelier' : 'Fuseau de cette programmation'"
  >
    <option v-if="device" value="">Suivre l’appareil · {{ local }}</option>
    <optgroup label="Repères">
      <option v-for="name in common" :value="name" :key="name">
        {{ name.replaceAll('_', ' ')
        }}{{ name === local && !device ? ' · ici' : name === preferred ? ' · groupe' : '' }}
      </option>
    </optgroup>
    <optgroup v-if="zones.length" label="Tous les fuseaux">
      <option v-for="name in zones" :value="name" :key="name">{{ name.replaceAll('_', ' ') }}</option>
    </optgroup>
  </select>
</template>
<style scoped>
select {
  min-width: 0;
  width: 100%;
  max-width: 100%;
  text-overflow: ellipsis;
}
</style>
