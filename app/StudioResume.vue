<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { Monitor, Power, LoaderCircle, RefreshCw } from '@lucide/vue'
import {
  returnToStudio,
  studioVisible,
  auth,
  profiles,
  activate,
  current,
  navigate,
  pendingAlert,
  notify,
} from './state'
import { desktop, type Status } from './studioStatus'

const props = defineProps<{ pid: string }>()
const row = ref<Status>(),
  asking = ref(''),
  stopping = ref(false),
  problem = ref(false)
const now = ref(Date.now())
let live = true,
  delta = 0,
  poll = 0,
  clock = 0,
  rev = 0
const present = () => live && auth.value && !studioVisible.value && returnToStudio.value === props.pid
const closing = computed(() => stopping.value || row.value?.phase === 'closing')
const left = computed(() => {
  const sec = Math.max(0, Math.ceil(((row.value?.until || 0) - now.value) / 1000))
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')
})
function later(ms: number) {
  clearTimeout(poll)
  if (present() && !document.hidden) poll = window.setTimeout(read, ms)
}
function update(next: Status) {
  if (!present()) return
  if (next.phase === 'off' || next.phase === 'occupied' || !next.ticket) {
    returnToStudio.value = ''
    if (next.failed) notify('Studio couldn’t start. The masks stay in line.', true)
    else if (stopping.value || row.value?.phase === 'closing') notify('Studio closed.')
    return
  }
  if (asking.value !== next.ticket || next.phase === 'closing') asking.value = ''
  if (next.serverTime) {
    delta = next.serverTime - Date.now()
    now.value = next.serverTime
  }
  row.value = next
  problem.value = false
  later(next.phase === 'open' ? 17000 : 2100)
}
async function read() {
  if (!present() || document.hidden || stopping.value) return
  clearTimeout(poll)
  const seq = ++rev
  try {
    const result = await desktop(props.pid)
    if (seq === rev) update(result)
  } catch {
    if (seq !== rev || !present()) return
    problem.value = true
    later(5500)
  }
}
function resume() {
  if (!present() || closing.value) return
  const group = profiles.value.find((p) => p.id === props.pid)
  if (!group) return
  if (current.value !== props.pid) activate(props.pid)
  pendingAlert.value = { kind: 'desktop', group: group.group }
  navigate('ugc')
}
async function finish() {
  if (!present() || closing.value || !asking.value || asking.value !== row.value?.ticket) return
  const ticket = asking.value
  asking.value = ''
  stopping.value = true
  clearTimeout(poll)
  ++rev
  try {
    update(await desktop(props.pid, { action: 'stop', ticket }))
  } catch {
    stopping.value = false
    if (present()) {
      problem.value = true
      await read()
      if (present() && row.value?.ticket === ticket && row.value.phase !== 'closing')
        notify('Closed unconfirmed. Check session before retrying.', true)
    }
  } finally {
    stopping.value = false
  }
}
onMounted(() => {
  clock = window.setInterval(() => {
    now.value = Date.now() + delta
  }, 1000)
  document.addEventListener('visibilitychange', read)
  window.addEventListener('online', read)
  void read()
})
onBeforeUnmount(() => {
  live = false
  ++rev
  clearInterval(clock)
  clearTimeout(poll)
  document.removeEventListener('visibilitychange', read)
  window.removeEventListener('online', read)
})
</script>
<template>
  <aside class="resume" aria-label="Minimized Studio session">
    <div class="wrap row">
      <template v-if="asking">
        <span class="grow">Close Studio and erase remote session?</span>
        <button class="plain" @click="asking = ''">Back</button>
        <button class="end" @click="finish"><Power />End session</button>
      </template>
      <template v-else-if="closing"><LoaderCircle class="spin" />Closing Studio…</template>
      <template v-else>
        <button class="go grow" @click="resume">
          <Monitor />
          <span>
            <b>Resume Studio</b>
            <small v-if="problem">Connection interrupted</small>
            <small v-else-if="row?.phase === 'open'">Stopping after 3 min without connection</small>
            <small v-else>{{ row ? 'Start…' : 'Check…' }}</small>
          </span>
        </button>
        <button v-if="problem" class="icon" title="Refresh session" @click="read"><RefreshCw /></button>
        <span v-else-if="row?.phase === 'open'" class="time" title="Maximum remaining duration"
          >{{ left }} max.</span
        >
        <button v-if="row?.ticket" class="icon" title="Close Remote Studio" @click="asking = row.ticket">
          <Power />
        </button>
      </template>
    </div>
  </aside>
</template>
<style scoped>
.resume {
  position: sticky;
  top: 0;
  background: #292448;
  color: #ffffff;
  z-index: 18;
  box-shadow: 0 2px 6px #00000033;
  font-size: 13px;
}
.resume .wrap {
  min-height: 54px;
  padding-block: 4px;
  gap: 12px;
}
.resume .grow {
  min-width: 0;
}
.resume button {
  border: 0;
  box-shadow: none;
  background: none;
  color: #ffffff;
  padding: 6px;
  min-height: 40px;
}
.resume button:hover {
  background: #ffffff14;
}
.resume .go {
  gap: 10px;
  justify-content: flex-start;
  padding: 3px 4px;
  line-height: 1.28;
  text-align: left;
}
.resume .go b,
.resume .go small {
  display: block;
}
.resume small {
  color: var(--purple);
  font-size: 12px;
  font-weight: 450;
}
.resume .end,
.resume .icon {
  background: #ffffff18;
}
.time {
  font-size: 12px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 440px) {
  .resume .wrap {
    gap: 6px;
    font-size: 12px;
  }
  .resume .go {
    font-size: 13px;
    padding: 3px 0;
  }
  .resume small {
    font-size: 11px;
  }
  .resume .go svg {
    display: none;
  }
  .time {
    font-size: 11px;
  }
}
</style>
