<script setup lang="ts">
import { defineAsyncComponent, ref, onMounted, watch, type Component } from 'vue'
import {
  ChartNoAxesCombined,
  Clapperboard,
  Box,
  ChevronsUpDown,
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
  profiles,
  activate,
  pendingAlert,
  openAlerts,
  openCredential,
  returnToStudio,
  studioVisible,
  showProfile,
  loading,
  screen,
  navigate,
  sharedMedia,
  notify,
} from './state'
import { receive, registerSharing } from './receive'
import { alertLink, videoNotice } from '../shared/alerts'
import Profile from './Profile.vue'
import Opening from './Opening.vue'
import StudioResume from './StudioResume.vue'
function page(loader: () => Promise<{ default: Component }>) {
  return defineAsyncComponent({
    loader,
    loadingComponent: Opening,
    errorComponent: Opening,
    delay: 100,
    timeout: 30000,
    onError(_, retry, fail, attempt) {
      if (attempt === 1 && navigator.onLine) window.setTimeout(retry, 600)
      else fail()
    },
  })
}
const Dashboard = page(() => import('./Dashboard.vue'))
const Editor = page(() => import('./Editor.vue'))
const Workshop = page(() => import('./Workshop.vue'))
const sharing = ref(false)
const pages = [
  { id: 'analytics', name: 'Analytics', icon: ChartNoAxesCombined, view: Dashboard },
  { id: 'video', name: 'Montage', icon: Clapperboard, view: Editor },
  { id: 'ugc', name: 'Atelier UGC', icon: Box, view: Workshop },
]
const code = ref('')
function route() {
  const alert = alertLink(location.hash)
  if (alert && auth.value) {
    const target = profiles.value.find((x) => x.group === alert.group)
    if (target) {
      if (profile.value.id !== target.id) activate(target.id)
      pendingAlert.value = alert
    } else notify('Ce groupe n’est plus disponible dans Rayro.', true)
    history.replaceState(null, '', '/#' + (videoNotice(alert.kind) ? 'video' : 'ugc'))
  }
  const p = pages.find((x) => x.id === location.hash.slice(1)) || pages[0]
  screen.value = p.id
  document.title = p.name + ' · Rayro Studio'
}
window.addEventListener('hashchange', route)
onMounted(() => {
  let key = ''
  if (location.hash.startsWith('#partage=')) {
    const ref = location.hash.slice(9)
    sharing.value = true
    history.replaceState(null, '', '/')
    void receive(ref)
      .then((data) => {
        sharedMedia.value = data
        navigate(data.reports?.length ? 'analytics' : data.files.length ? 'ugc' : 'video')
      })
      .catch(notify)
      .finally(() => (sharing.value = false))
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
    if (alertLink(location.hash)) route()
    void registerSharing().catch(() => {})
  } else {
    returnToStudio.value = ''
    sharedMedia.value = undefined
    pendingAlert.value = undefined
    openAlerts.value = false
    showProfile.value = false
  }
})
watch(showProfile, (visible) => {
  if (!visible) {
    openAlerts.value = false
    openCredential.value = undefined
  }
})
</script>
<template>
  <div v-if="auth" class="shell">
    <header class="top">
      <div class="wrap bar">
        <a class="brand" href="#analytics"
          ><img src="/mark.svg?v=800e7ef0" alt="" width="42" height="42" /><span
            >Rayro<span>Studio</span></span
          ></a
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
    <StudioResume
      v-if="returnToStudio && !studioVisible && !sharing"
      :key="returnToStudio"
      :pid="returnToStudio"
    />
    <main class="wrap">
      <Opening v-if="sharing" sharing />
      <KeepAlive v-else :max="3"
        ><component :is="pages.find((x) => x.id === screen)!.view" :key="profile.id + screen"
      /></KeepAlive>
    </main>
    <Profile v-if="showProfile" @close="showProfile = false" />
  </div>
  <div v-else class="gate">
    <form @submit.prevent="enter(code.trim())" class="card gateform">
      <a class="brand"
        ><img src="/mark.svg?v=800e7ef0" alt="" width="50" height="50" /><span
          >Rayro<span>Studio</span></span
        ></a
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
