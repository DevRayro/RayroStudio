<script setup lang="ts">
import { ref, watch } from 'vue'
import { normalizeHex } from '../shared/stage'
const props = defineProps<{ value: string; label: string }>()
const emit = defineEmits<{ change: [hex: string] }>()
const raw = ref(''),
  invalid = ref(false)
function reset() {
  raw.value = props.value.toUpperCase()
  invalid.value = false
}
watch(() => props.value, reset, { immediate: true })
function update(input: string, commit = false) {
  raw.value = input
  const hex = normalizeHex(input)
  invalid.value = commit && !hex
  if (hex && (commit || input.replace('#', '').trim().length === 6)) {
    if (hex !== props.value.toLowerCase()) emit('change', hex)
    raw.value = hex.toUpperCase()
  }
}
</script>
<template>
  <div class="hexline">
    <div class="hexfield">
      <input
        type="color"
        :aria-label="label + ' picker'"
        :value="value"
        @input="update(($event.target as HTMLInputElement).value, true)"
      />
      <input
        class="hexnumber"
        type="text"
        :aria-label="label + ' hex'"
        placeholder="#FFDCBA"
        maxlength="8"
        :value="raw"
        autocomplete="off"
        spellcheck="false"
        :aria-invalid="invalid"
        @input="update(($event.target as HTMLInputElement).value)"
        @focus="($event.target as HTMLInputElement).select()"
        @blur="update(raw, true)"
        @keydown.enter.prevent.stop="update(raw, true)"
        @keydown.esc.stop="reset"
      />
    </div>
    <small v-if="invalid" role="alert" class="negative">Use #RGB or #RRGGBB.</small>
  </div>
</template>
<style scoped>
.hexline {
  min-width: 0;
}
.hexfield {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 145px;
}
.hexfield input[type='color'] {
  width: 37px;
  flex-shrink: 0;
  height: 37px;
  padding: 3px;
}
.hexfield .hexnumber {
  font-family: ui-monospace, monospace;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.02em;
  padding: 8px;
  width: 97px;
  height: 37px;
}
input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}
input[type='color']::-webkit-color-swatch {
  border: 0;
  border-radius: 6px;
}
@media (max-width: 860px) {
  .hexfield .hexnumber {
    font-size: 16px;
    width: 104px;
  }
}
</style>
