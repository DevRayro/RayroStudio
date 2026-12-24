<script setup lang="ts">
import { computed, ref, shallowRef, onMounted, nextTick } from 'vue'
import {
  Check,
  Undo2,
  Redo2,
  Copy,
  Trash2,
  ArrowLeftRight,
  Move,
  SlidersHorizontal,
  Shirt,
  LoaderCircle,
  Clock3,
} from '@lucide/vue'
import Modal from './Modal.vue'
import { seconds, type Film, type Clip } from './film'
import { selection, organize, timeline, sameClips, type Board, type Adjustment } from './board'
import { boardThumbs } from './boardThumbs'

const props = defineProps<{
  film: Film
  initial: string
  caption: (c: Clip) => string | undefined
  transitions: string[][]
  poses: string[][]
}>()
const emit = defineEmits<{ close: []; apply: [clips: Clip[], focus: string, changed: boolean] }>()
const original = JSON.stringify(props.film.clips)
const initial = JSON.parse(original) as Clip[]
const board = shallowRef<Board>({ clips: initial, focus: props.initial, selected: [] })
const clips = computed(() => board.value.clips)
const rows = computed(() => timeline(clips.value))
const grid = ref<HTMLElement>()
const pictures = boardThumbs(props.film.format, rows, grid)
const dirty = computed(() => !sameClips(initial, clips.value))
const chosen = computed(() => selection(board.value))
const count = computed(() => chosen.value.length)
const all = computed(() => clips.value.length === count.value)
const targets = computed(() => rows.value.filter((r) => !board.value.selected.includes(r.c.id)))
const outfits = computed(() => clips.value.filter((c) => !c.card))
const selectedOutfits = computed(() => chosen.value.filter((c) => !c.card))
const duration = computed(() => clips.value.reduce((sum, c) => sum + c.duration, 0))
const notice = ref('')
const problem = ref('')
const mode = ref<'move' | 'adjust' | 'leave' | ''>('')
const before = ref('')
const adjust = ref<Adjustment>({})
const undo = shallowRef<Board[]>([])
const redo = shallowRef<Board[]>([])
const single = computed(() => clips.value.findIndex((c) => c.id === chosen.value[0]?.id) + 1)
function reset() {
  mode.value = ''
  problem.value = ''
  notice.value = ''
}
function select(items: Clip[]) {
  reset()
  const selected = items.map((c) => c.id)
  const focus = selected.includes(board.value.focus) ? board.value.focus : selected[0] || board.value.focus
  board.value = { ...board.value, selected, focus }
}
function toggle(id: string) {
  const { selected, focus } = board.value
  const next = selected.includes(id) ? selected.filter((v) => v !== id) : [...selected, id]
  reset()
  board.value = { ...board.value, selected: next, focus: next.includes(id) ? id : (next.at(-1) ?? focus) }
}
function reveal() {
  void nextTick(() => {
    if (!grid.value) return
    const children = grid.value.querySelectorAll<HTMLElement>('[data-plan]')
    const el = Array.from(children).find((node) => node.dataset.plan === board.value.focus)
    if (!el) return
    const bounds = grid.value.getBoundingClientRect()
    const tile = el.getBoundingClientRect()
    if (tile.top < bounds.top) grid.value.scrollTop += tile.top - bounds.top - 3
    else if (tile.bottom > bounds.bottom) grid.value.scrollTop += tile.bottom - bounds.bottom + 3
  })
}
onMounted(reveal)
function change(action: Parameters<typeof organize>[1]) {
  const previous = board.value
  const n = count.value
  const empty = all.value && action.op === 'delete'
  reset()
  try {
    const result = organize(previous, action)
    if (sameClips(previous.clips, result.clips)) {
      notice.value = 'Ces plans sont déjà réglés ainsi.'
      return
    }
    undo.value = [...undo.value.slice(-29), previous]
    redo.value = []
    board.value = result
    const verb = {
      move: 'déplacé',
      adjust: 'modifié',
      delete: 'supprimé',
      duplicate: 'dupliqué',
      reverse: 'inversé',
    }[action.op]
    notice.value = empty
      ? 'Tout a été retiré. Une tenue vierge reste disponible.'
      : n + (n === 1 ? ' plan ' : ' plans ') + verb + (n === 1 ? '' : 's') + '.'
    reveal()
  } catch (err) {
    problem.value = err instanceof Error ? err.message : 'Impossible de modifier la sélection.'
  }
}
function back(reverse = false) {
  const from = reverse ? redo : undo
  const to = reverse ? undo : redo
  const last = from.value.at(-1)
  if (!last) return
  reset()
  to.value = [...to.value, board.value]
  from.value = from.value.slice(0, -1)
  board.value = last
  notice.value = reverse ? 'Modification rétablie.' : 'Modification annulée.'
  reveal()
}
function startMove() {
  reset()
  before.value = targets.value[0]?.c.id ?? ''
  mode.value = 'move'
}
function startAdjust() {
  reset()
  adjust.value = {}
  mode.value = 'adjust'
}
function close() {
  if (mode.value) {
    reset()
    return
  }
  if (dirty.value) mode.value = 'leave'
  else emit('close')
}
function apply() {
  if (original !== JSON.stringify(props.film.clips)) {
    problem.value =
      'Le montage vient de changer. Ferme cette fenêtre et rouvre les plans pour retrouver la version à jour.'
    return
  }
  emit('apply', clips.value, board.value.focus, dirty.value)
}
</script>
<template>
  <Modal title="Organiser les plans" wide @close="close">
    <div class="board">
      <div class="selectors">
        <div class="presets">
          <button type="button" :disabled="!!mode || all" @click="select(clips)">Tous</button>
          <button
            v-if="outfits.length !== clips.length"
            type="button"
            :disabled="!!mode || !outfits.length"
            @click="select(outfits)"
          >
            Tenues
          </button>
          <button type="button" :disabled="!!mode || !count" @click="select([])">Aucun</button>
        </div>
        <div class="history">
          <button
            type="button"
            class="icon"
            title="Annuler dans l’organisateur"
            :disabled="!undo.length || !!mode"
            @click="back()"
          >
            <Undo2 />
          </button>
          <button
            type="button"
            class="icon"
            title="Rétablir dans l’organisateur"
            :disabled="!redo.length || !!mode"
            @click="back(true)"
          >
            <Redo2 />
          </button>
        </div>
      </div>
      <div
        class="plans"
        ref="grid"
        :class="{ landscape: film.format === '16:9' }"
        :style="{ '--ratio': film.format.replace(':', ' / ') }"
        :inert="!!mode"
      >
        <button
          v-for="r in rows"
          type="button"
          :key="r.c.id"
          class="tile"
          :data-plan="r.c.id"
          :aria-label="'Plan ' + (r.index + 1) + ' · ' + r.c.title"
          :aria-pressed="board.selected.includes(r.c.id)"
          @click="toggle(r.c.id)"
        >
          <span class="shot" :style="{ background: r.c.bg }">
            <img v-if="pictures[r.c.id]" :src="pictures[r.c.id]" alt="" />
            <span v-else-if="pictures[r.c.id] === ''" class="missing">
              <img v-if="caption(r.c)" :src="caption(r.c)" alt="" />
              <Shirt v-else :fill="r.c.top" :color="r.c.top" />
              <span>Aperçu indisponible</span>
            </span>
            <LoaderCircle v-else aria-label="Chargement" class="wait" />
            <span class="number">{{ r.index + 1 }}</span>
            <span class="mark"><Check v-if="board.selected.includes(r.c.id)" /></span>
            <span class="length">{{ String(r.c.duration).replace('.', ',') }} s</span>
          </span>
          <span class="caption">{{ r.c.title || 'Sans titre' }}</span>
        </button>
      </div>
      <div class="bottom">
        <div class="summary">
          <strong v-if="count"
            >{{ count }} / {{ clips.length }} {{ count === 1 ? 'sélectionné' : 'sélectionnés' }}</strong
          >
          <span v-else>Sélectionne des plans</span>
          <span class="time"><Clock3 />{{ seconds(duration) }}</span>
        </div>
        <div v-if="mode === 'leave'" class="sub">
          <b>Fermer sans appliquer les modifications&nbsp;?</b>
          <div class="finish">
            <button type="button" @click="reset">Rester</button>
            <button type="button" class="danger" @click="emit('close')">Ignorer les changements</button>
          </div>
        </div>
        <div v-else-if="mode === 'move'" class="sub">
          <label
            >Déplacer la sélection
            <select aria-label="Position des plans" v-model="before">
              <option v-for="row in targets" :value="row.c.id" :key="row.c.id">
                Avant le {{ row.index + 1 }} · {{ row.c.title || 'Sans titre' }}
              </option>
              <option value="">À la fin du montage</option>
            </select>
          </label>
          <div class="finish">
            <button type="button" @click="reset">Annuler</button>
            <button
              type="button"
              class="primary"
              @click="change({ op: 'move', before: before || undefined })"
            >
              Déplacer ici
            </button>
          </div>
        </div>
        <div v-else-if="mode === 'adjust'" class="sub">
          <div class="settings">
            <div class="timing">
              <label class="row"
                ><input
                  type="checkbox"
                  :checked="adjust.duration !== undefined"
                  @change="adjust.duration = adjust.duration === undefined ? chosen[0].duration : undefined"
                />Durée commune</label
              >
              <label v-if="adjust.duration !== undefined" class="row">
                <input
                  type="range"
                  min="0.5"
                  max="12"
                  step=".1"
                  aria-label="Durée commune en secondes"
                  v-model.number="adjust.duration"
                />
                <b>{{ String(adjust.duration).replace('.', ',') }} s</b>
              </label>
            </div>
            <label v-if="selectedOutfits.length"
              >Animation des tenues
              <select v-model="adjust.pose">
                <option :value="undefined">Inchangée</option>
                <option v-for="[value, label] in poses" :key="value" :value="value">{{ label }}</option>
              </select>
            </label>
            <label
              >Transition
              <select v-model="adjust.transition">
                <option :value="undefined">Inchangée</option>
                <option v-for="[value, label] in transitions" :key="value" :value="value">{{ label }}</option>
              </select>
            </label>
          </div>
          <div class="finish">
            <button type="button" @click="reset">Annuler</button>
            <button
              type="button"
              class="primary"
              :disabled="!adjust.duration && !adjust.pose && !adjust.transition"
              @click="change({ op: 'adjust', value: adjust })"
            >
              Valider les réglages
            </button>
          </div>
        </div>
        <div v-else class="sub">
          <div class="commands">
            <button type="button" :disabled="!count || all" @click="startMove"><Move />Déplacer</button>
            <button type="button" :disabled="!count" @click="change({ op: 'duplicate' })">
              <Copy />Dupliquer
            </button>
            <button type="button" :disabled="count < 2" @click="change({ op: 'reverse' })">
              <ArrowLeftRight />Inverser
            </button>
            <button type="button" :disabled="!count" @click="startAdjust">
              <SlidersHorizontal />Réglages
            </button>
            <button type="button" class="danger" :disabled="!count" @click="change({ op: 'delete' })">
              <Trash2 />Supprimer
            </button>
          </div>
          <div class="feedback" aria-live="polite">
            <span v-if="problem" class="problem">{{ problem }}</span>
            <span v-else-if="notice">{{ notice }}</span>
            <span v-else-if="dirty">Applique les modifications pour mettre à jour le montage.</span>
            <span v-else-if="count > 1">Les plans se déplacent dans l’ordre du montage.</span>
            <span v-else-if="!count">Touche une image pour choisir un plan.</span>
          </div>
          <div class="finish">
            <button type="button" @click="close">{{ dirty ? 'Annuler' : 'Fermer' }}</button>
            <button type="button" class="primary" :disabled="!dirty && count !== 1" @click="apply">
              <Check v-if="dirty" />{{
                dirty ? 'Appliquer' : count === 1 ? 'Ouvrir le plan ' + single : 'Ouvrir un plan'
              }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Modal>
</template>
<style scoped>
.board {
  max-height: calc(90dvh - 106px);
  display: grid;
  grid-template-rows: auto minmax(112px, 1fr) auto;
  gap: 12px;
}
.selectors,
.presets,
.history,
.summary,
.time,
.finish {
  display: flex;
  align-items: center;
  gap: 6px;
}
.selectors,
.summary,
.finish {
  justify-content: space-between;
}
.presets button {
  min-height: 34px;
  padding: 6px 12px;
  font-size: 12px;
}
.plans {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-auto-rows: max-content;
  align-content: start;
  max-height: 55dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 2px 3px 4px;
  gap: 10px;
  scroll-padding-block: 3px;
}
.tile {
  min-width: 0;
  display: block;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: var(--bg);
  text-align: left;
  color: var(--ink);
  box-shadow: none;
  border-radius: 12px;
  outline-offset: 0;
}
.tile:hover {
  background: var(--light);
}
.tile[aria-pressed='true'] {
  color: var(--purple);
  background: var(--light);
  outline: 2.5px solid var(--purple);
}
.tile:focus-visible {
  outline: 2px solid var(--ink);
}
.shot {
  display: grid;
  position: relative;
  place-items: center;
  aspect-ratio: var(--ratio);
  isolation: isolate;
  width: 100%;
  overflow: hidden;
}
.shot > img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.shot > svg {
  color: white;
  filter: drop-shadow(0 1px 2px #0005);
}
.wait {
  animation: wait 1s linear infinite;
}
@keyframes wait {
  to {
    transform: rotate(360deg);
  }
}
.missing {
  display: flex;
  position: absolute;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  inset: 0;
  gap: 6px;
  color: var(--muted);
  background: #ffffffe3;
  font-size: 10px;
  text-align: center;
}
.missing img,
.missing svg {
  width: 44%;
  height: 35%;
  object-fit: contain;
  border-radius: 8px;
}
.number,
.mark,
.length {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #171727a8;
  color: #fff;
  line-height: 1;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.number,
.mark {
  top: 7px;
  min-width: 22px;
  height: 22px;
  border-radius: 50%;
}
.number {
  left: 7px;
}
.mark {
  right: 7px;
  border: 1.5px solid #fff;
  box-shadow: 0 1px 4px #18204435;
  background: #08061820;
}
.mark svg {
  width: 14px;
  height: 14px;
  stroke-width: 3;
}
.tile[aria-pressed='true'] .mark,
.tile[aria-pressed='true'] .number {
  background: var(--purple);
}
.length {
  bottom: 6px;
  right: 6px;
  padding: 4px 6px;
  border-radius: 6px;
}
.caption {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 9px;
}
.summary {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.time svg {
  height: 15px;
  width: 15px;
}
.summary strong {
  color: var(--purple);
}
.bottom,
.sub {
  min-width: 0;
  display: grid;
  gap: 10px;
}
.commands {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 7px;
}
.commands button {
  padding-inline: 3px;
  min-height: 44px;
}
.feedback {
  color: var(--muted);
  min-height: 18px;
  font-size: 12px;
}
.problem {
  color: #bb273c;
}
.finish .primary {
  min-width: 155px;
}
.settings {
  display: grid;
  grid-template-columns: 1.25fr 1fr 1fr;
  gap: 10px;
  align-items: center;
}
.timing b {
  white-space: nowrap;
}
.settings select,
.sub select {
  width: 100%;
  text-overflow: ellipsis;
}
.settings label,
.timing {
  min-width: 0;
}
@media (max-width: 760px) {
  .board {
    gap: 9px;
    max-height: calc(90dvh - 86px);
  }
  .plans {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 7px;
  }
  .caption {
    line-height: 1.2;
  }
  .commands {
    gap: 4px;
  }
  .commands button {
    font-size: 11px;
    min-height: 56px;
    gap: 4px;
    flex-direction: column;
    padding: 6px 0;
  }
  .caption {
    padding: 7px 6px;
    font-size: 11px;
  }
  .presets button {
    padding: 6px 10px;
  }
  .history,
  .presets {
    gap: 4px;
  }
  .settings {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 9px;
  }
  .settings label {
    font-size: 12px;
  }
  .timing {
    grid-column: 1/-1;
  }
  .settings select {
    padding-inline: 7px;
  }
  .finish button {
    padding-inline: 10px;
  }
  .number,
  .mark {
    min-width: 19px;
    height: 19px;
    top: 5px;
  }
  .number {
    left: 5px;
  }
  .mark {
    right: 5px;
  }
  .length {
    font-size: 10px;
    right: 5px;
    bottom: 5px;
  }
  .landscape {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 420px) {
  .commands button {
    font-size: 10px;
    letter-spacing: -0.25px;
  }
  .feedback {
    font-size: 11px;
  }
}
@media (max-width: 359px) {
  .plans {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .presets button {
    padding: 6px 7px;
    font-size: 11px;
  }
  .presets,
  .history {
    gap: 1px;
  }
  .commands {
    gap: 2px;
  }
  .commands button {
    font-size: 9.5px;
    letter-spacing: -0.3px;
  }
  .summary {
    font-size: 12px;
  }
  .finish button {
    font-size: 12px;
    padding-inline: 8px;
  }
}
@media (max-height: 500px) {
  .board {
    max-height: none;
  }
  .plans {
    max-height: 56dvh;
  }
}
</style>
