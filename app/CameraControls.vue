<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Play, Pause, RotateCcw, MoveHorizontal } from '@lucide/vue'
import type { Clip, Framing } from './film'
import { cameraPreset, stillPoint, type Preset } from '../shared/motion'

const props = defineProps<{ clip: Clip; edge: 'start' | 'end' | null; preview: boolean }>()
const emit = defineEmits<{
  mark: []
  show: [edge: 'start' | 'end']
  play: []
  copy: []
}>()
const active = computed<Framing>(() =>
  props.edge === 'end' && props.clip.destination ? props.clip.destination : props.clip,
)
const frames = [
  ['body', 'Entier'],
  ['bust', 'Buste'],
  ['face', 'Visage'],
] as const
const moving = computed(() => props.clip.movement === 'path' && !!props.clip.destination)
function edit(action: () => void) {
  emit('mark')
  action()
  emit('show', 'start')
  emit('mark')
}
function mode(event: Event) {
  const movement = (event.target as HTMLSelectElement).value as Clip['movement']
  edit(() => {
    const c = props.clip
    c.movement = movement
    if (movement === 'path')
      c.destination = {
        ...stillPoint(c),
        focus: c.focus === 'face' ? 'body' : 'face',
        zoom: 1,
        ease: 'smooth',
      }
    else delete c.destination
    delete c.segment
  })
}
function shot(key: Preset) {
  edit(() => cameraPreset(props.clip, key))
}
function inspect() {
  if (moving.value && !props.edge) emit('show', 'start')
}
</script>

<template>
  <div class="stack camera-controls">
    <div class="row between">
      <h3>Cadrage</h3>
      <button class="try" @click="emit('play')">
        <Pause v-if="preview" /><Play v-else />{{ preview ? 'Pause' : 'Lire ce plan' }}
      </button>
    </div>
    <div class="quick">
      <button @click="shot('close')" aria-label="De la tenue au visage">Tenue <ArrowRight /> Visage</button>
      <button @click="shot('reveal')" aria-label="Du visage à la tenue">Visage <ArrowRight /> Tenue</button>
      <button @click="shot('arc')"><MoveHorizontal /> Pivot</button>
    </div>
    <label
      >Mouvement
      <select :value="clip.movement" @change="mode">
        <option value="still">Fixe</option>
        <option value="in">Zoom avant</option>
        <option value="out">Zoom arrière</option>
        <option value="path">Départ et arrivée</option>
      </select>
    </label>
    <div v-if="clip.segment" class="cut">
      <span
        >Extrait du mouvement · {{ Math.round(100 * clip.segment[0]) }} à
        {{ Math.round(100 * clip.segment[1]) }} %</span
      >
      <button @click="edit(() => delete clip.segment)"><RotateCcw />Utiliser le mouvement entier</button>
    </div>
    <template v-if="moving && clip.destination">
      <div class="tabs edge" role="group" aria-label="Position de la caméra">
        <button
          :class="{ active: edge !== 'end' }"
          :aria-pressed="edge !== 'end'"
          @click="emit('show', 'start')"
        >
          Départ
        </button>
        <button
          :class="{ active: edge === 'end' }"
          :aria-pressed="edge === 'end'"
          @click="emit('show', 'end')"
        >
          Arrivée
        </button>
      </div>
      <small v-if="clip.segment"
        >Les réglages concernent le trajet d’origine. L’aperçu montre la partie conservée.</small
      >
      <small v-else
        >Choisis un cadrage à chaque extrémité. Tu peux aussi faire pivoter le R6 dans l’aperçu.</small
      >
    </template>
    <div class="tabs edge" role="group" aria-label="Cadrage">
      <button
        v-for="f in frames"
        :key="f[0]"
        :class="{ active: active.focus === f[0] }"
        :aria-pressed="active.focus === f[0]"
        @click="
          () => {
            inspect()
            active.focus = f[0]
          }
        "
      >
        {{ f[1] }}
      </button>
    </div>
    <label
      >Zoom · {{ active.zoom.toFixed(2) }}×<input
        type="range"
        min="0.5"
        max="1.75"
        step=".01"
        v-model.number="active.zoom"
        @input="inspect"
    /></label>
    <label
      >{{ edge === 'end' && moving ? 'Angle d’arrivée' : 'Angle de départ' }} · {{ active.angle }}°<input
        type="range"
        min="-180"
        max="180"
        v-model.number="active.angle"
        @input="inspect"
    /></label>
    <label
      >Inclinaison · {{ active.tilt }}°<input
        type="range"
        min="-30"
        max="30"
        v-model.number="active.tilt"
        @input="inspect"
    /></label>
    <label v-if="moving && clip.destination"
      >Vitesse<select v-model="clip.destination.ease">
        <option value="smooth">Départ et arrêt en douceur</option>
        <option value="linear">Constante</option>
      </select></label
    >
    <label
      >Tours par tenue · {{ clip.turns
      }}<input type="range" min="-2" max="2" step=".25" v-model.number="clip.turns"
    /></label>
    <div class="row">
      <label class="grow"
        >Arrière-plan<select v-model="clip.back">
          <option value="gradient">Dégradé</option>
          <option value="solid">Uni</option>
          <option value="grid">Grille</option>
        </select></label
      >
      <label>Couleur<input type="color" v-model="clip.bg" /></label>
    </div>
    <button @click="emit('copy')">Appliquer à toutes les tenues</button>
  </div>
</template>
<style scoped>
.camera-controls {
  gap: 13px;
  min-width: 0;
}
.camera-controls h3 {
  margin: 0;
}
.quick {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}
.quick button,
.try,
.cut button {
  font-size: 12px;
  padding: 8px 4px;
  gap: 4px;
  min-width: 0;
  justify-content: center;
}
.quick button {
  background: #f3f1ff;
  border-color: #e4e0ff;
  color: #4b34c0;
}
.quick button:last-child {
  grid-column: span 2;
}
.quick svg,
.try svg,
.cut svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
}
.try {
  padding-inline: 10px;
}
.edge {
  width: 100%;
  display: flex;
  flex-wrap: nowrap;
}
.edge button {
  flex: 1;
  justify-content: center;
  min-width: 0;
}
.camera-controls small,
.cut {
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}
.cut {
  background: #f5f4fc;
  border-radius: 12px;
  padding: 10px;
  display: grid;
  gap: 6px;
}
.cut button {
  background: white;
}
@media (max-width: 860px) {
  .quick button,
  .edge button,
  .try {
    min-height: 40px;
  }
  .camera-controls :is(input, select) {
    scroll-margin-block: calc(var(--preview) + 78px) 140px;
  }
}
</style>
