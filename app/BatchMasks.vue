<script setup lang="ts">
import ScheduleField from './ScheduleField.vue'
import { deviceZone, localInput, zoneStamp } from '../shared/time'

import { computed, ref, watch, onMounted, onBeforeUnmount, shallowRef, nextTick } from 'vue'
import {
  ArrowRight,
  ArrowLeft,
  CalendarClock,
  CloudUpload,
  Copy,
  ImagePlus,
  LoaderCircle,
  Plus,
  Trash2,
} from '@lucide/vue'
import {
  batchLimit,
  batchTime,
  missingTime,
  repeatedTime,
  nameFromTexture,
  paceOptions,
  type MaskBatch,
  type StepTime,
} from '../shared/batches'
import type { AutoSale } from '../shared/release'
import { MAX_STUDIO_MASKS, type Job, type Profile } from '../shared/model'
import { api, file } from './state'
import { png } from './mesh'
import Viewer from './Viewer.vue'
import ReuseTexture from './ReuseTexture.vue'
import { knownImages, identity as visibleIdentity, equivalents } from './textureMatch'
import type { KnownImage } from '../shared/textureKey'
import Modal from './Modal.vue'
import { seriesNote, batchReceipt, type SavedSeries, type SeriesDraft } from './seriesDraft'
import type { useLocalCopies } from './localCopies'

type Row = {
  id: string
  name: string
  description: string
  blob: Blob
  url: string
  identity: string
  texture?: string
  matches: KnownImage[]
  reuse: string
}
const props = defineProps<{
  profile: Profile
  rule?: AutoSale | null
  studio?: boolean
  initial: File[]
  description: string
  autoArchive: boolean
  resume?: SavedSeries
  cache: ReturnType<typeof useLocalCopies<SeriesDraft>>
}>()
const emit = defineEmits<{ close: []; done: [jobs: Job[], received?: boolean, openStudio?: boolean] }>()
const id = props.resume?.doc.id || crypto.randomUUID()
const rows = ref<Row[]>([])
const current = ref(0)
const row = computed(() => rows.value[current.value])
const picker = ref<HTMLInputElement>()
const listing = ref<HTMLElement>()
const review = ref(false)
const stored = shallowRef<MaskBatch>()
const progress = ref('')
const busy = computed(() => !!progress.value)
const error = ref('')
const issues = ref<string[]>([])
const step = ref<StepTime>('day')
const mode = ref<'draft' | 'now' | 'later'>('now')
const autoArchive = ref(props.autoArchive)
const useRule = ref(!props.resume)
const launch = ref(!props.resume)
const scheduleSales = ref(false)
const allowLate = ref(false)
watch(mode, () => {
  allowLate.value = false
})
const eligible = computed(
  () =>
    !!props.rule && props.rule.remaining >= rows.value.length && autoArchive.value && mode.value !== 'draft',
)
const canOpen = computed(
  () =>
    props.studio &&
    (mode.value === 'now' ||
      (mode.value === 'later' && (step.value === 'together' || rows.value.length === 1))) &&
    rows.value.length <= MAX_STUDIO_MASKS,
)
const zone = ref(props.profile.timeZone || deviceZone())
const initialDate = ref(localInput(Date.now() + 3600000, zone.value))
const second = ref(false)
const fold = computed(() => repeatedTime(initialDate.value, step.value, rows.value.length, zone.value))
const gap = computed(() => missingTime(initialDate.value, step.value, rows.value.length, zone.value))
const reused = computed(() => rows.value.filter((r) => r.reuse).length)
const proposals = computed(() => rows.value.filter((r) => !r.reuse && r.matches.length === 1))
const automatic = ref<string[]>([])
function switchReuse() {
  if (blocked.value) return
  if (automatic.value.length) {
    for (const r of rows.value) if (automatic.value.includes(r.id)) r.reuse = ''
    automatic.value = []
    if (!connected.value) mode.value = 'draft'
    return
  }
  automatic.value = proposals.value.map((r) => r.id)
  for (const r of proposals.value) r.reuse = r.matches[0].image
}
const connected = computed(
  () => props.profile.keys.place && (props.profile.keys.assets || rows.value.every((r) => !!r.reuse)),
)
const due = computed(() =>
  rows.value.map((_, i) =>
    mode.value === 'later'
      ? batchTime(initialDate.value, step.value, i, zone.value, second.value)
      : undefined,
  ),
)
const salesLater = computed(
  () => mode.value === 'now' && eligible.value && useRule.value && scheduleSales.value,
)
const saleTimes = computed(() =>
  rows.value.map((_, i) => batchTime(initialDate.value, step.value, i, zone.value, second.value)),
)
function plannedSale(i: number) {
  const request = stored.value?.autoSale
  if (stored.value) return request?.starts?.[i] ?? request?.start
  return salesLater.value ? saleTimes.value[i] : undefined
}
const blocked = computed(() => busy.value || !!stored.value)
const problem = computed(() => {
  if (!rows.value.length) return 'Choose at least one texture.'
  if (rows.value.some((x) => !x.name.trim())) return 'Every mask must have a name.'
  if (new Set(rows.value.map((x) => x.name.trim().normalize('NFC').toLowerCase())).size !== rows.value.length)
    return 'Give each mask a different name.'
  return ''
})
const title = computed(() => (review.value ? 'Check the series' : 'Multiple masks'))
const submitText = computed(() =>
  mode.value === 'draft'
    ? 'Save drafts'
    : (mode.value === 'now' ? 'Prepare' : 'Schedule') +
      ' ' +
      rows.value.length +
      ' mask' +
      (rows.value.length > 1 ? 's' : ''),
)
let alive = true
let recording = !props.resume
const canLeave = ref(false)
const snapshot = computed(() =>
  seriesNote(
    {
      id,
      current: current.value,
      review: review.value,
      step: step.value,
      mode: mode.value,
      scheduleSales: scheduleSales.value,
      autoArchive: autoArchive.value,
      date: initialDate.value,
      zone: zone.value,
      second: second.value,
      automatic: automatic.value,
      pending: stored.value,
    },
    rows.value,
  ),
)
function checkpoint() {
  if (!recording) return
  const note = snapshot.value
  props.cache.update(() => note, !!note?.doc.pending)
}
watch(snapshot, checkpoint)

async function leave() {
  if (busy.value) return
  if (!recording || !rows.value.length) {
    if (recording) props.cache.clear()
    emit('close')
    return
  }
  progress.value = 'Copy to this device…'
  try {
    await nextTick()
    if (await props.cache.park()) {
      recording = false
      emit('close')
      return
    }
    error.value = 'Browser storage unavailable. Keep this page open or save the series in drafts.'
    canLeave.value = true
  } finally {
    progress.value = ''
  }
}
function abandon() {
  if (busy.value || !canLeave.value) return
  recording = false
  props.cache.clear()
  emit('close')
}
function match(blob: Blob, identity: string, rowId: string, saved: ReturnType<typeof knownImages>) {
  void saved
    .then((images) => equivalents(blob, identity, images))
    .then((matches) => {
      if (!alive || stored.value) return
      const current = rows.value.find((r) => r.id === rowId)
      if (current) current.matches = matches
    })
    .catch(() => {})
}
async function recover(s: SavedSeries) {
  const d = s.doc
  try {
    progress.value = 'Checking the file…'
    if (d.pending) {
      const result = batchReceipt(d.pending, await api<Job[]>('jobs', undefined, props.profile.id))
      if (result && alive) {
        await props.cache.forget(s)
        if (alive) emit('done', result, true)
        return
      }
    }
    if (!d.rows?.length || d.rows.length !== s.photos?.length || d.rows.length > batchLimit)
      throw Error('Incomplete series on this device.')
    const list: Row[] = []
    for (const [i, r] of d.rows.entries()) {
      if (!alive) return
      progress.value = 'Ouverture · ' + (i + 1) + ' / ' + d.rows.length
      const blob = await s.photos[i]()
      list.push({ ...r, url: '', matches: [], blob })
    }
    if (!alive) return
    for (const r of list) r.url = URL.createObjectURL(r.blob)
    rows.value = list
    mode.value = d.mode
    autoArchive.value = d.autoArchive
    scheduleSales.value = !!d.scheduleSales
    step.value = d.step
    zone.value = d.zone
    second.value = d.second
    initialDate.value = d.date
    automatic.value = d.automatic
    current.value = Math.max(0, Math.min(d.current, list.length - 1))
    stored.value = d.pending
    review.value = d.review || !!d.pending
    if (d.pending) error.value = 'Batch upload unconfirmed. Resume to check the same items.'
    await nextTick()
    recording = true
    checkpoint()
    await props.cache.flush()
    if (props.cache.stored.value) await props.cache.forget(s)
    if (!d.pending) {
      const images = knownImages(props.profile.id)
      for (const r of list) match(r.blob, r.identity, r.id, images)
    }
  } catch (e) {
    error.value = (e as Error).message || 'Unreadable series on this device.'
  } finally {
    progress.value = ''
  }
}
async function add(files: File[]) {
  if (blocked.value || !files.length) return
  applied.value = false
  error.value = ''
  issues.value = []
  if (files.length + rows.value.length > batchLimit) {
    error.value = 'Select up to ' + batchLimit + ' images per batch.'
    return
  }
  const saved = knownImages(props.profile.id)
  for (const [index, f] of files.entries()) {
    if (!alive) return
    progress.value = 'Reading images · ' + (index + 1) + ' / ' + files.length
    try {
      const data = await png(f)
      const identity = await visibleIdentity(data)
      if (rows.value.some((r) => r.identity === identity)) throw Error('Texture already selected.')
      if (!alive) return
      const rowId = crypto.randomUUID()
      rows.value.push({
        id: rowId,
        matches: [],
        reuse: '',
        name: nameFromTexture(f.name),
        description: props.description,
        blob: data,
        url: URL.createObjectURL(data),
        identity,
      })
      match(data, identity, rowId, saved)
    } catch (e) {
      issues.value.push(f.name + ' · ' + (e as Error).message)
    }
  }
  progress.value = ''
}
function read(input: HTMLInputElement) {
  const files = Array.from(input.files || [])
  input.value = ''
  void add(files)
}
function select(index: number) {
  current.value = index
  nextTick(() => listing.value?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function remove() {
  if (!row.value || blocked.value) return
  URL.revokeObjectURL(row.value.url)
  rows.value.splice(current.value, 1)
  select(Math.max(0, Math.min(current.value, rows.value.length - 1)))
}
function move(dir: number) {
  if (blocked.value) return
  const i = current.value,
    to = i + dir
  if (to < 0 || to >= rows.value.length) return
  rows.value.splice(to, 0, ...rows.value.splice(i, 1))
  select(to)
}
const applied = ref(false)
function applyDescription() {
  if (!row.value || blocked.value) return
  const str = row.value.description
  for (const entry of rows.value) entry.description = str
  applied.value = true
}
function page(next: boolean) {
  if (blocked.value) return
  if (next && problem.value) {
    error.value = problem.value
    return
  }
  if (next && !connected.value) mode.value = 'draft'
  automatic.value = []
  review.value = next
  error.value = ''
  nextTick(() => {
    const dialog = picker.value?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  })
}
function validDates() {
  const now = Date.now()
  if (
    salesLater.value &&
    saleTimes.value.some((v) => !Number.isSafeInteger(v) || v <= now + 60000 || v >= props.rule!.until)
  )
    throw Error(
      'Each sale must be at least one minute away and before auto-sale expires. Check the last date in the list.',
    )
  if (
    due.value.some((v) => v !== undefined && (!Number.isFinite(v) || v <= now || v > now + 366 * 86400_000))
  )
    throw Error('Check the dates of the series. Each must be valid and forthcoming within the next 366 days.')
}
async function submit() {
  if (busy.value || !review.value || problem.value) return
  error.value = ''
  const before = interruptions
  const direct = !stored.value && canOpen.value && launch.value
  try {
    if (!stored.value) {
      validDates()
      for (const [index, entry] of rows.value.entries()) {
        if (!alive) return
        progress.value = 'Copy to Rayro · ' + (index + 1) + ' / ' + rows.value.length
        if (!entry.reuse && !entry.texture) entry.texture = await file(entry.blob, 'image', props.profile.id)
      }
      if (!alive) return
      validDates()
      stored.value = {
        id,
        profile: props.profile.id,
        place: props.profile.place,
        universe: props.profile.universe,
        draft: mode.value === 'draft',
        autoArchive: autoArchive.value,
        openStudio: direct ? true : undefined,
        autoSale:
          eligible.value && useRule.value && props.rule
            ? {
                id: props.rule.id,
                start: salesLater.value ? saleTimes.value[0] : null,
                starts: salesLater.value && rows.value.length > 1 ? saleTimes.value : undefined,
                allowLate: salesLater.value && allowLate.value ? true : undefined,
              }
            : undefined,
        items: rows.value.map((r, i) => ({
          id: r.id,
          name: r.name.trim(),
          description: r.description.trim(),
          texture: r.reuse ? undefined : r.texture,
          image: r.reuse || undefined,
          due: due.value[i],
        })),
      }
    }
    progress.value = 'Checking the file…'
    await nextTick()
    await Promise.race([props.cache.flush(), new Promise((resolve) => window.setTimeout(resolve, 3000))])
    if (!alive) return
    const result = await api<Job[]>('jobs/batch', stored.value, props.profile.id)
    if (
      !Array.isArray(result) ||
      result.length !== rows.value.length ||
      result.some((job, i) => job.id !== rows.value[i].id)
    )
      throw Error('Verification of incomplete series.')
    recording = false
    props.cache.clear()
    if (alive) emit('done', result, false, direct && before === interruptions && !document.hidden)
  } catch (e) {
    const status = (e as Error & { status?: number }).status
    // A media id can outlive a file if an unlinked, old upload was cleaned up.
    // Allow a fresh match/upload only after a definitive rejection.
    if (status && status >= 400 && status < 500 && ![401, 408, 429].includes(status)) {
      if (stored.value && (status === 400 || status === 404))
        for (const entry of rows.value) entry.texture = undefined
      stored.value = undefined
    }
    error.value = stored.value
      ? 'Missing server response. Try again with the same series to avoid duplicates.'
      : (e as Error).message
  } finally {
    progress.value = ''
  }
}
let interruptions = 0
function interrupted() {
  if (document.hidden) interruptions++
}
onMounted(() => {
  document.addEventListener('visibilitychange', interrupted)
  if (props.resume) void recover(props.resume)
  else void add(props.initial)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', interrupted)
  alive = false
  rows.value.forEach((r) => URL.revokeObjectURL(r.url))
})
</script>
<template>
  <Modal :title="title" :wide="!!rows.length" @close="leave">
    <div class="lot">
      <input
        type="file"
        ref="picker"
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp"
        aria-label="Textures of the series"
        @change="read($event.target as HTMLInputElement)"
      />
      <div class="row lead">
        <img v-if="profile.icon" class="thumb" :src="profile.icon" alt="" />
        <div class="grow truncate">
          <b>{{ profile.groupName }}</b><small>Face Accessory · UGC template</small>
        </div>
        <span class="tag" v-if="rows.length">{{ rows.length }} / {{ batchLimit }}</span>
      </div>
      <p v-if="!recording && !rows.length" class="muted">
        {{ busy ? 'Reading the private copy…' : 'The copy remains available on this device.' }}
      </p>
      <template v-else-if="!rows.length">
        <button
          type="button"
          class="bulkInput"
          @click="picker?.click()"
          :disabled="busy"
          @dragover.prevent
          @drop.prevent="add(Array.from($event.dataTransfer?.files || []))"
        >
          <ImagePlus /> Choose textures
          <small>Until {{ batchLimit }} PNG, JPG or WebP files</small>
        </button>
        <small
          >The name of each file serves as the starting point. Check the 3D preview, then prepares masks
          together or at different dates.</small
        >
      </template>
      <div class="lotGrid" v-else-if="!review && row">
        <div class="example">
          <Viewer :src="row.url" :title="row.name" :profile="profile" />
          <div class="row between">
            <button
              type="button"
              @click="select(current - 1)"
              class="icon"
              title="Previous mask"
              :disabled="!current"
            >
              <ArrowLeft />
            </button>
            <strong>{{ current + 1 }} / {{ rows.length }} · {{ row.name || 'Unnamed' }}</strong>
            <button
              type="button"
              @click="select(current + 1)"
              class="icon"
              title="Next mask"
              :disabled="current === rows.length - 1"
            >
              <ArrowRight />
            </button>
          </div>
        </div>
        <div class="stack tight">
          <div class="row between">
            <b>Textures</b>
            <button
              type="button"
              class="plain"
              :disabled="blocked || rows.length === batchLimit"
              @click="picker?.click()"
            >
              <Plus /> Add
            </button>
          </div>
          <div ref="listing" class="files">
            <button
              type="button"
              v-for="(r, i) in rows"
              :key="r.id"
              :aria-pressed="current === i"
              :aria-label="'Show ' + r.name"
              @click="select(i)"
            >
              <img class="thumb" :src="r.url" alt="" />
              <span>{{ i + 1 }}</span>
            </button>
          </div>
          <div class="row between">
            <div class="row">
              <button
                type="button"
                class="icon"
                title="Forward the mask"
                @click="move(-1)"
                :disabled="blocked || current === 0"
              >
                <ArrowLeft />
              </button>
              <button
                type="button"
                class="icon"
                title="Repeat Mask"
                @click="move(1)"
                :disabled="blocked || current === rows.length - 1"
              >
                <ArrowRight />
              </button>
            </div>
            <button type="button" class="ghost danger" :disabled="blocked" @click="remove">
              <Trash2 />Remove
            </button>
          </div>
          <div class="note" v-if="row.reuse && !row.matches.some((x) => x.image === row.reuse)">
            Selected Roblox image · {{ row.reuse }}
            <button type="button" class="plain" :disabled="blocked" @click="row.reuse = ''">Use PNG</button>
          </div>
          <ReuseTexture
            v-if="row.matches.length"
            :key="row.id"
            :matches="row.matches"
            v-model="row.reuse"
            :disabled="blocked"
          />
          <label
            ><span class="row between"
              >Mask name <small>{{ row.name.length }}/50</small></span
            ><input maxlength="50" v-model="row.name" :disabled="blocked" @input="error = ''"
          /></label>
          <label
            >Description<textarea
              maxlength="1000"
              v-model="row.description"
              rows="3"
              :disabled="blocked"
              @input="applied = false"
            />
          </label>
          <button
            class="plain copy"
            type="button"
            :disabled="blocked || rows.length < 2 || !row.description.trim()"
            @click="applyDescription"
          >
            <Copy />{{ applied ? 'Applied description' : 'Use this description for all' }}
          </button>
        </div>
      </div>
      <div class="lotGrid" v-else-if="review">
        <div class="stack settings">
          <div class="tabs">
            <button
              type="button"
              :disabled="blocked"
              :class="{ active: mode === 'draft' }"
              @click="mode = 'draft'"
            >
              Drafts
            </button>
            <button
              type="button"
              :disabled="blocked || !connected"
              :class="{ active: mode === 'now' }"
              @click="mode = 'now'"
            >
              Now
            </button>
            <button
              type="button"
              :disabled="blocked || !connected"
              :class="{ active: mode === 'later' }"
              @click="mode = 'later'"
            >
              Schedule
            </button>
          </div>
          <small v-if="mode === 'later'"
            >This schedules preparation. To release on different days, choose Now and schedule sales
            below.</small
          >
          <template v-if="mode === 'later'">
            <ScheduleField
              label="First preparation"
              v-model="initialDate"
              v-model:zone="zone"
              v-model:second="second"
              :series-fold="fold"
              :series-gap="gap"
              :disabled="blocked"
              :preferred="profile.timeZone"
            />
            <label
              >Timing
              <select v-model="step" :disabled="blocked">
                <option v-for="pace in paceOptions" :key="pace.value" :value="pace.value">
                  {{ pace.label }}
                </option>
              </select>
            </label>
          </template>
          <label class="row"
            ><input type="checkbox" v-model="autoArchive" :disabled="blocked" />Archive in old after checking
            the listing</label
          >
          <label v-if="canOpen" class="row">
            <input type="checkbox" v-model="launch" :disabled="blocked" />Open all in one Studio session when
            ready (up to 24 min)
          </label>
          <label v-if="eligible && rule && !stored" class="row">
            <input type="checkbox" v-model="useRule" :disabled="blocked" />Auto-sale after approval ·
            {{ rule.price }} R$ each · fees up to {{ rows.length * rule.maxFee }} R$ total
          </label>
          <small v-else-if="stored?.autoSale">The saved request includes auto-sale.</small>
          <small v-if="stored?.openStudio">This request includes a private Studio launch.</small>
          <small v-else-if="rule && mode !== 'draft' && !eligible"
            >Auto-sale unavailable. Check your remaining slots and automatic archiving.</small
          >
          <template v-if="mode === 'now' && eligible && useRule && !stored && rule">
            <label class="row"
              ><input type="checkbox" v-model="scheduleSales" :disabled="blocked" />Schedule sales for
              later</label
            >
            <template v-if="salesLater">
              <small
                >Prepare together now. Confirm each upload in Studio before you leave. Rayro schedules the
                approved masks in the order shown.</small
              >
              <ScheduleField
                label="First sale"
                v-model="initialDate"
                v-model:zone="zone"
                v-model:second="second"
                :series-fold="fold"
                :series-gap="gap"
                :disabled="blocked"
                :preferred="profile.timeZone"
                :max-days="30"
              />
              <label
                >Release schedule
                <select v-model="step" :disabled="blocked">
                  <option v-for="pace in paceOptions" :key="pace.value" :value="pace.value">
                    {{ pace.label }}
                  </option>
                </select>
              </label>
              <label class="row"
                ><input type="checkbox" :disabled="blocked" v-model="allowLate" />If approval is late, publish
                once approved</label
              >
              <small>{{
                allowLate
                  ? 'Late publication allowed until ' + zoneStamp(rule.until, zone, true) + '.'
                  : 'A missed sale will stop one minute before its scheduled time.'
              }}</small>
            </template>
          </template>
          <div v-if="stored?.autoSale?.allowLate" class="note">
            Late publication is included in this request.
          </div>
          <div class="note" v-if="mode === 'draft'">
            Textures stay in Rayro. Schedule the whole batch or individual drafts later.
          </div>
          <div class="note" v-else>
            <b
              >{{ rows.length - reused }} new PNG{{ rows.length - reused === 1 ? '' : 's' }} ·
              {{ reused }} existing image{{ reused === 1 ? '' : 's' }}</b
            >
            <p>
              Rayro prepares the masks in the cloud. Confirm each upload and its separate fee in Studio.
              {{
                canOpen && launch
                  ? 'Studio starts in the cloud even with this tab closed. Join from this device within 3 minutes.'
                  : ''
              }}
            </p>
          </div>
        </div>
        <div class="stack tight">
          <b>{{ mode === 'draft' ? 'Drafts' : 'Order of preparation' }}</b>
          <button
            type="button"
            v-if="proposals.length || automatic.length"
            @click="switchReuse"
            :disabled="blocked"
          >
            <template v-if="automatic.length">Upload all as new PNGs</template>
            <template v-else
              >Reuse {{ proposals.length }} matching image{{ proposals.length === 1 ? '' : 's' }}</template
            >
          </button>
          <div class="review">
            <div class="row" v-for="(r, i) in rows" :key="r.id">
              <small>{{ i + 1 }}</small><img class="thumb" :src="r.url" alt="" />
              <div class="grow truncate">
                <b>{{ r.name }}</b><small>{{
                  mode === 'draft'
                    ? 'Saved in Rayro only'
                    : mode === 'now'
                      ? 'As soon as possible'
                      : Number.isFinite(due[i])
                        ? zoneStamp(due[i]!, zone, true)
                        : 'Check the date'
                }}</small>
                <small v-if="plannedSale(i) != null"
                  >Sale ·
                  {{
                    Number.isFinite(plannedSale(i))
                      ? zoneStamp(plannedSale(i)!, zone, true)
                      : 'Check the sale time'
                  }}</small
                >
                <small v-if="r.reuse">Existing image · {{ r.reuse }}</small>
                <small v-else-if="r.matches.length">Match found · uploading a new PNG</small>
              </div>
            </div>
          </div>
        </div>
      </div>
      <button type="button" v-if="canLeave" class="danger" @click="abandon">Quit without local copy</button>
      <div class="warn" role="alert" v-if="error || (!review && issues.length)">
        <b v-if="error">{{ error }}</b><template v-if="!review"
          ><div v-for="(text, i) in issues" :key="i">{{ text }}</div></template
        >
      </div>
      <footer v-if="rows.length || busy" class="row between">
        <span v-if="busy" class="row" role="status"><LoaderCircle class="spin" />{{ progress }}</span>
        <template v-else-if="review">
          <button type="button" class="ghost" :disabled="blocked" @click="page(false)">
            <ArrowLeft />Back
          </button>
          <button type="button" class="primary" @click="submit">
            <CalendarClock v-if="mode === 'later'" /><CloudUpload v-else />{{
              stored ? 'Check and try again' : submitText
            }}
          </button>
        </template>
        <template v-else
          ><small
            >{{ rows.length }} texture{{ rows.length > 1 ? 's' : ''
            }}<template v-if="cache.stored.value"> · On this device</template></small
          ><button type="button" class="primary" @click="page(true)">Continue <ArrowRight /></button
        ></template>
      </footer>
    </div>
  </Modal>
</template>
<style scoped>
.lot {
  display: flex;
  flex-direction: column;
  gap: 15px;
  min-width: 0;
}
.lead {
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}
.lead .thumb {
  width: 37px;
  height: 37px;
}
.lotGrid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 22px;
}
.lotGrid > * {
  min-width: 0;
}
.example strong {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.example .between {
  margin-top: 7px;
}
.example :deep(.view:not(.expanded)) {
  min-height: 255px;
  height: clamp(290px, 44dvh, 444px);
}
.lot .plain {
  color: var(--purple);
  min-height: 28px;
  font-size: 13px;
}
.lot .copy {
  align-self: flex-start;
  text-align: left;
}
.files {
  display: flex;
  gap: 9px;
  overflow-x: auto;
  min-width: 0;
  padding: 4px;
  scrollbar-width: thin;
}
.files button {
  padding: 0;
  position: relative;
}
.files button[aria-pressed='true'] {
  border-color: var(--purple);
  box-shadow: 0 0 0 2px var(--purple);
}
.files button img {
  width: 59px;
  height: 59px;
  object-fit: contain;
}
.files button span {
  position: absolute;
  bottom: 2px;
  right: 2px;
  display: grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  border-radius: 20px;
  background: #14142dbf;
  color: #ffffff;
  font-size: 11px;
}
.files button[aria-pressed='true'] span {
  background: var(--accent);
}
.bulkInput {
  border: 1.5px dashed #54487c;
  background: var(--raised);
  min-height: 152px;
  flex-direction: column;
  color: var(--purple);
}
.bulkInput svg {
  width: 26px;
  height: 26px;
}
.settings .tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: 100%;
}
.settings .tabs button {
  padding-inline: 6px;
  min-height: 36px;
  font-size: 13px;
}
.settings input[type='datetime-local'] {
  min-width: 0;
  display: block;
  max-width: 100%;
  height: 43px;
}
.settings .note p {
  margin: 5px 0 0;
}
.review {
  max-height: min(380px, 45dvh);
  overflow-y: auto;
  scrollbar-width: thin;
}
.review .row {
  padding-block: 7px;
  border-bottom: 1px solid var(--border);
}
.review .thumb {
  object-fit: contain;
}
.warn {
  overflow-wrap: anywhere;
}
footer {
  position: sticky;
  bottom: 0;
  padding: 13px 0;
  z-index: 2;
  background: var(--surface);
  border-top: 1px solid var(--border);
  margin-bottom: -13px;
}
footer .primary {
  min-height: 43px;
}
@media (max-width: 740px) {
  .lot {
    gap: 12px;
  }
  .lotGrid {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .example :deep(.view:not(.expanded)) {
    min-height: 240px;
    height: clamp(240px, 34dvh, 310px);
  }
  .example .between {
    margin-top: 3px;
  }
  .settings .tabs button {
    font-size: 12px;
  }
  .files img {
    width: 48px;
    height: 48px;
  }
  .review {
    max-height: 208px;
  }
  footer button {
    font-size: 12px;
    padding-inline: 12px;
  }
  .lead b {
    font-size: 13px;
  }
  .lead small {
    font-size: 11px;
  }
  .copy {
    font-size: 12px;
  }
}
@media (max-width: 370px) {
  .settings .tabs button {
    font-size: 11px;
  }
  .lead .thumb {
    width: 28px;
    height: 28px;
  }
  .lead small {
    white-space: normal;
  }
  footer button {
    font-size: 11px;
    padding-inline: 7px;
    gap: 4px;
  }
}
</style>
