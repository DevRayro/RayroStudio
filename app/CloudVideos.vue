<script setup lang="ts">
import { ref, shallowRef, computed, watch, onBeforeUnmount, onDeactivated } from 'vue'
import {
  CloudCheck,
  CloudUpload,
  RefreshCw,
  Play,
  Trash2,
  Download,
  Share2,
  X,
  LoaderCircle,
  AlertCircle,
} from '@lucide/vue'
import { activeExport, exportLimit, type VideoJob } from '../shared/renders'
import type { CloudVideo } from './cloudVideo'
import { seconds, size } from './film'
import { fmt, stamp } from './state'
import Modal from './Modal.vue'

const props = defineProps<{ group: string; cloud: CloudVideo }>()
const emit = defineEmits<{ close: []; create: [] }>()
const { list, entries, loading, changing, error, pending, refresh, retry, change } = props.cloud
const remove = ref(''),
  preview = ref(''),
  previewError = ref(''),
  src = ref('')
const file = shallowRef<File>()
const canShare = computed(() => !!file.value && !!navigator.canShare?.({ files: [file.value] }))
let download: AbortController | undefined
function reset() {
  download?.abort()
  download = undefined
  if (src.value) URL.revokeObjectURL(src.value)
  src.value = ''
  file.value = undefined
  preview.value = ''
  previewError.value = ''
}
function filename(row: VideoJob) {
  return (row.name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Rayro') + '.mp4'
}
function url(row: VideoJob) {
  return '/api/renders?p=' + encodeURIComponent(props.group) + '&id=' + row.id
}
function step(row: VideoJob) {
  if (row.phase === 'cancelling') return 'In progress'
  if (row.phase === 'queued') return 'In the queue'
  if (row.percent < 8) return 'Loading media'
  if (row.percent < 10) return 'Engine start'
  if (row.percent < 93) return 'Calculation of images'
  return 'Verification of MP4'
}
async function inspect(row: VideoJob) {
  const wasOpen = preview.value === row.id
  reset()
  remove.value = ''
  if (wasOpen) return
  preview.value = row.id
  const stop = (download = new AbortController())
  try {
    const response = await fetch(url(row), {
      credentials: 'same-origin',
      redirect: 'error',
      signal: stop.signal,
    })
    if (!response.ok || response.headers.get('Content-Type') !== 'video/mp4') throw Error()
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== row.size || bytes.byteLength > 32_000_000) throw Error()
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== row.sha)
      throw Error()
    if (stop.signal.aborted) return
    file.value = new File([bytes], filename(row), { type: 'video/mp4' })
    src.value = URL.createObjectURL(file.value)
  } catch {
    if (!stop.signal.aborted) previewError.value = 'Playback failed. Refresh the list and try again.'
  }
}
async function share() {
  if (!file.value) return
  try {
    await navigator.share({ files: [file.value] })
  } catch (e) {
    if ((e as Error).name !== 'AbortError') previewError.value = 'Sharing failed. You can download the MP4.'
  }
}
async function confirm(row: VideoJob) {
  const action = activeExport(row) ? 'cancel' : 'remove'
  if (await change({ action, id: row.id })) {
    if (preview.value === row.id) reset()
    remove.value = ''
  }
}
watch(entries, (rows) => {
  if (preview.value && !rows.some((r) => r.id === preview.value)) reset()
  if (remove.value && !rows.some((r) => r.id === remove.value && r.phase === removalPhase.value))
    remove.value = ''
})
const removalPhase = ref<VideoJob['phase']>()
function ask(row: VideoJob) {
  remove.value = row.id
  removalPhase.value = row.phase
}
onDeactivated(reset)
onBeforeUnmount(reset)
</script>
<template>
  <Modal title="My MP4 exports" @close="emit('close')">
    <div class="stack cloud-list">
      <div class="row between">
        <small>Private videos · {{ entries.length }} / {{ exportLimit }} · 24 hours</small>
        <button
          class="icon"
          title="Updating exports"
          aria-label="Updating exports"
          :disabled="loading || changing"
          @click="refresh"
        >
          <RefreshCw :class="{ spin: loading }" />
        </button>
      </div>
      <p v-if="error" class="warn" role="alert">{{ error }}</p>
      <div v-if="pending" class="note stack tight">
        <span
          >{{ pending.action === 'start' ? 'Launch to be checked.' : 'Amendment to be checked.' }} The list
          updates automatically.</span
        >
        <button :disabled="changing" @click="retry">Try again without duplicates</button>
      </div>
      <div v-for="row in entries" :key="row.id" class="video-entry stack tight" :data-phase="row.phase">
        <div class="row">
          <div class="symbol" :class="row.phase">
            <CloudCheck v-if="row.phase === 'ready'" />
            <AlertCircle v-else-if="row.phase === 'error'" />
            <LoaderCircle v-else class="spin" />
          </div>
          <div class="grow truncate">
            <b class="truncate" :title="row.name">{{ row.name }}</b>
            <small
              >{{ size(row.format, row.quality).join(' × ') }} · {{ row.fps }} fps ·
              {{ seconds(row.duration) }} s</small
            >
          </div>
          <button
            v-if="row.phase !== 'cancelling'"
            class="icon danger"
            :aria-label="activeExport(row) ? 'Stop the calculation' : 'Remove export'"
            :title="activeExport(row) ? 'Stop the calculation' : 'Remove export'"
            :disabled="changing || !!pending"
            @click="ask(row)"
          >
            <X v-if="activeExport(row)" /><Trash2 v-else />
          </button>
        </div>
        <div v-if="remove === row.id" class="warn stack tight">
          <span>{{
            activeExport(row)
              ? 'Stop the calculation and withdraw this export?'
              : 'Delete this export? The project will remain intact.'
          }}</span>
          <div class="row">
            <button :disabled="changing" @click="remove = ''">Keep</button>
            <button class="danger grow" :disabled="changing || !!pending" @click="confirm(row)">
              {{ activeExport(row) ? 'Stop' : 'Delete' }}
            </button>
          </div>
        </div>
        <template v-if="activeExport(row)">
          <div role="status" class="row between">
            <b>{{ step(row) }}</b>
            <strong>{{ row.percent }} %</strong>
          </div>
          <progress :value="row.percent" max="100" aria-label="Export MP4" />
          <p v-if="row.phase !== 'cancelling'" class="muted">
            You can close the tab. Find the video here in <b>Video editor → My exports</b>.
          </p>
          <p v-else class="muted">Waiting for the server to confirm cancellation.</p>
        </template>
        <p v-else-if="row.phase === 'error'" class="warn">{{ row.error }}</p>
        <template v-else>
          <small
            >{{ fmt((row.size || 0) / 1e6, 2) }} MB · {{ row.audio ? 'With audio' : 'No audio' }} · Available
            until {{ stamp(row.until) }}</small
          >
          <div v-if="preview === row.id" class="stack tight">
            <video v-if="src" controls playsinline :src="src" preload="auto" aria-label="Video exported" />
            <p v-if="previewError" class="warn">{{ previewError }}</p>
            <span v-else-if="!src" class="row"><LoaderCircle class="spin" />Checking video…</span>
            <button v-if="canShare" @click="share"><Share2 />Share video</button>
          </div>
          <div class="row actions">
            <button @click="inspect(row)">
              <X v-if="preview === row.id" /><Play v-else />{{ preview === row.id ? 'Close' : 'Play' }}
            </button>
            <a
              class="btn primary grow"
              :href="(preview === row.id && src) || url(row) + '&download=1'"
              :download="filename(row)"
              ><Download />Download</a
            >
          </div>
        </template>
      </div>
      <p v-if="!entries.length && !loading && !error && !pending" class="note">
        Your next MP4 will appear here for 24 hours.
      </p>
      <button v-if="list && !list.busy && !pending && entries.length < exportLimit" @click="emit('create')">
        <CloudUpload />New export
      </button>
      <small v-if="list"
        >{{ list.remaining }} of {{ list.limit }} min left in the rolling 30-day period</small
      >
    </div>
  </Modal>
</template>
<style scoped>
.cloud-list {
  gap: 14px;
}
.video-entry {
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--surface);
  gap: 12px;
}
.video-entry b.truncate,
.video-entry small {
  display: block;
}
.video-entry small {
  font-size: 12px;
  line-height: 1.55;
}
.video-entry strong {
  color: var(--purple);
}
.video-entry .symbol {
  display: grid;
  place-items: center;
  width: 39px;
  height: 39px;
  border-radius: 12px;
  background: var(--light);
  color: var(--purple);
  flex-shrink: 0;
}
.symbol.ready {
  background: var(--raised);
  color: var(--green);
}
.symbol.error {
  background: var(--raised);
  color: var(--danger);
}
.symbol svg {
  width: 21px;
  height: 21px;
}
progress {
  width: 100%;
  height: 9px;
  accent-color: var(--purple);
}
video {
  width: 100%;
  max-height: min(39dvh, 400px);
  display: block;
  border-radius: 10px;
  background: #171726;
}
@media (max-width: 480px) {
  .video-entry {
    padding: 12px;
  }
  .video-entry .symbol {
    width: 31px;
    height: 31px;
    border-radius: 9px;
  }
  .actions > * {
    padding-inline: 10px;
    min-height: 42px;
  }
}
</style>
