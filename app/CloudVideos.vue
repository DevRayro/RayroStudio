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
  if (row.phase === 'cancelling') return 'Arrêt en cours'
  if (row.phase === 'queued') return 'Dans la file'
  if (row.percent < 8) return 'Chargement des médias'
  if (row.percent < 10) return 'Démarrage du moteur'
  if (row.percent < 93) return 'Calcul des images'
  return 'Vérification du MP4'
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
    if (!stop.signal.aborted) previewError.value = 'La lecture a échoué. Actualise la liste et réessaie.'
  }
}
async function share() {
  if (!file.value) return
  try {
    await navigator.share({ files: [file.value] })
  } catch (e) {
    if ((e as Error).name !== 'AbortError')
      previewError.value = 'Le partage a échoué. Tu peux télécharger le MP4.'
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
  <Modal title="Mes exports MP4" @close="emit('close')">
    <div class="stack cloud-list">
      <div class="row between">
        <small>Vidéos privées · {{ entries.length }} / {{ exportLimit }} · 24 h</small>
        <button
          class="icon"
          title="Actualiser les exports"
          aria-label="Actualiser les exports"
          :disabled="loading || changing"
          @click="refresh"
        >
          <RefreshCw :class="{ spin: loading }" />
        </button>
      </div>
      <p v-if="error" class="warn" role="alert">{{ error }}</p>
      <div v-if="pending" class="note stack tight">
        <span
          >{{ pending.action === 'start' ? 'Lancement à vérifier.' : 'Modification à vérifier.' }} La liste
          s’actualise automatiquement.</span
        >
        <button :disabled="changing" @click="retry">Réessayer sans doublon</button>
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
              >{{ size(row.format, row.quality).join(' × ') }} · {{ row.fps }} i/s ·
              {{ seconds(row.duration) }} s</small
            >
          </div>
          <button
            v-if="row.phase !== 'cancelling'"
            class="icon danger"
            :aria-label="activeExport(row) ? 'Arrêter le calcul' : 'Supprimer l’export'"
            :title="activeExport(row) ? 'Arrêter le calcul' : 'Supprimer l’export'"
            :disabled="changing || !!pending"
            @click="ask(row)"
          >
            <X v-if="activeExport(row)" /><Trash2 v-else />
          </button>
        </div>
        <div v-if="remove === row.id" class="warn stack tight">
          <span>{{
            activeExport(row)
              ? 'Arrêter le calcul et retirer cet export ?'
              : 'Supprimer cet export ? Le montage restera intact.'
          }}</span>
          <div class="row">
            <button :disabled="changing" @click="remove = ''">Garder</button>
            <button class="danger grow" :disabled="changing || !!pending" @click="confirm(row)">
              {{ activeExport(row) ? 'Arrêter' : 'Supprimer' }}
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
            Tu peux fermer l’onglet. Retrouve la vidéo ici dans <b>Montage → Mes exports</b>.
          </p>
          <p v-else class="muted">Le serveur attend la confirmation de l’arrêt.</p>
        </template>
        <p v-else-if="row.phase === 'error'" class="warn">{{ row.error }}</p>
        <template v-else>
          <small
            >{{ fmt((row.size || 0) / 1e6, 2) }} Mo · {{ row.audio ? 'Avec son' : 'Sans son' }} · Disponible
            jusqu’au {{ stamp(row.until) }}</small
          >
          <div v-if="preview === row.id" class="stack tight">
            <video v-if="src" controls playsinline :src="src" preload="auto" aria-label="Vidéo exportée" />
            <p v-if="previewError" class="warn">{{ previewError }}</p>
            <span v-else-if="!src" class="row"><LoaderCircle class="spin" />Vérification du fichier…</span>
            <button v-if="canShare" @click="share"><Share2 />Partager la vidéo</button>
          </div>
          <div class="row actions">
            <button @click="inspect(row)">
              <X v-if="preview === row.id" /><Play v-else />{{ preview === row.id ? 'Fermer' : 'Lire' }}
            </button>
            <a
              class="btn primary grow"
              :href="(preview === row.id && src) || url(row) + '&download=1'"
              :download="filename(row)"
              ><Download />Télécharger</a
            >
          </div>
        </template>
      </div>
      <p v-if="!entries.length && !loading && !error && !pending" class="note">
        Tes prochains MP4 apparaîtront ici pendant 24 heures.
      </p>
      <button v-if="list && !list.busy && !pending && entries.length < exportLimit" @click="emit('create')">
        <CloudUpload />Nouvel export
      </button>
      <small v-if="list"
        >{{ list.remaining }} min disponibles sur {{ list.limit }} · 30 jours glissants</small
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
  background: #fcfcfe;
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
  background: #e5f7f0;
  color: var(--green);
}
.symbol.error {
  background: #fff0eb;
  color: #ab4329;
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
