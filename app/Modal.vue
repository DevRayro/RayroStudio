<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { X } from '@lucide/vue'
defineProps<{ title: string; wide?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dlg = ref<HTMLDialogElement>()
onMounted(() => dlg.value?.showModal())
onBeforeUnmount(() => dlg.value?.close())
</script>
<template>
  <dialog
    ref="dlg"
    :class="{ wide }"
    @cancel.prevent="emit('close')"
    @click.self="emit('close')"
    :aria-label="title"
  >
    <article>
      <header class="row between">
        <h2>{{ title }}</h2>
        <button class="icon" title="Fermer" @click="emit('close')"><X /></button>
      </header>
      <slot />
    </article>
  </dialog>
</template>
