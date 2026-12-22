<script setup lang="ts">
import { computed, ref, shallowRef, onMounted, onUnmounted } from 'vue'
import { Bell, BellRing, ChevronDown, LoaderCircle, Check, Box, Monitor, Clapperboard } from '@lucide/vue'
import { api, openAlerts, stamp } from './state'
import { JAPAN, PLACE, UNIVERSE, type Profile } from '../shared/model'
import type { AlertSettings, Alerts } from '../shared/alerts'
import { registerSharing } from './receive'

const props = defineProps<{ group: Profile }>()
const isDesktop =
  props.group.id === JAPAN &&
  props.group.place === PLACE &&
  props.group.universe === UNIVERSE &&
  props.group.keys.place
const mobileApple =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const install =
  mobileApple &&
  !matchMedia('(display-mode: standalone)').matches &&
  !(navigator as Navigator & { standalone?: boolean }).standalone
const supported =
  !install &&
  isSecureContext &&
  'Notification' in window &&
  'PushManager' in window &&
  'serviceWorker' in navigator
const busy = ref(false),
  expanded = ref(openAlerts.value)
const state = ref<AlertSettings>(),
  trouble = ref(''),
  message = ref('')
const empty = (): Alerts => ({ masks: false, movies: false, desktop: false })
const choices = ref<Alerts>(empty())
const worker = shallowRef<ServiceWorkerRegistration>()
const on = (a?: Alerts) => !!(a?.masks || a?.movies || a?.desktop)
const permission = ref(supported ? Notification.permission : 'default')
const current = ref(false),
  visible = ref<HTMLElement>()
let mounted = true
function applicationKey(value: string) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
}
async function fingerprint(url: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
}
const active = computed(() => on(state.value) && permission.value === 'granted' && current.value)
const changed = computed(
  () =>
    !state.value ||
    state.value.masks !== choices.value.masks ||
    state.value.movies !== choices.value.movies ||
    state.value.desktop !== choices.value.desktop,
)
const expired = computed(() => on(state.value) && !active.value)
const label = computed(() =>
  !on(choices.value)
    ? 'Désactiver'
    : active.value
      ? 'Enregistrer'
      : expired.value
        ? 'Réactiver les alertes'
        : 'Activer les alertes',
)
async function load() {
  if (!expanded.value || busy.value) return
  busy.value = true
  trouble.value = message.value = ''
  current.value = false
  worker.value = undefined
  try {
    const s = await api<AlertSettings>('alerts', undefined, props.group.id)
    if (!mounted) return
    state.value = s
    choices.value = on(s)
      ? { masks: s.masks, movies: s.movies, desktop: s.desktop }
      : { masks: true, desktop: isDesktop, movies: false }
    if (!supported) return
    permission.value = Notification.permission
    if (permission.value === 'denied') return
    const registration = await registerSharing()
    if (!registration || !registration.pushManager) throw Error()
    if (!registration.active) {
      const waiting = registration.installing || registration.waiting
      if (waiting)
        await new Promise<void>((done) => {
          const id = setTimeout(done, 4000)
          waiting.addEventListener('statechange', () => {
            if (waiting.state === 'activated') {
              clearTimeout(id)
              done()
            }
          })
        })
    }
    if (!registration.active || new URL(registration.active.scriptURL).pathname !== '/reception/relay.js')
      throw Error()
    const subscription = await registration.pushManager.getSubscription()
    if (subscription) current.value = s.fingerprint === (await fingerprint(subscription.endpoint))
    worker.value = registration
  } catch {
    trouble.value = state.value
      ? 'Le navigateur n’a pas activé le service de notifications. Réessaie depuis une fenêtre normale.'
      : 'Impossible de lire tes réglages. Vérifie ta connexion.'
  } finally {
    busy.value = false
  }
}
function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) void load()
}
async function save(disable = false) {
  if (busy.value || !state.value) return
  const prefs = disable ? empty() : { ...choices.value }
  const subscribe = on(prefs)
  if (subscribe && (!worker.value || permission.value === 'denied')) return
  busy.value = true
  message.value = trouble.value = ''
  const pub = state.value.publicKey
  try {
    // Subscribe only from this click. Do not fetch settings, renew or request
    // notification permission on page load or after a login.
    const subscription = subscribe
      ? await worker.value!.pushManager.subscribe({
          applicationServerKey: applicationKey(pub),
          userVisibleOnly: true,
        })
      : undefined
    if (!mounted) return
    if (supported) permission.value = Notification.permission
    if (subscribe && (!subscription || permission.value !== 'granted')) throw Error()
    const saved = await api<AlertSettings>(
      'alerts',
      subscribe ? { ...prefs, subscription: subscription!.toJSON(), publicKey: pub } : prefs,
      props.group.id,
    )
    const previous = state.value
    state.value = saved
    choices.value = prefs
    if (!subscribe && saved.active === 0 && current.value && worker.value) {
      const previousSubscription = await worker.value.pushManager.getSubscription().catch(() => null)
      if (previousSubscription && previous.fingerprint === (await fingerprint(previousSubscription.endpoint)))
        await previousSubscription.unsubscribe().catch(() => false)
    }
    current.value = !!saved.active
    message.value = subscribe ? 'Alertes actives sur cet appareil.' : 'Alertes désactivées pour ce groupe.'
  } catch (e) {
    if (supported) permission.value = Notification.permission
    if (permission.value === 'denied' && subscribe) return
    trouble.value = (e as any)?.status
      ? (e as Error).message
      : (e as Error)?.name === 'NotAllowedError'
        ? 'Autorisation non accordée. Aucun réglage modifié.'
        : 'Modification non confirmée. Relis les réglages avant de réessayer.'
  } finally {
    busy.value = false
  }
}
onMounted(() => {
  if (!expanded.value) return
  openAlerts.value = false
  visible.value?.scrollIntoView({ block: 'start' })
  void load()
})
onUnmounted(() => {
  mounted = false
})
</script>
<template>
  <section class="alerts" ref="visible">
    <button class="row wide-button" type="button" :aria-expanded="expanded" @click="toggle" :disabled="busy">
      <BellRing v-if="active" /><Bell v-else />
      <span class="grow">Alertes sur cet appareil</span>
      <Check v-if="active && !expanded" class="active-alert" />
      <LoaderCircle v-if="busy" class="spin" /><ChevronDown v-else class="caret" />
    </button>
    <div v-if="expanded" class="stack tight options">
      <small v-if="install"
        >Sur iPhone ou iPad, utilise Partager puis « Sur l’écran d’accueil ». Ouvre Rayro depuis son icône
        pour activer les alertes.</small
      >
      <small v-else-if="!supported"
        >Ce navigateur ne gère pas les alertes web. Essaie une version récente de Chrome, Safari ou
        Firefox.</small
      >
      <small v-else-if="permission === 'denied'"
        >Notifications bloquées. Tu peux autoriser Rayro dans les réglages de ton appareil.</small
      >
      <template v-else-if="state && worker">
        <small
          >Pour <strong>{{ group.name }}</strong> sur cet appareil, même si tu as fermé Rayro.</small
        >
        <label class="row">
          <Box /><span class="grow">Masques UGC<small>Prêts à soumettre, archivés ou à vérifier</small></span
          ><input type="checkbox" v-model="choices.masks" :disabled="busy" />
        </label>
        <label class="row" v-if="isDesktop">
          <Monitor /><span class="grow">Studio distant<small>Bureau prêt ou démarrage interrompu</small></span
          ><input type="checkbox" v-model="choices.desktop" :disabled="busy" />
        </label>
        <label class="row">
          <Clapperboard /><span class="grow"
            >Exports MP4<small>Vidéo disponible ou export à vérifier</small></span
          ><input type="checkbox" v-model="choices.movies" :disabled="busy" />
        </label>
        <small v-if="expired"
          >L’abonnement du navigateur n’est plus actif. Réactive les alertes pour ce groupe.</small
        >
        <small
          >Le nom des créations reste privé. Les alertes s’arrêtent à la déconnexion ou le
          {{ stamp(state.until) }}.</small
        >
      </template>
      <div v-if="state" class="row wraprow">
        <button
          v-if="worker && permission !== 'denied' && supported"
          type="button"
          class="primary grow"
          @click="save()"
          :disabled="busy || (!changed && !expired) || (!on(choices) && !on(state))"
        >
          {{ label }}
        </button>
        <button
          type="button"
          v-if="on(state) && (!worker || on(choices) || permission === 'denied')"
          @click="save(true)"
          :disabled="busy"
        >
          Désactiver
        </button>
      </div>
      <div v-if="trouble" class="stack tight" role="alert">
        <small class="warn">{{ trouble }}</small>
        <button type="button" @click="load" :disabled="busy">Relire les réglages</button>
      </div>
      <small v-if="message" class="active-alert" role="status">{{ message }}</small>
    </div>
  </section>
</template>
<style scoped>
.alerts {
  border: 1px solid var(--border);
  border-radius: 14px;
  margin: 0 0 18px;
  scroll-margin-top: 55px;
}
.wide-button {
  width: 100%;
  text-align: left;
  border: none;
  box-shadow: none;
  background: transparent;
  padding: 13px 15px;
}
.wide-button[aria-expanded='true'] .caret {
  transform: rotate(180deg);
}
.options {
  padding: 0 15px 15px;
}
.options label {
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
}
.options label svg,
.wide-button svg:first-child {
  color: var(--purple);
  flex-shrink: 0;
}
.options small {
  line-height: 1.55;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.active-alert {
  color: #177454;
}
</style>
