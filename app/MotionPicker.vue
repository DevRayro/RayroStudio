<script setup lang="ts">
import {
  Activity,
  CircleOff,
  Footprints,
  Rotate3D,
  Orbit,
  Hand,
  Zap,
  MoveRight,
  Blend,
  ChevronsRight,
  Play,
  Pause,
} from '@lucide/vue'
import type { Clip } from './film'
const props = defineProps<{ clip: Clip; playing: boolean }>()
const emit = defineEmits<{ mark: []; preview: []; pause: [] }>()
const poses = [
  ['idle', 'R6 idle', Activity],
  ['static', 'Still', CircleOff],
  ['walk', 'Walk', Footprints],
  ['wave', 'Wave', Hand],
  ['spin', 'Spin', Rotate3D],
  ['float', 'Float', Orbit],
] as const
const joins = [
  ['cut', 'Instant', ChevronsRight, 'Switch straight to the next shot.'],
  ['fade', 'Fade', Blend, 'Fade through black at each end.'],
  ['flash', 'Flash', Zap, 'Add a quick white flash at each end.'],
  ['push', 'Wipe', MoveRight, 'Sweep across the screen in white.'],
] as const
function update(p: Partial<Clip>) {
  emit('pause')
  emit('mark')
  Object.assign(props.clip, p)
  emit('mark')
}
function pose(value: Clip['pose']) {
  const old = props.clip.pose
  update({ pose: value, ...(value === 'spin' ? { turns: 0 } : old === 'spin' ? { turns: 1 } : {}) })
}
</script>
<template>
  <div class="stack tight">
    <template v-if="!clip.card">
      <div class="row between">
        <b>Animation</b
        ><button type="button" class="plain" @click="emit('preview')">
          <Pause v-if="playing" /><Play v-else />{{ playing ? 'Pause' : 'Preview shot' }}
        </button>
      </div>
      <label class="turn-option">
        <Rotate3D />
        <span class="grow">Turn 360°</span>
        <input
          type="checkbox"
          :checked="clip.pose === 'spin' || !!clip.turns"
          @change="
            update(clip.pose === 'spin' ? { pose: 'static', turns: 0 } : { turns: clip.turns ? 0 : 1 })
          "
        />
      </label>
      <div class="picks" role="group" aria-label="Animation">
        <button
          v-for="[key, name, icon] in poses"
          :key="key"
          type="button"
          :aria-pressed="clip.pose === key"
          @click="pose(key)"
        >
          <component :is="icon" />{{ name }}
        </button>
      </div>
      <details v-if="clip.pose !== 'spin' && clip.turns" class="adjust">
        <summary>Rotation · {{ clip.turns === 1 ? 'One turn' : clip.turns + ' turns' }}</summary>
        <label
          >Turns per shot<input type="range" min="-2" max="2" step=".25" v-model.number="clip.turns"
        /></label>
      </details>
    </template>
    <b>Transition</b>
    <div class="picks joins" role="group" aria-label="Transition">
      <button
        v-for="[key, name, icon, note] in joins"
        :key="key"
        type="button"
        :aria-pressed="clip.transition === key"
        :title="note"
        @click="update({ transition: key })"
      >
        <component :is="icon" />{{ name }}
      </button>
    </div>
    <small>{{ joins.find((x) => x[0] === clip.transition)?.[3] }}</small>
  </div>
</template>
<style scoped>
.turn-option {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  padding: 12px;
  color: var(--ink);
  background: var(--raised);
  border-radius: 12px;
  cursor: pointer;
}
.turn-option:has(input:checked) {
  background: var(--light);
  color: #e4dcff;
}
.turn-option input {
  width: 18px;
  height: 18px;
  accent-color: var(--accent);
  margin: 0;
}
.adjust {
  font-size: 12px;
  color: var(--muted);
  margin: 0 0 7px;
}
.adjust summary {
  cursor: pointer;
}
.picks {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.picks button {
  font-size: 12px;
  gap: 6px;
  padding: 8px 2px;
  background: #20202a;
  flex-direction: column;
  color: var(--muted);
  font-weight: 600;
}
.picks svg {
  width: 17px;
  height: 17px;
}
.joins {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.joins button {
  font-size: 11px;
}
.picks button:hover,
.picks button[aria-pressed='true'] {
  color: #ded6ff;
  border-color: #967cfb;
  background: var(--light);
}
.plain {
  color: var(--purple);
}
</style>
