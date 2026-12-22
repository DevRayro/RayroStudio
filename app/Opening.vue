<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { LoaderCircle, CloudOff, RefreshCw } from '@lucide/vue'
import { screen, sharedMedia } from './state'
const props = defineProps<{ error?: unknown; sharing?: boolean }>()
const offline = ref(!navigator.onLine)
const slow = ref(false)
const name = computed(() =>
  props.sharing
    ? 'du partage'
    : screen.value === 'ugc'
      ? 'de l’atelier UGC'
      : screen.value === 'video'
        ? 'du montage'
        : 'des ventes',
)
let timer = 0
function change() {
  offline.value = !navigator.onLine
}
onMounted(() => {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  timer = window.setTimeout(() => (slow.value = true), 5000)
})
onUnmounted(() => {
  window.removeEventListener('online', change)
  window.removeEventListener('offline', change)
  clearTimeout(timer)
})
function refresh() {
  window.location.reload()
}
</script>
<template>
  <section class="card empty opening" :role="error ? 'alert' : 'status'" :aria-busy="!error">
    <CloudOff v-if="error || offline" />
    <LoaderCircle v-else class="spin" />
    <h2 v-if="offline">Connexion interrompue</h2>
    <h2 v-else-if="error">Chargement {{ name }} interrompu</h2>
    <h2 v-else>Ouverture {{ name }}…</h2>
    <p v-if="offline">Retrouve une connexion pour accéder aux données de ton studio.</p>
    <p v-else-if="error">
      Un fichier de l’application est indisponible. Tu peux toujours revenir dans un autre onglet du studio.
    </p>
    <p v-else-if="slow">
      Le chargement prend plus de temps que prévu. La page s’ouvrira dès que le transfert sera terminé.
    </p>
    <template v-if="error">
      <small v-if="sharedMedia">Après l’actualisation, partage à nouveau tes fichiers ou ton lien.</small>
      <small v-else
        >Avant de recharger, enregistre les éventuelles modifications dans les autres onglets.</small
      >
      <button class="primary" :disabled="offline" @click="refresh"><RefreshCw />Recharger Rayro</button>
    </template>
  </section>
</template>
<style scoped>
.opening {
  margin: 24px auto;
  width: min(100%, 520px);
  min-height: 200px;
}
.opening p,
.opening small {
  max-width: 42ch;
}
</style>
