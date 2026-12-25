<script setup lang="ts">
import { ref, onMounted } from 'vue'
import {
  ArrowLeft,
  History,
  AudioLines,
  ChevronRight,
  Copy,
  Plus,
  Clapperboard,
  LoaderCircle,
} from '@lucide/vue'
import { api } from './state'
import { seconds, type Clip } from './film'
import type { DocumentItem } from '../shared/model'
import type { FilmRevision } from '../shared/projectHistory'

const props = defineProps<{
  pid: string
  project: DocumentItem
  image: (c: Clip) => string | undefined
  full: boolean
  target: string
  busy: boolean
}>()
const emit = defineEmits<{ back: []; copy: [doc: DocumentItem]; insert: [c: Clip] }>()
const list = ref<FilmRevision[]>([])
const latest = ref<FilmRevision>()
const version = ref<DocumentItem>()
const loading = ref(false)
const problem = ref('')
const stamp = (time: number) =>
  new Date(time).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const route = 'project-history?id=' + props.project.id
const top = (el?: EventTarget | null) => {
  if (el instanceof HTMLElement) el.closest('dialog')?.scrollTo(0, 0)
}
const container = ref<HTMLElement>()
async function read(id?: number) {
  if (loading.value) return
  loading.value = true
  problem.value = ''
  try {
    if (id) {
      version.value = await api<DocumentItem>(route + '&version=' + id, undefined, props.pid)
    } else {
      const data = await api<{ current: FilmRevision; versions: FilmRevision[] }>(route, undefined, props.pid)
      list.value = data.versions
      latest.value = data.current
    }
    top(container.value)
  } catch (e) {
    problem.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
function back() {
  if (version.value) {
    version.value = undefined
    problem.value = ''
    top(container.value)
  } else emit('back')
}
onMounted(() => read())
</script>
<template>
  <section ref="container" class="stack versions">
    <div class="row between">
      <button class="plain" @click="back" :disabled="busy">
        <ArrowLeft />{{ version ? 'History' : 'My projects' }}
      </button>
      <span class="tag gray" v-if="latest">Current · v{{ latest.version }}</span>
    </div>
    <div class="row title">
      <History />
      <h3>{{ version?.name || latest?.name || project.name }}</h3>
    </div>
    <small v-if="loading" class="row"><LoaderCircle class="spin" />Reading history…</small>
    <div v-else-if="problem" class="stack">
      <p role="alert" class="warn">{{ problem }}</p>
      <button @click="read()">Updating history</button>
    </div>
    <template v-else-if="version">
      <small>Version {{ version.version }} · {{ stamp(version.modified) }} · {{ version.data.format }}</small>
      <button class="primary" :disabled="busy" @click="emit('copy', version)"><Copy />Open as a copy</button>
      <small>This copy includes the shots and audio. Save it to keep it in your projects.</small>
      <h3>Restore a shot</h3>
      <small v-if="full">This project already has 60 shots.</small>
      <small v-else>Insert after the selected plan in ” {{ target }} You can cancel this insertion.</small>
      <button
        v-for="(c, i) of version.data.clips as Clip[]"
        :key="c.id"
        class="row slot"
        :disabled="full || busy"
        @click="emit('insert', c)"
      >
        <img v-if="image(c)" :src="image(c)" class="thumb" alt="" loading="lazy" /><Clapperboard v-else />
        <span class="grow truncate"
          ><b>{{ c.title || 'Shot ' + (i + 1) }}</b>
          <small>{{ seconds(c.duration) }}{{ c.text ? ' · ' + c.text : '' }}</small></span
        ><Plus />
      </button>
    </template>
    <template v-else>
      <p class="note">
        Finds a deleted plan or opens an old version in copy. Original editing remains available.
      </p>
      <div class="choices" v-if="list.length">
        <button v-for="v of list" :key="v.version" class="row slot" @click="read(v.version)">
          <span class="number">v{{ v.version }}</span>
          <span class="grow">
            <b>{{ stamp(v.modified) }}</b>
            <small
              >{{ v.count }} {{ v.count === 1 ? 'shot' : 'shots' }} · {{ seconds(v.duration) }} ·
              {{ v.format }} <AudioLines v-if="v.audio" aria-label="With music"
            /></small>
            <small class="lost" v-if="v.missing"
              >{{ v.missing }} {{ v.missing === 1 ? 'missing shot' : 'missing shots' }} from the current
              version</small
            >
          </span>
          <ChevronRight />
        </button>
      </div>
      <small v-else>No previous saved version. It will appear after the next saved change.</small>
      <small
        >Up to 12 versions per project. Rayro favours recent changes and versions before deleting a plan.
        Delete the project erases this history.</small
      >
    </template>
  </section>
</template>
<style scoped>
.versions {
  gap: 14px;
  min-width: 0;
}
.versions small {
  line-height: 1.55;
  display: block;
  white-space: normal;
  overflow-wrap: anywhere;
}
.versions .row {
  min-width: 0;
}
.title h3 {
  overflow-wrap: anywhere;
}
.title svg,
.slot svg {
  flex-shrink: 0;
}
.slot {
  width: 100%;
  text-align: left;
  padding: 12px;
  min-width: 0;
  gap: 12px;
}
.slot b {
  display: block;
  white-space: normal;
  overflow-wrap: anywhere;
}
.slot .thumb {
  width: 38px;
  height: 38px;
}
.lost {
  color: var(--purple);
  font-weight: 650;
}
.number {
  color: var(--purple);
  font-weight: 800;
  min-width: 34px;
  text-align: center;
  background: var(--light);
  padding: 8px 4px;
  border-radius: 10px;
}
.choices {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.choices small svg {
  width: 15px;
  height: 15px;
  vertical-align: middle;
}
@media (max-width: 480px) {
  .slot {
    padding: 9px;
    gap: 7px;
  }
  .slot b {
    font-size: 13px;
  }
  .slot small {
    font-size: 12px;
  }
}
</style>
