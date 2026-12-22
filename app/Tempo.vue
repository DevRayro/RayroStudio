<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, shallowRef, watch } from 'vue'
import { AudioLines, Check, LoaderCircle, Play, Pause, Hand } from '@lucide/vue'
import Modal from './Modal.vue'
import { fileUrl, fmt } from './state'
import { rhythmPlan, inspectSound, tapped, type Rhythm } from './rhythm'
import type { Film } from './film'
const props = defineProps<{ film: Film }>()
const emit = defineEmits<{ close: []; apply: [durations: number[]] }>()
const audio = props.film.audio!
const refAudio = ref<HTMLAudioElement>()
const note = ref('')
const loading = ref(true)
const tempo = ref<number | ''>('')
const phase = ref(0)
const interval = ref(2)
const preserve = ref(true)
const wave = shallowRef<number[]>([])
const estimate = ref<Rhythm>()
const taps = ref<number[]>([])
const playing = ref(false)
const t = ref(0)
let last = 0,
  frame = 0,
  open = true
const titles = computed(() => props.film.clips.some((c) => c.card))
const plan = computed(() =>
  rhythmPlan(props.film.clips, Number(tempo.value), interval.value, phase.value / 1000, preserve.value),
)
const enabled = (n: number) => !!rhythmPlan([], Number(tempo.value), n, 0, false)
const length = computed(() => Math.min(16, plan.value?.total || 10))
const audioSeconds = ref(0)
const bars = computed(() => {
  const peaks = wave.value
  const size = 144
  const width = (length.value * 100) / size
  return Array.from({ length: size }, (_, i) => {
    let top = 0
    for (let n = Math.floor(i * width); n < Math.ceil((i + 1) * width); n++)
      top = Math.max(top, peaks[n % peaks.length] || 0)
    return Math.round(3 + top * 65)
  })
})
const active = computed(() => plan.value?.cuts.findIndex((c) => t.value < c.end) ?? 0)
const beats = [1, 2, 4, 8]
const beatMs = computed(() =>
  Number(tempo.value) >= 40 && Number(tempo.value) <= 240 ? Math.ceil(60000 / Number(tempo.value)) : 1000,
)
const cuts = computed(() => plan.value?.cuts.filter((c) => c.end < length.value) || [])
function stop() {
  cancelAnimationFrame(frame)
  refAudio.value?.pause()
  playing.value = false
  t.value = 0
}
function animate() {
  const player = refAudio.value
  if (!playing.value || !player) return
  const now = player.currentTime
  t.value += now >= last ? now - last : Math.max(0, player.duration - last + now)
  last = now
  if (t.value >= length.value || player.paused) {
    stop()
    return
  }
  frame = requestAnimationFrame(animate)
}
async function preview() {
  if (playing.value) return stop()
  const player = refAudio.value
  if (!player || !Number.isFinite(player.duration) || !player.duration) return
  try {
    last = audio.offset % player.duration
    player.currentTime = last
    player.volume = audio.volume
    player.loop = true
    await player.play()
    if (!open) return stop()
    playing.value = true
    animate()
  } catch {
    note.value = 'Lecture indisponible sur cet appareil.'
  }
}
function setTempo(bpm: number, at = 0) {
  tempo.value = bpm
  phase.value = Math.round(at * 1000)
  if (!enabled(interval.value)) interval.value = 2
}
function restore() {
  if (estimate.value) setTempo(estimate.value.bpm, estimate.value.phase)
  taps.value = []
}
function tap() {
  const now = performance.now()
  if (taps.value.length && now - taps.value.at(-1)! > 2000) taps.value = []
  taps.value = [...taps.value.slice(-7), now]
  const next = tapped(taps.value)
  if (next) setTempo(next, playing.value ? t.value % (60 / next) : 0)
}
watch([tempo, phase, interval, preserve], () => {
  if (phase.value >= beatMs.value) phase.value = 0
  if (Number(tempo.value) >= 40 && Number(tempo.value) <= 240 && !enabled(interval.value)) interval.value = 2
  if (playing.value && t.value >= length.value) stop()
})
onMounted(async () => {
  try {
    const result = await inspectSound(fileUrl(audio.file), audio.offset)
    if (!open) return
    estimate.value = result.estimate
    wave.value = result.wave
    audioSeconds.value = result.duration
    if (result.estimate) restore()
    else note.value = 'Rythme peu marqué. Indique les BPM ou marque trois temps.'
  } catch {
    note.value = 'Analyse indisponible. Indique les BPM ou marque trois temps.'
  } finally {
    loading.value = false
  }
})
onBeforeUnmount(() => {
  open = false
  stop()
})
function save() {
  if (!plan.value?.count) return
  stop()
  emit(
    'apply',
    plan.value.cuts.map((x) => x.duration),
  )
}
</script>
<template>
  <Modal title="Caler au rythme" @close="emit('close')">
    <div class="stack studioPulse">
      <audio
        ref="refAudio"
        :src="fileUrl(audio.file)"
        preload="auto"
        @loadedmetadata="audioSeconds = refAudio?.duration || 0"
      />
      <div class="row">
        <AudioLines /><b class="truncate grow">{{ audio.name }}</b
        ><small>{{ fmt(audio.offset, 2) }} s</small>
      </div>
      <div v-if="loading" role="status" class="empty"><LoaderCircle class="spin" />Recherche du tempo…</div>
      <template v-else>
        <div class="wave">
          <div class="row between">
            <button class="icon" title="Écouter les coupes" :disabled="!audioSeconds" @click="preview">
              <Pause v-if="playing" /><Play v-else />
            </button>
            <b class="grow truncate">{{
              plan && active >= 0 ? film.clips[active]?.title : 'Écouter le début'
            }}</b>
            <small>{{ fmt(t, 1) }} / {{ fmt(length, 1) }} s</small>
          </div>
          <svg
            viewBox="0 0 576 82"
            width="100%"
            aria-label="Début du son et coupes proposées"
            preserveAspectRatio="none"
          >
            <rect
              v-for="(v, i) in bars"
              :key="i"
              :x="i * 4"
              :y="41 - v / 2"
              :height="v"
              width="2.7"
              rx="1.25"
              fill="#bcb1ff"
            />
            <path
              v-for="(c, i) in cuts"
              :key="i"
              :d="'M' + (576 * c.end) / length + ' 3 V79'"
              stroke="var(--purple)"
              stroke-width="2.3"
            />
            <path v-if="playing" :d="'M' + (576 * t) / length + ' 0 V82'" stroke="#1b1b2c" stroke-width="4" />
          </svg>
          <small v-if="plan">Chaque trait violet indique un changement de plan.</small>
        </div>
        <div class="stack tight">
          <div class="row between">
            <label class="grow"
              >Tempo en BPM<input
                aria-label="Tempo en BPM"
                type="number"
                v-model.number="tempo"
                min="40"
                max="240"
                step="0.05"
                placeholder="40 à 240"
            /></label>
            <button class="mark" @click="tap"><Hand />Marquer le tempo</button>
          </div>
          <small v-if="taps.length && taps.length < 3" role="status"
            >{{ 3 - taps.length }} frappe{{ taps.length === 1 ? 's' : '' }} de plus</small
          >
          <button v-if="estimate" class="plain detected" @click="restore">
            Estimation · {{ fmt(estimate.bpm, 2) }} BPM<small
              v-if="tempo !== estimate.bpm || phase !== Math.round(estimate.phase * 1000)"
              >Rétablir</small
            >
          </button>
          <small v-if="note">{{ note }}</small>
          <small v-if="plan && audioSeconds && plan.total > audioSeconds"
            >Le son boucle. Vérifie le rythme à chaque reprise.</small
          >
        </div>
        <div class="stack tight">
          <b>Changer de tenue tous les…</b>
          <div class="steps" role="group" aria-label="Temps par tenue">
            <button
              v-for="n in beats"
              :key="n"
              :aria-pressed="interval === n"
              :disabled="!enabled(n)"
              @click="interval = n"
            >
              {{ n }} temps
            </button>
          </div>
          <label class="row start"
            >Premier temps · {{ phase }} ms<input
              type="range"
              min="0"
              :max="beatMs - 1"
              step="1"
              class="grow"
              v-model.number="phase"
          /></label>
          <label v-if="titles" class="row keep"
            ><input type="checkbox" v-model="preserve" />Garder la durée des titres</label
          >
        </div>
        <div class="row between summary">
          <div class="grow">
            <b v-if="plan?.count"
              >{{ plan.count }} plan{{ plan.count > 1 ? 's' : '' }} · {{ fmt(plan.total, 2) }} s</b
            >
            <small v-if="plan?.count">≈ {{ fmt(plan.span, 2) }} s par tenue</small>
            <small v-else-if="!plan">Indique un tempo de 40 à 240 BPM.</small>
            <small v-else>Décoche les titres pour les inclure.</small>
          </div>
          <button class="primary" :disabled="!plan?.count" @click="save"><Check />Appliquer</button>
        </div>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.studioPulse {
  gap: 17px;
  font-size: 14px;
}
.studioPulse > div:first-of-type svg {
  color: var(--purple);
}
.studioPulse .wave {
  background: #f4f2ff;
  padding: 12px 14px;
  border-radius: 16px;
}
.wave > svg {
  height: 65px;
  display: block;
  margin: 9px 0;
}
.wave button {
  color: var(--purple);
  background: white;
  box-shadow: var(--shadow);
}
.wave small {
  font-size: 12px;
  line-height: 1.4;
}
.steps {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
}
.steps button {
  padding-inline: 3px;
  min-height: 42px;
}
.steps [aria-pressed='true'] {
  color: var(--purple);
  background: var(--light);
  border-color: #b9abff;
}
label.grow input {
  min-height: 42px;
  width: 100%;
}
.mark {
  min-height: 42px;
  align-self: end;
}
.detected {
  align-self: start;
  color: var(--purple);
  min-height: 25px;
  padding: 0;
}
.start,
.keep {
  font-size: 13px;
  font-weight: 550;
  min-height: 28px;
}
.start input {
  width: 0;
}
.keep input {
  flex-shrink: 0;
}
.summary {
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
.summary small {
  display: block;
  margin-top: 3px;
}
.summary button {
  min-height: 44px;
}
@media (max-width: 480px) {
  .studioPulse {
    gap: 12px;
  }
  .steps {
    gap: 4px;
  }
  .steps button,
  .mark,
  .summary button {
    font-size: 12px;
    padding: 7px 5px;
  }
  .steps button {
    font-size: 11px;
  }
  .start,
  .keep {
    font-size: 12px;
  }
}
</style>
