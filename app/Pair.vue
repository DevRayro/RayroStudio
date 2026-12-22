<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import { QrCode, RefreshCw, X, LoaderCircle } from '@lucide/vue'
import { api } from './state'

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
        if (seq === generation && !r.valid) finish('Code utilisé ou remplacé. Il ne fonctionne plus.')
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
</style>
