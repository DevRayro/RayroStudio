<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  HardDrive,
  RefreshCw,
  LoaderCircle,
  ChevronRight,
  Trash2,
  Box,
  Music2,
  Download,
  Check,
} from '@lucide/vue'
import { mediaLabels, mediaTypes, releaseLimit, type SpaceInfo } from '../shared/space'
import { api, fileUrl, fmt, stamp } from './state'
import Modal from './Modal.vue'
const props = defineProps<{ group: string; label: string }>()
const opened = ref(false),
  loading = ref(false),
  info = ref<SpaceInfo>(),
  error = ref(''),
  message = ref('')
const selected = ref<string[]>([]),
  review = ref(false),
  take = ref(25)
const bytes = (value: number) =>
  value >= 1e9
    ? fmt(value / 1e9, 2) + ' GB'
    : value >= 1e6
      ? fmt(value / 1e6, 2) + ' MB'
      : value >= 1000
        ? fmt(value / 1000, 1) + ' ko'
        : fmt(value) + ' o'
const totals = computed(() => mediaTypes.reduce((n, k) => n + (info.value?.group.types[k].bytes ?? 0), 0))
const candidates = computed(() => info.value?.group.unlinked ?? [])
const toRelease = computed(() => candidates.value.filter((f) => selected.value.includes(f.id)))
const size = computed(() => toRelease.value.reduce((sum, f) => sum + f.bytes, 0))
const eligible = computed(() => candidates.value.reduce((sum, f) => sum + f.bytes, 0))
async function refresh(removing = false) {
  if (loading.value) return
  if (removing && (!review.value || !selected.value.length)) return
  loading.value = true
  error.value = message.value = ''
  const amount = bytes(size.value)
  try {
    const reply = await api<SpaceInfo>(
      'storage',
      removing ? { confirm: props.group, remove: selected.value } : undefined,
      props.group,
    )
    info.value = reply
    if (removing) message.value = amount + ' of the media withdrawn.'
    selected.value = []
    review.value = false
    take.value = 25
  } catch (e) {
    error.value = (e as Error).message
    if (removing) {
      review.value = false
      selected.value = []
    }
  } finally {
    loading.value = false
  }
}
function launch() {
  opened.value = true
  info.value = undefined
  selected.value = []
  review.value = false
  void refresh()
}
function cancel() {
  if (loading.value) return
  if (review.value) {
    review.value = false
    return
  }
  opened.value = false
}
function toggle(id: string) {
  if (loading.value) return
  if (selected.value.includes(id)) selected.value = selected.value.filter((x) => x !== id)
  else if (selected.value.length < releaseLimit) selected.value.push(id)
  if (!selected.value.length) review.value = false
}
</script>
<template>
  <button class="storage-link row" @click="launch">
    <HardDrive /><b class="grow">Private storage</b><ChevronRight />
  </button>
  <Modal v-if="opened" :title="review ? 'Check selection' : 'Private storage'" @close="cancel">
    <div class="stack space">
      <div class="row between">
        <b>{{ label }}</b><button class="plain" v-if="!review" @click="refresh()" :disabled="loading">
          <RefreshCw :class="{ spin: loading }" />Refresh
        </button>
      </div>
      <div v-if="error" role="alert" class="warn">{{ error }}</div>
      <div v-if="message" role="status" class="row good"><Check />{{ message }}</div>
      <small v-if="!info && loading" class="row"><LoaderCircle class="spin" />Checking files…</small>
      <template v-if="info">
        <template v-if="!review">
          <div class="capacity stack">
            <div class="row between">
              <b>Rayro Space</b><strong>{{ bytes(info.database) }} <small>/ 1 Go</small></strong>
            </div>
            <progress max="1000000000" :value="info.database" aria-label="Estimated base volume"></progress>
            <div class="row between">
              <span>Media · all groups</span><b>{{ bytes(info.media) }}</b>
            </div>
            <div class="row between">
              <span>of which models and library</span><b>{{ bytes(info.library) }}</b>
            </div>
            <div class="row between">
              <span>Temporary exports</span><b>{{ bytes(info.renders) }}</b>
            </div>
            <small
              >Estimated full base, including sales and historical, with supply ceiling
              <a
                href="https://developers.cloudflare.com/durable-objects/platform/limits/"
                target="_blank"
                rel="noopener noreferrer"
                >Cloudflare Free</a
              >. This number includes freed pages until they are reused.</small
            >
          </div>
          <div class="row between">
            <h3>Additions followed by the group</h3>
            <b>{{ bytes(totals) }}</b>
          </div>
          <div class="breakdown">
            <div v-for="k of mediaTypes" :key="k">
              <small>{{ mediaLabels[k] }} · {{ fmt(info.group.types[k].count) }}</small>
              <strong>{{ bytes(info.group.types[k].bytes) }}</strong>
            </div>
          </div>
          <p class="savings" v-if="info.group.reuses">
            {{ fmt(info.group.reuses) }} file reuses · {{ bytes(info.group.saved) }} copies avoided.
          </p>
          <small
            >Tracking of files added since activation of group storage. The library and old files without
            group remain protected.</small
          >
          <div class="row between">
            <h3>Unused media</h3>
            <b>{{ bytes(eligible) }}</b>
          </div>
          <small
            >Only files unrelated to preparation, editing, history or export can be removed. A seven-day
            protection applies after each addition or reuse.</small
          >
          <small v-if="info.group.pending"
            >Still protected · {{ bytes(info.group.pending) }}. Next check on
            {{ stamp(info.group.waitingUntil) }}.</small
          >
          <p class="note" v-if="!candidates.length">No media to remove.</p>
        </template>
        <template v-else>
          <p class="warn">
            These files will be removed from Rayro storage. Check that you no longer need them in an
            unrecorded entry on another device. This action is final.
          </p>
          <small>No effect on objects published or on Roblox Square.</small>
        </template>
        <div v-if="candidates.length" class="pickers">
          <div v-for="f of review ? toRelease : candidates.slice(0, take)" :key="f.id" class="line">
            <button
              :disabled="loading || (!selected.includes(f.id) && selected.length >= releaseLimit)"
              class="file"
              :class="{ marked: selected.includes(f.id) }"
              :aria-pressed="selected.includes(f.id)"
              @click="toggle(f.id)"
            >
              <img
                v-if="f.kind === 'backdrop' || f.kind === 'image' || f.kind === 'surface'"
                class="thumb"
                :src="fileUrl(f.id)"
                alt=""
                loading="lazy"
              />
              <span v-else class="thumb"><Music2 v-if="f.kind === 'audio'" /><Box v-else /></span>
              <span class="grow">
                <b>{{ mediaLabels[f.kind] }} · {{ bytes(f.bytes) }}</b>
                <small>{{ stamp(f.added) }} · {{ f.id.slice(0, 6) }}</small>
              </span>
              <span class="tick"><Check v-if="selected.includes(f.id)" /></span>
            </button>
            <a
              :href="fileUrl(f.id)"
              :download="
                'Rayro-' +
                f.id.slice(0, 6) +
                (f.kind === 'audio' ? '' : f.kind === 'mesh' || f.kind === 'rigid' ? '.bin' : '.png')
              "
              :aria-label="'Download ' + f.id.slice(0, 6)"
              ><Download
            /></a>
          </div>
          <button v-if="!review && candidates.length > take" @click="take += 25">Show Next</button>
        </div>
        <div v-if="toRelease.length" class="stack summary">
          <div class="row between">
            <b>{{ selected.length }} / {{ releaseLimit }} selected</b><strong>{{ bytes(size) }}</strong>
          </div>
          <div class="row wraprow">
            <button
              class="grow"
              :disabled="loading"
              @click="
                () => {
                  if (review) review = false
                  else selected = []
                }
              "
            >
              {{ review ? 'Back' : 'Deselect' }}
            </button>
            <button v-if="review" :disabled="loading" class="danger grow" @click="refresh(true)">
              <Trash2 />Confirm withdrawal
            </button>
            <button v-else :disabled="loading" class="primary grow" @click="review = true">
              Check selection
            </button>
          </div>
        </div>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.storage-link {
  display: flex;
  width: 100%;
  margin: 12px 0 18px;
  padding: 12px;
  text-align: left;
  background: var(--surface);
  color: var(--purple);
  border-color: #54487c;
}
.space {
  min-width: 0;
  font-size: 14px;
  gap: 14px;
  font-variant-numeric: tabular-nums;
}
.space small {
  line-height: 1.55;
  white-space: normal;
}
.space .row {
  overflow-wrap: anywhere;
  min-width: 0;
}
.space .row b {
  min-width: 0;
}
.capacity,
.summary,
.savings,
.good {
  padding: 14px;
  border-radius: 14px;
  background: var(--raised);
  gap: 10px;
}
.capacity strong {
  font: 800 19px Manrope;
}
.capacity strong small {
  display: inline;
}
.capacity .row {
  font-size: 13px;
}
.capacity b {
  flex-shrink: 0;
}
.capacity progress {
  width: 100%;
  height: 10px;
  display: block;
  accent-color: var(--purple);
}
.breakdown {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.breakdown > div {
  display: grid;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
}
.breakdown strong {
  font-size: 16px;
}
.good,
.savings {
  color: var(--green);
  background: var(--raised);
}
.pickers {
  display: grid;
  gap: 6px;
  max-height: 46dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.line,
.file {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  text-align: left;
}
.file {
  flex: 1;
  padding: 8px;
}
.file b,
.file small {
  display: block;
  font-size: 12px;
  line-height: 1.4;
}
.thumb,
.tick {
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.tick {
  width: 20px;
  height: 20px;
  border: 1px solid var(--border);
  border-radius: 6px;
}
.tick svg {
  width: 14px;
}
.marked {
  border-color: var(--purple);
  background: var(--raised);
}
.marked .tick {
  background: var(--accent);
  color: #ffffff;
}
.line a {
  padding: 6px;
}
.summary {
  position: sticky;
  bottom: 0;
  background: var(--raised);
}
.summary button {
  font-size: 12px;
  white-space: normal;
  overflow-wrap: normal;
  flex-basis: 125px;
}
@media (max-width: 390px) {
  .summary .row:last-child {
    display: grid;
    grid-template-columns: 1fr;
  }
}
@media (max-width: 390px) {
  .file {
    gap: 5px;
  }
  .file .thumb {
    width: 28px;
    height: 28px;
  }
  .file small {
    font-size: 10px;
  }
  .file b {
    font-size: 11px;
  }
  .line a {
    padding: 4px;
  }
  .space {
    font-size: 13px;
  }
  .capacity strong {
    font-size: 16px;
  }
}
</style>
