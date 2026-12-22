<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, CopyCheck, Undo2 } from '@lucide/vue'
import type { KnownImage } from '../shared/textureKey'
import { fileUrl } from './state'
const props = defineProps<{ matches: KnownImage[]; disabled?: boolean }>()
const use = defineModel<string>({ required: true })
const choice = ref('')
const selected = computed(
  () => props.matches.find((i) => i.image === (use.value || choice.value)) || props.matches[0],
)
</script>
<template>
  <div v-if="selected" class="reuse" :class="{ accepted: use }" aria-live="polite">
    <div class="row heading-match">
      <img class="thumb" :src="fileUrl(selected.file)" alt="" />
      <div class="meta">
        <b><Check v-if="use" />{{ use ? 'Image réutilisée' : 'Texture déjà connue' }}</b>
        <span>{{ selected.name }}</span>
        <small v-if="matches.length === 1 || use">Image Roblox · {{ selected.image }}</small>
      </div>
    </div>
    <select
      v-if="matches.length > 1 && !use"
      v-model="choice"
      aria-label="Image à réutiliser"
      :disabled="disabled"
    >
      <option v-for="(item, i) in matches" :key="item.image" :value="i ? item.image : ''">
        {{ item.name }} · {{ item.image }}
      </option>
    </select>
    <div class="action">
      <small v-if="use"
        >Le masque utilisera cet ID de texture. Aucun nouveau PNG ne sera envoyé à Roblox.</small
      >
      <small v-else
        >Mêmes pixels. Tu peux conserver l’ID existant pour éviter un nouvel envoi de l’image.</small
      >
      <button v-if="use" type="button" class="plain" :disabled="disabled" @click="use = ''">
        <Undo2 />Garder le nouveau PNG
      </button>
      <button v-else type="button" :disabled="disabled" @click="use = selected.image">
        <CopyCheck />Réutiliser l’image
      </button>
    </div>
  </div>
</template>
<style scoped>
.reuse {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  padding: 12px;
  border: 1px solid #dcd6fc;
  border-radius: 14px;
  background: #f6f4ff;
  color: #312570;
}
.reuse.accepted {
  background: #edf9f1;
  border-color: #c1e8cd;
  color: #175e40;
}
.heading-match {
  gap: 10px;
}
.meta {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.meta b {
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.meta span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
}
.meta svg {
  width: 15px;
  height: 15px;
}
.thumb {
  height: 44px;
  width: 44px;
  object-fit: contain;
  background: white;
}
.reuse small {
  font-size: 12px;
  color: inherit;
  line-height: 1.4;
}
.reuse select {
  min-width: 0;
  width: 100%;
  font-size: 13px;
}
.action {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.action small {
  flex: 1 1 175px;
}
.action button {
  flex: 1 1 auto;
  padding: 10px;
  justify-content: center;
  min-height: 40px;
  font-size: 12px;
}
</style>
