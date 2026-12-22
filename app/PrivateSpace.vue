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
    ? fmt(value / 1e9, 2) + ' Go'
    : value >= 1e6
      ? fmt(value / 1e6, 2) + ' Mo'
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
    if (removing) message.value = amount + ' de médias retirés.'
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
    <HardDrive /><b class="grow">Stockage privé</b><ChevronRight />
  </button>
  <Modal v-if="opened" :title="review ? 'Vérifier la sélection' : 'Stockage privé'" @close="cancel">
    <div class="stack space">
      <div class="row between">
        <b>{{ label }}</b><button class="plain" v-if="!review" @click="refresh()" :disabled="loading">
          <RefreshCw :class="{ spin: loading }" />Actualiser
        </button>
      </div>
      <div v-if="error" role="alert" class="warn">{{ error }}</div>
      <div v-if="message" role="status" class="row good"><Check />{{ message }}</div>
      <small v-if="!info && loading" class="row"
        ><LoaderCircle class="spin" />Vérification des fichiers…</small
      >
      <template v-if="info">
        <template v-if="!review">
          <div class="capacity stack">
            <div class="row between">
              <b>Espace Rayro</b><strong>{{ bytes(info.database) }} <small>/ 1 Go</small></strong>
            </div>
            <progress
              max="1000000000"
              :value="info.database"
              aria-label="Volume estimé de la base"
            ></progress>
            <div class="row between">
              <span>Médias · tous les groupes</span><b>{{ bytes(info.media) }}</b>
            </div>
            <div class="row between">
              <span>dont modèles et bibliothèque</span><b>{{ bytes(info.library) }}</b>
            </div>
            <div class="row between">
              <span>Exports temporaires</span><b>{{ bytes(info.renders) }}</b>
            </div>
            <small
              >Estimation de la base complète, ventes et historique compris, avec le plafond de l’offre
              <a
                href="https://developers.cloudflare.com/durable-objects/platform/limits/"
                target="_blank"
                rel="noopener noreferrer"
                >Cloudflare Free</a
              >. Les pages libérées peuvent être réutilisées avant que ce chiffre ne baisse.</small
            >
          </div>
          <div class="row between">
            <h3>Ajouts suivis du groupe</h3>
            <b>{{ bytes(totals) }}</b>
          </div>
          <div class="breakdown">
            <div v-for="k of mediaTypes" :key="k">
              <small>{{ mediaLabels[k] }} · {{ fmt(info.group.types[k].count) }}</small>
              <strong>{{ bytes(info.group.types[k].bytes) }}</strong>
            </div>
          </div>
          <p class="savings" v-if="info.group.reuses">
            {{ fmt(info.group.reuses) }} réutilisations de fichiers · {{ bytes(info.group.saved) }} de copies
            évitées.
          </p>
          <small
            >Suivi des fichiers ajoutés depuis l’activation du stockage par groupe. La bibliothèque et les
            anciens fichiers sans groupe restent protégés.</small
          >
          <div class="row between">
            <h3>Médias inutilisés</h3>
            <b>{{ bytes(eligible) }}</b>
          </div>
          <small
            >Seuls les fichiers sans lien avec une préparation, un montage, son historique ou un export
            peuvent être retirés. Une protection de sept jours s’applique après chaque ajout ou
            réutilisation.</small
          >
          <small v-if="info.group.pending"
            >Encore protégés · {{ bytes(info.group.pending) }}. Prochain réexamen possible le
            {{ stamp(info.group.waitingUntil) }}.</small
          >
          <p class="note" v-if="!candidates.length">Aucun média à retirer.</p>
        </template>
        <template v-else>
          <p class="warn">
            Ces fichiers seront retirés du stockage Rayro. Vérifie que tu n’en as plus besoin dans une saisie
            non enregistrée sur un autre appareil. Cette action est définitive.
          </p>
          <small>Aucun effet sur les objets publiés ni sur la place Roblox.</small>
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
                v-if="f.kind === 'backdrop' || f.kind === 'image'"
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
                'Rayro-' + f.id.slice(0, 6) + (f.kind === 'audio' ? '' : f.kind === 'mesh' ? '.bin' : '.png')
              "
              :aria-label="'Télécharger ' + f.id.slice(0, 6)"
              ><Download
            /></a>
          </div>
          <button v-if="!review && candidates.length > take" @click="take += 25">Afficher la suite</button>
        </div>
        <div v-if="toRelease.length" class="stack summary">
          <div class="row between">
            <b>{{ selected.length }} / {{ releaseLimit }} sélectionnés</b><strong>{{ bytes(size) }}</strong>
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
              {{ review ? 'Retour' : 'Désélectionner' }}
            </button>
            <button v-if="review" :disabled="loading" class="danger grow" @click="refresh(true)">
              <Trash2 />Confirmer le retrait
            </button>
            <button v-else :disabled="loading" class="primary grow" @click="review = true">
              Vérifier la sélection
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
  background: #f9f8ff;
  color: #4b34c0;
  border-color: #e8e4ff;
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
  background: #f7f6fc;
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
  color: #176447;
  background: #e8f9f2;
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
  border: 1px solid #d5d3ea;
  border-radius: 6px;
}
.tick svg {
  width: 14px;
}
.marked {
  border-color: var(--purple);
  background: #f7f5ff;
}
.marked .tick {
  background: var(--purple);
  color: white;
}
.line a {
  padding: 6px;
}
.summary {
  position: sticky;
  bottom: 0;
  background: #f2efff;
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
