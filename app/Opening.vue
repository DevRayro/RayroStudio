<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { LoaderCircle, CloudOff, RefreshCw } from '@lucide/vue'
import { screen, sharedMedia } from './state'
const props = defineProps<{ error?: unknown; sharing?: boolean }>()
const offline = ref(!navigator.onLine)
const slow = ref(false)
const name = computed(() =>
  props.sharing
    ? 'shared files'
    : screen.value === 'ugc'
      ? 'UGC workshop'
      : screen.value === 'video'
        ? 'video editor'
        : 'sales analytics',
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
    <h2 v-if="offline">Connection interrupted</h2>
    <h2 v-else-if="error">Could not open {{ name }}</h2>
    <h2 v-else>Opening {{ name }}…</h2>
    <p v-if="offline">Connect to the internet to open your studio.</p>
    <p v-else-if="error">
      An application file is unavailable. You can always go back to another tab in the studio.
    </p>
    <p v-else-if="slow">
      Loading takes longer than expected. The page will open as soon as the transfer is complete.
    </p>
    <template v-if="error">
      <small v-if="sharedMedia">After updating, share your files or link again.</small>
      <small v-else>Before reloading, save any changes in the other tabs.</small>
      <button class="primary" :disabled="offline" @click="refresh"><RefreshCw />Reload Rayro</button>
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
