<script setup lang="ts">
import { onMounted, ref, computed, shallowRef } from 'vue'
import { Clapperboard, CheckCircle2 } from '@lucide/vue'
import { api, notify, profiles } from './state'

const props = defineProps<{ pid: string; disabled: boolean }>()
const access = ref<{ enabled: boolean; connected: boolean; canManage: boolean }>()
const busy = ref(false)
const agreed = ref(false)
const closing = ref(false)
const proof = ref('')
const ownerFile = shallowRef<File>()
const picker = ref<HTMLInputElement>()
const ready = computed(() => access.value?.canManage || !!proof.value.trim() || !!ownerFile.value)
function chooseFile(e: Event) {
  const field = e.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  if (!file) return
  if (file.size > 192 || !/\.(code|access)$/i.test(file.name))
    return notify('Choose your Rayro owner code file.', true)
  proof.value = ''
  ownerFile.value = file
}
function clear() {
  proof.value = ''
  ownerFile.value = undefined
  closing.value = false
}
onMounted(async () => {
  try {
    access.value = await api('video-login', undefined, props.pid)
  } catch (e) {
    notify(e)
  }
})
async function change(action: 'begin' | 'disconnect') {
  if (
    !access.value?.enabled ||
    !ready.value ||
    props.disabled ||
    busy.value ||
    (action === 'begin' ? !agreed.value : !closing.value)
  )
    return
  busy.value = true
  try {
    const ownerCode = access.value.canManage
      ? undefined
      : (ownerFile.value ? await ownerFile.value.text() : proof.value).trim()
    proof.value = ''
    ownerFile.value = undefined
    const reply = await api('video-login', { action, ownerCode }, props.pid)
    if (action === 'begin') {
      const url = new URL(reply.url)
      if (url.origin !== 'https://apis.roblox.com' || url.pathname !== '/oauth/v1/authorize')
        throw Error('Invalid Roblox authorization link.')
      location.assign(url.href)
      return
    }
    access.value.connected = false
    const profile = profiles.value.find((p) => p.id === props.pid)
    if (profile) profile.videoConnected = false
    agreed.value = false
    closing.value = false
    if (reply.revoked) notify('Video items disconnected. Saved projects are still available.')
    else
      notify(
        'Disconnected from Rayro. Remove Rayro Studio Video in Roblox under Settings → Connected Apps.',
        true,
      )
  } catch (e) {
    notify(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="video-access stack tight" v-if="access?.enabled">
    <div class="row between wraprow">
      <h3><Clapperboard /> Video items</h3>
      <span class="row" v-if="access.connected"><CheckCircle2 /> Connected</span>
    </div>
    <div v-if="!access.canManage && (!access.connected || closing)" class="stack tight">
      <small
        >Owner confirmation is required to change this connection. The Rayro code stays on this site.</small
      >
      <div class="row wraprow">
        <input
          v-if="!ownerFile"
          v-model="proof"
          type="password"
          placeholder="Rayro owner code"
          autocomplete="off"
          aria-label="Video access owner code"
          maxlength="180"
          :disabled="busy || disabled"
          @keydown.enter.prevent
        />
        <button type="button" class="plain" v-if="ownerFile" @click="ownerFile = undefined" :disabled="busy">
          Owner file selected · Clear
        </button>
        <button type="button" v-else @click="picker?.click()" :disabled="busy || disabled">
          Use owner file
        </button>
        <input hidden ref="picker" type="file" accept=".code,.access" @change="chooseFile" />
      </div>
    </div>
    <template v-if="access.connected">
      <small>All group devices can import original catalogue items by link or ID.</small>
      <div>
        <button type="button" :disabled="busy || disabled" v-if="!closing" @click="closing = true">
          Disconnect
        </button>
        <div v-else class="stack tight">
          <small>Stop new authorized imports on all devices? Saved projects keep their files.</small>
          <div class="row wraprow">
            <button type="button" :disabled="busy" @click="clear">Cancel</button>
            <button type="button" :disabled="busy || disabled || !ready" @click="change('disconnect')">
              Disconnect video items
            </button>
          </div>
        </div>
      </div>
    </template>
    <template v-else>
      <small
        >Authorize Roblox once for this group. Rayro uses the legacy asset permission only to read requested
        catalogue models, meshes and textures.</small
      >
      <label class="row">
        <input type="checkbox" v-model="agreed" :disabled="busy || disabled" />
        <small>Allow all devices signed in to this Rayro group to import video items.</small>
      </label>
      <small
        >By using this feature you agree to the
        <a href="/video-access.html" target="_blank" rel="noopener">video terms and privacy policy</a>
        and the
        <a href="https://en.help.roblox.com/hc/en-us/articles/115004647846" target="_blank" rel="noopener"
          >Roblox Terms of Use</a
        >.</small
      >
      <div>
        <button
          type="button"
          class="primary"
          :disabled="disabled || busy || !agreed || !ready"
          @click="change('begin')"
        >
          Connect video items
        </button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.video-access {
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 16px;
  margin-bottom: 12px;
}
.video-access h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}
.video-access span {
  font-size: 0.82rem;
  color: var(--green);
}
.video-access input[type='password'] {
  min-width: 120px;
  flex: 1;
}
.video-access input[type='checkbox'] {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
}
.video-access a {
  text-decoration: underline;
}
</style>
