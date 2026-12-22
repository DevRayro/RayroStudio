<script setup lang="ts">
import { defineAsyncComponent, ref, onMounted, watch } from 'vue'
import {
  ChartNoAxesCombined,
  Clapperboard,
  Box,
  ChevronsUpDown,
  LoaderCircle,
  LockKeyhole,
  ArrowRight,
  CircleAlert,
  CheckCircle2,
  X,
  CloudCheck,
} from '@lucide/vue'
import {
  auth,
  enter,
  message,
  error,
  profile,
  showProfile,
  loading,
  screen,
  navigate,
  sharedMedia,
  notify,
} from './state'
import { receive, registerSharing } from './receive'
import Profile from './Profile.vue'
const Dashboard = defineAsyncComponent(() => import('./Dashboard.vue'))
const Editor = defineAsyncComponent(() => import('./Editor.vue'))
const Workshop = defineAsyncComponent(() => import('./Workshop.vue'))
const pages = [
  { id: 'analytics', name: 'Analytics', icon: ChartNoAxesCombined, view: Dashboard },
  { id: 'video', name: 'Montage', icon: Clapperboard, view: Editor },
  { id: 'ugc', name: 'Atelier UGC', icon: Box, view: Workshop },
]
const code = ref('')
function route() {
  const p = pages.find((x) => x.id === location.hash.slice(1)) || pages[0]
  screen.value = p.id
  document.title = p.name + ' · Rayro Studio'
}
window.addEventListener('hashchange', route)
onMounted(() => {
  let key = ''
  if (location.hash.startsWith('#partage=')) {
    const ref = location.hash.slice(9)
    history.replaceState(null, '', '/')
    void receive(ref)
      .then((data) => {
        sharedMedia.value = data
        navigate(data.reports?.length ? 'analytics' : data.files.length ? 'ugc' : 'video')
      })
      .catch(notify)
  }
  if (location.hash.startsWith('#acces=')) {
    key = location.hash.slice(7)
    history.replaceState(null, '', '/')
  }
  route()
  void enter(key)
})
watch(auth, (ok) => {
  if (ok) {
    code.value = ''
    void registerSharing().catch(() => {})
  } else sharedMedia.value = undefined
})
</script>
<template>
  <div v-if="auth" class="shell">
    <header class="top">
      <div class="wrap bar">
        <a class="brand" href="#analytics"
          ><img src="/mark.svg" alt="" width="34" /><span>Rayro<span>Studio</span></span></a
        >
        <nav>
          <button
            v-for="p in pages"
            :key="p.id"
            :class="{ active: p.id === screen }"
            @click="navigate(p.id)"
            :aria-current="screen === p.id ? 'page' : undefined"
          >
            <component :is="p.icon" />{{ p.name }}
          </button>
        </nav>
        <div class="row account">
          <CloudCheck class="cloud" />
          <button class="profile-button" @click="showProfile = true" title="Profils et accès">
            <img v-if="profile.icon" class="thumb" :src="profile.icon" /><span>{{ profile.name }}</span
            ><ChevronsUpDown />
          </button>
        </div>
      </div>
    </header>
    <main class="wrap">
      <Suspense>
        <KeepAlive :max="3"
          ><component :is="pages.find((x) => x.id === screen)!.view" :key="profile.id + screen"
        /></KeepAlive>
        <template #fallback
          ><div class="empty"><LoaderCircle class="spin" /> Chargement…</div></template
        >
      </Suspense>
    </main>
    <Profile v-if="showProfile" @close="showProfile = false" />
  </div>
  <div v-else class="gate">
    <form @submit.prevent="enter(code.trim())" class="card gateform">
      <a class="brand"
        ><img src="/mark.svg" alt="" width="38" /><span>Rayro<span>Studio</span></span></a
      >
      <div class="gateart">
        <div class="orbit" />
        <div class="cube"><i /><i /><i /></div>
        <span class="star">✦</span><span class="star2">✦</span>
      </div>
      <h1>Ton espace privé</h1>
      <p>Retrouve tes ventes, tes montages et tes accessoires Roblox sur tous tes appareils.</p>
      <label
        >Code d’accès Rayro<input
          autofocus
          type="password"
          placeholder="Saisis ton code privé"
          v-model="code"
          autocomplete="current-password"
          required
      /></label>
      <button class="primary" :disabled="loading">
        {{ loading ? 'Connexion…' : 'Ouvrir le studio' }} <ArrowRight />
      </button>
      <small class="row"><LockKeyhole /> Réservé au propriétaire du studio</small>
    </form>
  </div>
  <div v-if="message" class="toast" :class="{ bad: error }" role="status">
    <CircleAlert v-if="error" /><CheckCircle2 v-else /><span>{{ message }}</span
    ><button class="icon" @click="message = ''"><X /></button>
  </div>
</template>
