<script setup lang="ts" generic="T extends { name: string }">
import { ref, watch } from 'vue'
import { MonitorSmartphone, Trash2 } from '@lucide/vue'
import { stamp } from './state'
import type { Copy } from './scratch'

const props = defineProps<{
  notes: Copy<T>[]
  corrupt: boolean
  busy: boolean
  hint: (doc: T) => string
  preview?: (copy: Copy<T>) => string | Blob | Promise<Blob> | undefined
  title?: string
  concise?: boolean
  action?: (doc: T) => string
  remove: (copy: Copy<T>) => Promise<boolean>
}>()
defineEmits<{ restore: [copy: Copy<T>] }>()
const confirming = ref(''),
  deleting = ref(false),
  warning = ref('')
const icons = ref<Record<string, string>>({})
watch(
  () => props.notes,
  (list, _, cleanup) => {
    confirming.value = ''
    const urls: string[] = []
    icons.value = {}
    let active = true
    async function show(note: Copy<T>) {
      try {
        const image = await props.preview?.(note)
        if (!active) return
        if (image instanceof Blob) {
          const url = URL.createObjectURL(image)
          urls.push(url)
          icons.value[note.rev] = url
        } else if (image) icons.value[note.rev] = image
      } catch {
        /* A corrupt thumbnail does not block the rest of the list. */
      }
    }
    for (const note of list) {
      void show(note)
    }
    cleanup(() => {
      active = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    })
  },
  { immediate: true },
)
async function forget(copy: Copy<T>) {
  warning.value = ''
  if (confirming.value !== copy.rev) {
    confirming.value = copy.rev
    return
  }
  deleting.value = true
  if (!(await props.remove(copy)))
    warning.value = 'La copie a changé ou reste inaccessible. Vérifie la liste.'
  confirming.value = ''
  deleting.value = false
}
</script>
<template>
  <section class="local stack tight" v-if="notes.length || corrupt">
    <strong class="row"><MonitorSmartphone />{{ title || 'Sur cet appareil' }}</strong>
    <p v-if="notes.length && !concise">
      Enregistrement non confirmé. Ces copies chiffrées restent récupérables pendant sept jours dans cette
      session. Un autre onglet peut encore les modifier.
    </p>
    <article v-for="copy in notes" :key="copy.rev" class="stack tight">
      <div class="row">
        <img v-if="icons[copy.rev]" class="thumb" :src="icons[copy.rev]" alt="" loading="lazy" />
        <div class="grow">
          <b class="truncate">{{ copy.doc.name || 'Sans titre' }}</b>
          <small>{{ stamp(copy.at) }} · {{ hint(copy.doc) }}</small>
        </div>
      </div>
      <div class="row wraprow">
        <button :disabled="busy || deleting" @click="$emit('restore', copy)">
          {{ action?.(copy.doc) || 'Ouvrir en copie' }}
        </button>
        <button
          :disabled="busy || deleting"
          class="danger ghost"
          :aria-label="'Effacer la copie locale ' + copy.doc.name"
          @click="forget(copy)"
        >
          <Trash2 />{{ confirming === copy.rev ? 'Confirmer' : '' }}
        </button>
        <button v-if="confirming === copy.rev" class="plain" @click="confirming = ''">Annuler</button>
      </div>
      <small v-if="confirming === copy.rev">Seule la copie sur cet appareil sera effacée.</small>
    </article>
    <p v-if="warning" class="warn">{{ warning }}</p>
    <p v-if="corrupt" class="warn">
      Une copie sur cet appareil est illisible. Les autres restent accessibles.
    </p>
  </section>
</template>
<style scoped>
.local {
  border: 1px solid var(--border);
  background: var(--bg);
  border-radius: 14px;
  padding: 14px;
}
.local article {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px;
  min-width: 0;
}
.local .grow {
  min-width: 0;
  overflow-wrap: anywhere;
}
.local .truncate,
.local small {
  display: block;
}
.local small {
  margin-top: 3px;
}
.local p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}
.local button {
  font-size: 13px;
}
</style>
