<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount } from 'vue'
import {
  ArrowUpRight,
  Check,
  Search,
  X,
  Plus,
  Shirt,
  LoaderCircle,
  ChevronRight,
  CircleAlert,
} from '@lucide/vue'
import Modal from './Modal.vue'
import { api, fmt, profile } from './state'
import { chooseAsset, finderTypes, finderOrder, type ResultPage } from '../shared/finder'
import type { Product } from '../shared/model'

const props = defineProps<{ initial: string; verify: (item: Product) => Promise<void> }>()
const emit = defineEmits<{ close: []; pick: [items: Product[]] }>()
const pid = profile.value.id
const keyword = ref(props.initial)
const category = ref('all')
const sort = ref(0)
const picks = ref<Product[]>([])
const results = ref<Product[]>([])
const cursor = ref('')
const busy = ref(false)
const basics = ref(false)
const checking = ref(new Set<string>())
const problems = ref<Record<string, string>>({})
const loaded = ref(false)
const warning = ref('')
const page = ref(0)
const view = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const total = computed(() => picks.value.reduce((sum, p) => sum + (p.price ?? 0), 0))
const known = computed(() => picks.value.filter((i) => i.price != null).length)
const selected = computed(() => new Set(picks.value.map((x) => x.id)))
const suggestions = [
  ['hair', 'Pal Hair'],
  ['shirt', 'Blue Shirt'],
  ['pants', 'Jeans'],
  ['face', 'Glasses'],
  ['hat', 'Cap'],
]
const tags: Record<number, string> = {
  2: 'T-shirt',
  8: 'Chapeau',
  11: 'Chemise',
  12: 'Pantalon',
  18: 'Visage',
  19: 'Équipement',
  41: 'Cheveux',
  42: 'Visage',
  43: 'Cou',
  44: 'Épaule',
  45: 'Avant',
  46: 'Dos',
  47: 'Taille',
}
let revision = 0
let open = true
let queue = Promise.resolve()
onBeforeUnmount(() => {
  open = false
  revision++
})
watch(
  [keyword, category, sort],
  () => {
    revision++
    basics.value = false
    results.value = []
    page.value = 0
    loaded.value = false
    busy.value = false
    cursor.value = warning.value = ''
  },
  { flush: 'sync' },
)
function toggle(item: Product) {
  warning.value = ''
  if (checking.value.has(item.id)) return
  if (selected.value.has(item.id)) {
    picks.value = chooseAsset(picks.value, item)
    return
  }
  if (checking.value.size >= 12) {
    warning.value = 'Vérification en cours. Attends un instant.'
    return
  }
  checking.value.add(item.id)
  delete problems.value[item.id]
  // Keep the tap order even when one Roblox asset takes longer to resolve.
  queue = queue
    .then(async () => {
      if (!open || profile.value.id !== pid) return
      try {
        chooseAsset(picks.value, item)
      } catch (error) {
        warning.value = (error as Error).message
        return
      }
      try {
        await props.verify(item)
        if (open && profile.value.id === pid) picks.value = chooseAsset(picks.value, item)
      } catch (e) {
        const why = (e as Error).message
        problems.value[item.id] = why
        warning.value =
          item.name.slice(0, 44) +
          ' · ' +
          (/refusé|privé/.test(why) ? 'Fichier réservé par Roblox. Essaie les Essentiels R6.' : why)
      }
    })
    .finally(() => checking.value.delete(item.id))
}
async function load(more = false, essentials = false) {
  if (busy.value || (more && !cursor.value)) return
  const term = keyword.value.trim()
  if (!essentials && term.length < 2) {
    warning.value = 'Recherche avec au moins deux caractères.'
    input.value?.focus()
    return
  }
  const attempt = ++revision
  busy.value = true
  warning.value = ''
  try {
    const reply = await api<ResultPage>(
      'finder',
      essentials
        ? { category: 'essentials' }
        : {
            keyword: term,
            category: category.value,
            sort: sort.value,
            cursor: more ? cursor.value : '',
          },
      pid,
    )
    if (revision !== attempt) return
    basics.value = essentials
    const list = more ? results.value : []
    const seen = new Set(list.map((x) => x.id))
    const extra = reply.results.filter((x) => !seen.has(x.id))
    results.value = [...list, ...extra]
    cursor.value = reply.cursor
    page.value = more ? page.value + 1 : 1
    loaded.value = true
    await nextTick()
    if (!view.value) return
    if (!more) view.value.scrollTop = 0
    else if (extra.length)
      view.value.querySelectorAll('article')[list.length]?.scrollIntoView({ block: 'nearest' })
    if (more && !extra.length) warning.value = 'Aucun nouvel objet compatible sur cette page.'
  } catch (e) {
    if (revision === attempt) warning.value = (e as Error).message
  } finally {
    if (revision === attempt) busy.value = false
  }
}
function starter() {
  keyword.value = ''
  sort.value = 0
  category.value = 'all'
  void load(false, true)
}
function example(type: string, value: string) {
  category.value = type
  keyword.value = value
  void load()
}
</script>
<template>
  <Modal title="Rechercher sur Roblox" wide @close="emit('close')">
    <div class="stack tight discovery">
      <form class="stack tight" @submit.prevent="load()">
        <div class="row">
          <input
            ref="input"
            type="search"
            autocapitalize="off"
            autocomplete="off"
            maxlength="80"
            aria-label="Recherche Marketplace"
            placeholder="Nom d’un vêtement ou accessoire…"
            v-model="keyword"
          />
          <button type="submit" class="primary" :disabled="busy" aria-label="Chercher sur Roblox">
            <LoaderCircle v-if="busy" class="spin" /><Search v-else /><span>Rechercher</span>
          </button>
        </div>
        <div class="filters">
          <select v-model="category" aria-label="Catégorie Roblox">
            <option v-for="c in finderTypes" :key="c.id" :value="c.id">{{ c.label }}</option>
          </select>
          <select v-model="sort" aria-label="Tri Roblox">
            <option v-for="s in finderOrder" :key="s.value" :value="s.value">{{ s.label }}</option>
          </select>
        </div>
      </form>
      <div v-if="!loaded" class="start">
        <LoaderCircle v-if="busy" class="spin" />
        <template v-else>
          <Shirt />
          <h3>Habiller le R6</h3>
          <p>Choisis des objets dans plusieurs recherches, puis ajoute-les ensemble.</p>
          <button class="primary" @click="starter"><Shirt />Essentiels R6</button>
          <div class="row wraprow">
            <button v-for="[type, q] in suggestions" :key="type" @click="example(type, q)">{{ q }}</button>
          </div>
        </template>
      </div>
      <template v-else>
        <div class="row between summary">
          <small role="status"
            >{{
              basics
                ? 'Essentiels R6 · Roblox'
                : results.length + ' résultat' + (results.length !== 1 ? 's' : '')
            }}
            · {{ checking.size ? 'Vérification…' : 'Aucun achat' }}</small
          >
          <button v-if="!basics" class="quiet" :disabled="busy" @click="starter">Essentiels R6</button>
        </div>
        <div class="gallery" ref="view">
          <article class="result" v-for="item in results" :key="item.id">
            <button
              class="pick"
              :data-asset="item.id"
              :aria-pressed="selected.has(item.id)"
              :aria-busy="checking.has(item.id)"
              :aria-disabled="checking.has(item.id)"
              :title="problems[item.id]"
              :class="{ limited: problems[item.id] }"
              :aria-label="item.name + ' · ' + item.id"
              @click="toggle(item)"
            >
              <span class="image">
                <img loading="lazy" decoding="async" v-if="item.image" :src="item.image" alt="" />
                <Shirt v-else />
                <i
                  ><LoaderCircle v-if="checking.has(item.id)" class="spin" /><Check
                    v-else-if="selected.has(item.id)" /><CircleAlert v-else-if="problems[item.id]" /><Plus
                    v-else
                /></i>
              </span>
              <b :title="item.name">{{ item.name }}</b>
              <small v-if="problems[item.id]" class="truncate">Indisponible · Réessayer</small>
              <small v-else class="truncate" :title="item.creator">{{ item.creator }}</small>
            </button>
            <div class="row between">
              <small class="truncate"
                >{{ tags[item.kind]
                }}<template v-if="item.price !== null"> · {{ fmt(item.price) }} R$</template></small
              >
              <a
                target="_blank"
                rel="noopener noreferrer"
                :href="'https://www.roblox.com/catalog/' + item.id"
                :aria-label="'Fiche Roblox de ' + item.name"
                ><ArrowUpRight
              /></a>
            </div>
          </article>
          <p v-if="!results.length" class="emptyPage">
            Aucun objet compatible. Essaie un autre nom ou la page suivante.
          </p>
          <button v-if="cursor && page < 8" class="more" :disabled="busy" @click="load(true)">
            <LoaderCircle v-if="busy" class="spin" />Afficher la suite<ChevronRight />
          </button>
        </div>
      </template>
      <p v-if="warning" class="warn" role="alert">{{ warning }}</p>
      <div class="picks" v-if="picks.length">
        <button v-for="p in picks" :key="p.id" @click="toggle(p)" :aria-label="'Retirer ' + p.name">
          <img :src="p.image" v-if="p.image" alt="" /><span class="truncate">{{ p.name }}</span
          ><X />
        </button>
      </div>
      <footer class="row between">
        <div class="grow">
          <b>{{ picks.length }} / 12 objets</b>
          <small v-if="known"
            >Catalogue · {{ fmt(total) }} R$ {{ known !== picks.length ? 'connus' : '' }}</small
          >
          <small v-else>Aucun achat</small>
        </div>
        <button class="primary" :disabled="!picks.length || checking.size > 0" @click="emit('pick', picks)">
          <LoaderCircle v-if="checking.size" class="spin" /><Plus v-else />Sur le R6
        </button>
      </footer>
    </div>
  </Modal>
</template>
<style scoped>
.discovery:has(.gallery) {
  max-height: max(395px, calc(90dvh - 112px));
  min-width: 0;
}
.discovery > :not(.gallery) {
  flex-shrink: 0;
}
form button,
form input {
  min-height: 44px;
}
.filters {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 10px;
}
.filters select {
  width: 100%;
  font-size: 13px;
}
.start {
  min-height: clamp(170px, 35dvh, 350px);
  padding: 16px 7%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  gap: 12px;
  background: var(--bg);
  border-radius: 14px;
}
.start > svg {
  width: 31px;
  height: 31px;
  color: var(--purple);
}
.start p {
  max-width: 350px;
  color: var(--muted);
}
.start .row {
  justify-content: center;
}
.start button {
  padding: 8px 12px;
  min-height: 34px;
}
.gallery {
  display: grid;
  min-height: 100px;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  gap: 16px 14px;
  max-height: clamp(215px, 47dvh, 510px);
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 5px;
}
.result {
  min-width: 0;
  padding: 0;
}
.summary button {
  min-height: 34px;
  padding: 4px 7px;
  font-size: 12px;
  color: var(--purple);
}
.pick.limited small,
.pick.limited i {
  color: #a93547;
}
.pick[aria-busy='true'] .image {
  border-color: var(--purple);
}
.warn {
  font-size: 12px;
  margin: 0;
  overflow-wrap: anywhere;
}
.pick {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  padding: 0;
  gap: 4px;
  text-align: left;
  background: none;
  border: 0;
  box-shadow: none;
}
.pick .image {
  display: grid;
  position: relative;
  place-items: center;
  aspect-ratio: 1;
  border-radius: 12px;
  background: var(--bg);
  overflow: hidden;
  border: 1px solid var(--border);
}
.pick img {
  width: 100%;
  height: auto;
  object-fit: contain;
}
.pick b {
  line-height: 1.25;
  font-size: 13px;
  overflow: hidden;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  height: 2.5em;
}
.pick i {
  position: absolute;
  top: 7px;
  right: 7px;
  border-radius: 50%;
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  background: white;
  box-shadow: 0 1px 5px #2423481a;
}
.pick[aria-pressed='true'] i {
  background: var(--purple);
  color: white;
}
.pick i svg {
  width: 16px;
}
.pick:hover .image,
.pick[aria-pressed='true'] .image {
  border-color: var(--purple);
}
.pick[aria-pressed='true'] .image {
  box-shadow: inset 0 0 0 2px var(--purple);
}
.pick small {
  font-weight: 500;
  max-width: 100%;
}
.result .row {
  gap: 4px;
}
.result a {
  width: 30px;
  min-height: 31px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 8px;
}
.result a:hover {
  background: var(--light);
}
.more,
.emptyPage {
  grid-column: 1/-1;
}
.emptyPage {
  text-align: center;
  padding: 18px 0;
}
.picks {
  display: flex;
  gap: 8px;
  padding: 3px;
  overflow: auto;
  scrollbar-width: thin;
}
.picks button {
  text-align: left;
  gap: 6px;
  border-radius: 22px;
  padding: 4px 9px 4px 4px;
  max-width: 170px;
  font-size: 12px;
  min-height: 35px;
}
.picks img {
  width: 26px;
  height: 26px;
  border-radius: 50%;
}
.picks button svg {
  width: 14px;
  height: 14px;
}
footer {
  padding: 8px 0 0;
  border-top: 1px solid var(--border);
}
footer .grow {
  font-size: 13px;
}
footer button {
  min-height: 44px;
}
@media (max-width: 600px) {
  .discovery.stack {
    gap: 7px;
  }
  form button span {
    display: none;
  }
  .gallery {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 11px;
  }
  .result small {
    font-size: 11px;
  }
  .pick b {
    font-size: 12px;
  }
  .filters select {
    font-size: 12px;
    padding-left: 9px;
  }
  .start {
    font-size: 13px;
    padding: 12px;
  }
  .start button {
    font-size: 12px;
  }
}
@media (max-height: 660px) {
  .summary button {
    min-height: 30px;
  }
  .warn {
    padding: 6px;
  }
  .discovery:has(.gallery) {
    max-height: max(420px, calc(90dvh - 90px));
  }
}
</style>
