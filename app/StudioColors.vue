<script setup lang="ts">
import { studios } from '../shared/stage'
import type { Clip } from './film'
import HexField from './HexField.vue'
defineProps<{ clip: Clip }>()
const emit = defineEmits<{ set: [hex: string] }>()
</script>
<template>
  <div class="studio-colors stack tight">
    <div class="row between">
      <b>Backdrop</b><HexField label="Backdrop" :value="clip.bg" @change="emit('set', $event)" />
    </div>
    <div class="swatches">
      <button
        v-for="[name, wall, mid, floor] of studios"
        :key="mid"
        type="button"
        :aria-label="name + ' backdrop'"
        :title="name + ' · ' + mid"
        :aria-pressed="clip.bg.toLowerCase() === mid"
        :style="{
          background:
            clip.back === 'solid' ? mid : 'linear-gradient(' + wall + ',' + mid + ' 53%,' + floor + ' 78%)',
        }"
        @click="emit('set', mid)"
      />
    </div>
  </div>
</template>
<style scoped>
.swatches {
  display: grid;
  grid-template-columns: repeat(10, 1fr);
  gap: 5px;
  padding: 3px;
}
.swatches button {
  width: 100%;
  border-radius: 8px;
  padding: 0;
  min-height: 32px;
  border: 1px solid #ffffff20;
}
.swatches button[aria-pressed='true'] {
  outline: 2px solid #ddd6ff;
  outline-offset: 2px;
}
.swatches button:hover {
  border-color: white;
  transform: translateY(-2px);
}
</style>
