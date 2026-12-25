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
        <b><Check v-if="use" />{{ use ? 'Reused image' : 'Texture already known' }}</b>
        <span>{{ selected.name }}</span>
        <small v-if="matches.length === 1 || use">Image Roblox · {{ selected.image }}</small>
      </div>
    </div>
    <select
      v-if="matches.length > 1 && !use"
      v-model="choice"
      aria-label="Image to be reused"
      :disabled="disabled"
    >
      <option v-for="(item, i) in matches" :key="item.image" :value="i ? item.image : ''">
        {{ item.name }} · {{ item.image }}
      </option>
    </select>
    <div class="action">
      <small v-if="use">The mask will use this texture ID. No new PNG will be sent to Roblox.</small>
      <small v-else>Same pixels. You can keep the existing ID to avoid a new sending of the image.</small>
      <button v-if="use" type="button" class="plain" :disabled="disabled" @click="use = ''">
        <Undo2 />Keep the new PNG
      </button>
      <button v-else type="button" :disabled="disabled" @click="use = selected.image">
        <CopyCheck />Reuse image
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
  border: 1px solid #54487c;
  border-radius: 14px;
  background: var(--raised);
  color: var(--purple);
}
.reuse.accepted {
  background: var(--raised);
  border-color: #2e5b4e;
  color: var(--green);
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
  background: var(--surface);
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
