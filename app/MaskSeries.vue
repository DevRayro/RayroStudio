<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Clapperboard, Search, X } from '@lucide/vue'
import Modal from './Modal.vue'
import { seconds, type Clip, type Film } from './film'
import { blankOutfit, makeSequence, remainingShots, type MaskShot, type SequenceOptions } from './sequence'
import { profile } from './state'

const props = defineProps<{
  film: Film
  at: number
  choices: MaskShot[]
  loading: boolean
  initial?: string[]
}>()
const emit = defineEmits<{ close: []; insert: [clips: Clip[], start: number] }>()
const base = computed(() => props.film.clips[props.at])
const options = ref<SequenceOptions>({
  duration: 2,
  transition: 'cut',
  focus: 'bust',
  names: true,
  prices: false,
  intro: false,
  outro: false,
  replace: blankOutfit(base.value),
})
const max = computed(() => remainingShots(props.film, options.value))
const setup = ref(!!props.initial?.length)
const source = ref<'collection' | 'workshop'>(props.initial?.length ? 'workshop' : 'collection')
const query = ref('')
const error = ref('')
const chosen = ref<string[]>((props.initial || []).map((id) => 'workshop-' + id))
const list = ref<HTMLElement>()
const stepTitle = ref<HTMLHeadingElement>()
const pattern = (value: string) =>
  value
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
const key = (x: MaskShot) => x.source + '-' + (x.jobId || x.item.id)
const catalog = computed(() => new Map(props.choices.map((x) => [key(x), x])))
const countLocal = computed(() => props.choices.filter((x) => x.source === 'collection').length)
const filtered = computed(() => {
  const match = pattern(query.value.trim())
  return props.choices.filter(
    (x) => x.source === source.value && pattern(x.item.name + ' ' + x.item.id).includes(match),
  )
})
const sequence = computed(() => chosen.value.flatMap((id) => catalog.value.get(id) || []))
const known = computed(() => sequence.value.filter((x) => x.item.price != null).length)
const duration = computed(
  () =>
    options.value.duration * sequence.value.length +
    (options.value.intro ? 2.4 : 0) +
    (options.value.outro ? 3 : 0),
)
const overflow = computed(() => sequence.value.length > max.value)
const quick = computed(() =>
  filtered.value
    .filter((x) => !chosen.value.includes(key(x)))
    .slice(0, Math.min(5, Math.max(0, max.value - chosen.value.length))),
)
const active = computed(() => {
  if (base.value.card === 'outro') return 'Avant l’écran de fin'
  if (base.value.card === 'intro') return 'Après l’introduction'
  return options.value.replace ? 'À la place de la tenue actuelle' : 'Après la tenue actuelle'
})
function updateSource(s: 'collection' | 'workshop') {
  source.value = s
  query.value = ''
  if (list.value) list.value.scrollTop = 0
}
function toggle(k: string) {
  error.value = ''
  const i = chosen.value.indexOf(k)
  if (i !== -1) chosen.value.splice(i, 1)
  else if (chosen.value.length < max.value) chosen.value.push(k)
}
function move(i: number, dir: number) {
  const j = i + dir
  if (j < 0 || j >= chosen.value.length) return
  chosen.value.splice(j, 0, ...chosen.value.splice(i, 1))
  nextTick(() => list.value?.children[j]?.scrollIntoView({ block: 'nearest' }))
}
async function configure(on: boolean) {
  setup.value = on
  error.value = ''
  await nextTick()
  stepTitle.value?.focus({ preventScroll: true })
  const dlg = stepTitle.value?.closest('dialog')
  if (dlg) dlg.scrollTop = 0
}
function insert() {
  error.value = ''
  try {
    const { clips, start } = makeSequence(props.film, props.at, sequence.value, options.value, profile.value)
    emit('insert', clips, start)
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <Modal title="Série de masques" wide @close="emit('close')">
    <div class="builder">
      <div class="row between summary">
        <h3 ref="stepTitle" tabindex="-1">
          {{ setup ? '2 · Régler les plans' : '1 · Choisir les masques' }}
        </h3>
        <span class="tag" aria-live="polite">{{ sequence.length }} / {{ Math.max(0, max) }}</span>
      </div>
      <template v-if="!setup">
        <small>Un plan par masque sur le même R6. Sélectionne-les dans l’ordre de passage.</small>
        <div class="row filters">
          <div class="tabs">
            <button
              type="button"
              :class="{ active: source === 'collection' }"
              @click="updateSource('collection')"
            >
              Collection · {{ countLocal }}
            </button>
            <button
              type="button"
              :class="{ active: source === 'workshop' }"
              @click="updateSource('workshop')"
            >
              Atelier · {{ choices.length - countLocal }}
            </button>
          </div>
          <label class="pickerSearch grow">
            <Search />
            <input
              v-model="query"
              type="search"
              aria-label="Rechercher un masque"
              placeholder="Nom ou ID"
              @input="list && (list.scrollTop = 0)"
            />
          </label>
        </div>
        <div class="row between quickpick">
          <button class="plain" :disabled="!quick.length" @click="chosen.push(...quick.map(key))">
            {{
              quick.length === 1 ? 'Ajouter le premier' : 'Ajouter les ' + (quick.length || 5) + ' premiers'
            }}
          </button>
          <button class="plain" :disabled="!chosen.length" @click="chosen = []">Tout retirer</button>
        </div>
        <div v-if="filtered.length" ref="list" class="pickers" aria-label="Masques disponibles">
          <button
            v-for="shot in filtered"
            :key="key(shot)"
            type="button"
            :disabled="!chosen.includes(key(shot)) && chosen.length >= max"
            :aria-pressed="chosen.includes(key(shot))"
            :title="shot.item.name"
            :aria-label="shot.item.name"
            @click="toggle(key(shot))"
          >
            <img loading="lazy" decoding="async" :src="shot.item.image" alt="" />
            <strong v-if="chosen.includes(key(shot))">{{ chosen.indexOf(key(shot)) + 1 }}</strong>
            <span class="truncate">{{ shot.item.name }}</span>
          </button>
        </div>
        <p v-else class="empty">
          {{
            loading
              ? 'Chargement des masques…'
              : query
                ? 'Aucun masque trouvé.'
                : source === 'workshop'
                  ? 'Les créations avec une texture disponible apparaissent ici.'
                  : 'La collection est vide.'
          }}
        </p>
        <small v-if="max <= 0" class="warn"
          >Le montage contient déjà 60 plans. Retire une tenue pour commencer.</small
        >
      </template>
      <div v-else class="controls">
        <div class="stack tight">
          <div class="row between">
            <b>Ordre de passage</b
            ><button class="plain" @click="configure(false)">Modifier la sélection</button>
          </div>
          <div class="chosenList" ref="list">
            <div class="row" v-for="(shot, i) in sequence" :key="key(shot)">
              <small>{{ i + 1 }}</small><img class="thumb" :src="shot.item.image" alt="" />
              <b class="truncate grow"
                >{{ shot.item.name
                }}<small v-if="options.prices">{{
                  shot.item.price == null ? 'Prix masqué' : shot.item.price + ' R$'
                }}</small></b
              >
              <button
                type="button"
                class="icon"
                :disabled="!i"
                @click="move(i, -1)"
                :aria-label="'Avancer ' + shot.item.name"
              >
                <ArrowUp />
              </button>
              <button
                type="button"
                class="icon"
                :disabled="i === sequence.length - 1"
                @click="move(i, 1)"
                :aria-label="'Reculer ' + shot.item.name"
              >
                <ArrowDown />
              </button>
              <button
                type="button"
                class="icon danger"
                @click="toggle(key(shot))"
                :aria-label="'Retirer ' + shot.item.name"
              >
                <X />
              </button>
            </div>
            <small v-if="!sequence.length">Sélectionne au moins un masque.</small>
          </div>
        </div>
        <div class="stack">
          <label class="length"
            >Durée par masque
            <strong>{{ options.duration.toLocaleString('fr-FR') }} s</strong>
            <input
              type="range"
              min="0.5"
              max="12"
              step=".1"
              aria-label="Durée par masque"
              v-model.number="options.duration"
            />
          </label>
          <div class="fields">
            <label
              >Cadrage<select v-model="options.focus">
                <option value="face">Visage</option>
                <option value="bust">Buste</option>
                <option value="body">Entier</option>
              </select></label
            >
            <label
              >Transition<select v-model="options.transition">
                <option value="cut">Coupe</option>
                <option value="fade">Fondu noir</option>
                <option value="flash">Flash</option>
                <option value="push">Balayage</option>
              </select></label
            >
          </div>
          <div class="switches">
            <label class="row"><input type="checkbox" v-model="options.names" />Nom du masque</label>
            <label class="row"
              ><input type="checkbox" v-model="options.prices" :disabled="!known" />Prix ({{ known }}/{{
                sequence.length
              }})</label
            >
            <label class="row"><input type="checkbox" v-model="options.intro" />Introduction</label>
            <label class="row"><input type="checkbox" v-model="options.outro" />Écran de fin</label>
          </div>
          <label class="row" v-if="!base.card"
            ><input v-model="options.replace" type="checkbox" />Remplacer la tenue actuelle</label
          >
          <small>{{ active }} · Tu pourras modifier chaque plan ou annuler toute la série.</small>
        </div>
      </div>
      <p class="warn" role="alert" v-if="error || overflow">
        {{ error || 'Le montage dépasserait 60 plans. Retire un masque ou un écran de titre.' }}
      </p>
      <footer class="row between">
        <template v-if="!setup">
          <small v-if="!sequence.length">Aucun masque choisi</small>
          <div v-else class="row tray">
            <img v-for="s in sequence.slice(-4)" :key="key(s)" class="thumb" :src="s.item.image" alt="" />
            <b v-if="sequence.length > 4">+{{ sequence.length - 4 }}</b>
          </div>
          <button class="primary" :disabled="!sequence.length" @click="configure(true)">
            Suivant <ArrowRight />
          </button>
        </template>
        <template v-else>
          <button class="ghost" @click="configure(false)"><ArrowLeft />Retour</button>
          <button class="primary" :disabled="overflow || !sequence.length" @click="insert">
            <Clapperboard />Créer · {{ seconds(duration) }}
          </button>
        </template>
      </footer>
    </div>
  </Modal>
</template>

<style scoped>
.builder {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.summary h3 {
  font-size: 15px;
  outline: none;
}
.summary + .small,
.summary + small {
  margin-top: -7px;
}
.pickerSearch {
  position: relative;
}
.pickerSearch svg {
  position: absolute;
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  color: var(--muted);
}
.pickerSearch input {
  padding: 9px 10px 9px 36px;
}
.filters {
  gap: 16px;
}
.filters button {
  min-height: 34px;
}
.plain {
  font-size: 13px;
  font-weight: 650;
  color: var(--purple);
  min-height: 26px;
}
.quickpick .plain:last-child {
  color: var(--muted);
}
.pickers {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  overflow-y: auto;
  max-height: clamp(170px, 46dvh, 460px);
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 4px;
}
.pickers button {
  background: var(--bg);
  border: 1px solid transparent;
  position: relative;
  display: grid;
  grid-template-columns: 100%;
  padding: 5px 5px 9px;
  min-width: 0;
  gap: 3px;
  box-shadow: none;
}
.pickers button:hover,
.pickers [aria-pressed='true'] {
  border-color: #b1a3ff;
  background: #f1eeff;
}
.pickers [aria-pressed='true'] {
  box-shadow: 0 0 0 1px var(--purple);
  border-color: var(--purple);
}
.pickers img {
  width: 100%;
  aspect-ratio: 1/1;
  object-fit: contain;
  min-width: 0;
  border-radius: 8px;
}
.pickers span {
  font-size: 12px;
}
.pickers strong {
  position: absolute;
  top: 5px;
  right: 5px;
  background: var(--purple);
  color: white;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  box-shadow: 0 0 0 2px white;
}
.controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 24px;
}
.controls .stack {
  min-width: 0;
}
.controls .fields,
.switches {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.controls .row {
  gap: 5px;
}
.controls label {
  font-size: 13px;
}
.length {
  display: grid;
  grid-template-columns: 1fr auto;
}
.length strong {
  color: var(--purple);
}
.length input {
  grid-column: span 2;
}
.chosenList {
  overflow-y: auto;
  overscroll-behavior: contain;
  max-height: clamp(145px, 36dvh, 320px);
  scrollbar-width: thin;
}
.chosenList .row {
  font-size: 13px;
  padding-block: 6px;
  border-bottom: 1px solid var(--border);
}
.chosenList .row:first-child {
  padding-top: 0;
}
.chosenList .row > small {
  width: 17px;
}
.chosenList .thumb,
.tray .thumb {
  object-fit: contain;
}
.tray {
  gap: 0;
  overflow: hidden;
}
.tray .thumb {
  border-radius: 100%;
  border: 2px solid #fff;
  width: 40px;
  height: 40px;
}
.tray img + img {
  margin-left: -9px;
}
.tray b {
  font-size: 12px;
  padding-left: 4px;
}
footer {
  padding: 12px 0 14px;
  position: sticky;
  bottom: 0;
  background: #fff;
  margin-bottom: -14px;
  border-top: 1px solid var(--border);
}
footer button {
  min-height: 43px;
}
@media (max-width: 740px) {
  .filters {
    display: grid;
    gap: 9px;
  }
  .tabs {
    max-width: 100%;
    width: 100%;
  }
  .tabs button {
    flex: 1;
  }
  .builder {
    gap: 9px;
  }
  .pickers {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    max-height: clamp(156px, calc(90dvh - 360px), 480px);
  }
  .controls {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .chosenList {
    max-height: clamp(108px, 23dvh, 220px);
  }
  .controls label {
    font-size: 12px;
  }
  .controls select {
    font-size: 14px;
  }
  .chosenList .row {
    gap: 3px;
  }
  footer button {
    padding-inline: 11px;
  }
}
@media (max-width: 500px) {
  .pickers {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .pickers span {
    font-size: 11px;
  }
  .controls .row b {
    font-size: 12px;
  }
}
@media (max-width: 365px) {
  .tabs button,
  .plain {
    font-size: 12px;
  }
  .tray .thumb {
    width: 31px;
    height: 31px;
  }
  .tray img + img {
    margin-left: -12px;
  }
  .controls .switches {
    gap: 6px;
  }
  .controls label {
    gap: 3px;
  }
  .controls select {
    font-size: 13px;
  }
  .controls .icon {
    width: 29px;
  }
  .chosenList .thumb {
    width: 30px;
    height: 30px;
  }
}
</style>
