<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { QrCode, RefreshCw, X, LoaderCircle, LogOut, MonitorSmartphone } from '@lucide/vue'
import { api, stamp } from './state'

type Device = {
  id: string
  label: string
  method: 'code' | 'qr' | 'other'
  current: boolean
  expires: number
}
const visible = ref(false),
  devices = ref<Device[]>([]),
  reading = ref(false),
  revoke = ref(''),
  failure = ref('')
const method = { code: 'Code personnel', qr: 'QR temporaire', other: 'Accès existant' }
async function sessions(remove?: string) {
  if (reading.value) return
  reading.value = true
  failure.value = ''
  try {
    devices.value = await api<Device[]>('devices', remove ? { revoke: remove, confirm: true } : undefined)
    revoke.value = ''
  } catch (e) {
    failure.value = (e as Error).message
  } finally {
    reading.value = false
  }
}
function toggle() {
  visible.value = !visible.value
  revoke.value = ''
  if (visible.value) void sessions()
}

const busy = ref(false),
  pic = ref(''),
  seconds = ref(0),
  msg = ref('')
let generation = 0,
  active = '',
  timer = 0,
  poll = 0,
  checking = false
function finish(reason = '') {
  generation++
  clearInterval(timer)
  clearInterval(poll)
  msg.value = reason
  pic.value = ''
  busy.value = false
  const previous = active
  active = ''
  if (previous) void api('pair', { cancel: previous }).catch(() => {})
}
async function pair() {
  finish()
  busy.value = true
  const seq = generation
  try {
    const QRCode = await import('qrcode')
    if (generation !== seq) return
    const { id, code, expires } = await api<{ id: string; code: string; expires: number }>('pair', {})
    if (generation !== seq) {
      void api('pair', { cancel: id }).catch(() => {})
      return
    }
    active = id
    const png = await QRCode.toDataURL(location.origin + '/#acces=' + code, {
      width: 440,
      margin: 4,
      errorCorrectionLevel: 'M',
    })
    if (seq !== generation) return
    pic.value = png
    const tick = () => {
      seconds.value = Math.max(0, Math.ceil((expires - Date.now()) / 1000))
      if (!seconds.value) finish('Ce code a expiré.')
    }
    timer = window.setInterval(tick, 500)
    tick()
    if (seq !== generation) return
    poll = window.setInterval(async () => {
      if (checking) return
      checking = true
      try {
        const r = await api<{ valid: boolean }>('pair?id=' + id)
        if (seq === generation && !r.valid) {
          finish('Code utilisé ou remplacé. Il ne fonctionne plus.')
          if (visible.value) void sessions()
        }
      } catch {
        if (generation === seq) finish('Vérification interrompue. Crée un nouveau code.')
      } finally {
        checking = false
      }
    }, 2500)
  } catch (e) {
    if (seq === generation) finish((e as Error).message)
  } finally {
    if (seq === generation) busy.value = false
  }
}
onBeforeUnmount(() => finish())
</script>
<template>
  <div class="stack tight device">
    <div class="row between wraprow">
      <div>
        <h3>Connecter mon téléphone</h3>
        <small>Accès complet · 1 scan · 2 minutes</small>
      </div>
      <button type="button" @click="pair()" :disabled="busy">
        <LoaderCircle class="spin" v-if="busy" /><RefreshCw v-else-if="pic" /><QrCode v-else />{{
          pic ? 'Renouveler' : 'Créer un QR'
        }}
      </button>
    </div>
    <template v-if="pic">
      <img :src="pic" alt="QR code privé à usage unique" />
      <strong>Expire dans {{ seconds }} s</strong>
      <small>Scanne-le avec ton téléphone. Garde ce code pour toi, il ouvre tous tes profils.</small>
      <button type="button" @click="finish()"><X />Annuler le code</button>
    </template>
    <small v-if="msg" role="status">{{ msg }}</small>
    <div class="row between">
      <button type="button" class="plain" :aria-expanded="visible" @click="toggle">
        <MonitorSmartphone />Appareils connectés
      </button>
      <button
        v-if="visible"
        type="button"
        class="icon"
        title="Actualiser les appareils"
        :disabled="reading"
        @click="sessions()"
      >
        <RefreshCw :class="{ spin: reading }" />
      </button>
    </div>
    <div v-if="visible" class="stack tight">
      <small v-if="failure" class="warn">{{ failure }}</small>
      <div v-for="d in devices" :key="d.id" class="session">
        <div class="row between wraprow">
          <b>{{ d.label }}</b>
          <span v-if="d.current" class="tag good">Cet appareil</span>
          <button
            v-else-if="revoke !== d.id"
            type="button"
            class="plain danger"
            :disabled="reading"
            @click="revoke = d.id"
          >
            <LogOut /> Déconnecter
          </button>
        </div>
        <small>{{ method[d.method] }} · connexion le {{ stamp(d.expires - 30 * 86400000) }}</small>
        <div class="row wraprow" v-if="revoke === d.id">
          <button type="button" @click="revoke = ''" :disabled="reading">Annuler</button>
          <button type="button" class="danger" :disabled="reading" @click="sessions(d.id)">
            Fermer cette session
          </button>
        </div>
      </div>
      <small
        >Chaque navigateur a sa propre session. Renouveler un QR laisse les appareils déjà connectés
        actifs.</small
      >
    </div>
  </div>
</template>
<style scoped>
.device {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 14px;
  margin-bottom: 16px;
}
.device img {
  width: min(235px, 100%);
  height: auto;
  align-self: center;
}
.device strong {
  text-align: center;
}
.device small {
  line-height: 1.55;
}
.device h3 {
  margin-bottom: 3px;
}
.session {
  border-top: 1px solid var(--border);
  padding-top: 10px;
}
.session b {
  font-size: 14px;
}
.session small {
  margin: 4px 0;
}
</style>
