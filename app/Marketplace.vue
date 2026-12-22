<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CircleAlert,
  Clock,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  Send,
  ShieldCheck,
  Store,
} from '@lucide/vue'
import { api, profile, showProfile, dtLocal, stamp, fmt, loadCatalog, catalog } from './state'
import { avatarHub, manageAvatar } from './creator'
import { robloxId, type Job } from '../shared/model'
import type { Listing, Order, Estimate, Receipt } from '../shared/market'
import Modal from './Modal.vue'
import { appointment } from '../shared/batches'

const props = defineProps<{ job?: Job }>()
const emit = defineEmits<{ close: []; schedule: [] }>()
const group = profile.value
const id = ref(props.job?.marketId || ''),
  payer = ref(''),
  name = ref(''),
  description = ref('')
const price = ref<number | ''>(''),
  regional = ref(true),
  later = ref(false),
  date = ref(dtLocal(Date.now() + 3600_000))
const listings = ref<Listing[]>([]),
  estimate = ref<Estimate>(),
  order = ref<Order>(),
  receipt = ref<Receipt>()
const busy = ref(false),
  loading = ref(false),
  err = ref(''),
  listError = ref(''),
  confirmed = ref(false),
  access = ref('')
const selected = computed(() => robloxId(id.value, 'catalog|library|asset'))
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const state = computed(() => receipt.value?.state)
const dateLabel = (at: number | null) =>
  at === null
    ? 'Dès publication'
    : new Date(at).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
const dismiss = () => {
  if (!busy.value) {
    access.value = ''
    emit('close')
  }
}
const defaultLabel = computed(() =>
  receipt.value
    ? 'Suivi de la publication'
    : order.value
      ? 'Confirmer la publication'
      : estimate.value
        ? 'Configurer la vente'
        : 'Mise en vente',
)
const hub = computed(() => manageAvatar(receipt.value?.order.id || selected.value))
const publicMasks = computed(() => catalog.value.filter((x) => x.kind === 42 && x.group === group.group))
const publicMask = computed(() => publicMasks.value.find((x) => x.id === selected.value))
function reset() {
  order.value = estimate.value = receipt.value = undefined
  err.value = access.value = ''
  confirmed.value = false
}
async function load(force = false) {
  if (!group.keys.market || loading.value) return
  loading.value = true
  try {
    listError.value = ''
    listings.value = await api('listings' + (force ? '?force' : ''), undefined, group.id)
  } catch (e) {
    listError.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void load()
  if (group.keys.market && selected.value) void inspect()
})
watch(id, reset, { flush: 'sync' })
async function request(payload: Record<string, unknown>) {
  const res = await api<{ receipt?: Receipt; order?: Order; estimate?: Estimate }>(
    'offer',
    { ...payload, id: selected.value },
    group.id,
  )
  if (res.receipt) {
    receipt.value = res.receipt
    access.value = ''
    return
  }
  if (res.order) {
    order.value = res.order
    confirmed.value = false
    return
  }
  if (res.estimate) {
    estimate.value = res.estimate
    name.value = props.job?.marketId === selected.value ? props.job.name : res.estimate.listing.name
    description.value =
      props.job?.marketId === selected.value ? props.job.description : res.estimate.listing.description
    price.value = res.estimate.floor
  }
}
async function run(fn: () => Promise<void>) {
  if (busy.value) return
  err.value = ''
  busy.value = true
  try {
    await fn()
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function inspect(entry?: Listing) {
  if (busy.value) return
  if (entry) id.value = entry.id
  return run(async () => {
    if (!selected.value) throw Error('Indique le lien ou l’ID du FaceAccessory.')
    await request({ action: 'estimate' })
  })
}
function review() {
  return run(async () => {
    const user = robloxId(payer.value, 'users')
    if (!user) throw Error('Indique le compte Roblox qui règle les frais.')
    if (!name.value.trim()) throw Error('Ajoute un nom.')
    if (later.value && !(appointment(date.value) > Date.now() + 60000))
      throw Error('Choisis une date future.')
    await request({
      action: 'quote',
      payer: user,
      name: name.value,
      description: description.value,
      price: price.value,
      regional: regional.value,
      start: later.value ? appointment(date.value) : null,
    })
  })
}
function publish() {
  if (!order.value || !confirmed.value || !access.value) return
  const offer = order.value,
    code = access.value
  access.value = ''
  return run(async () => {
    await request({
      action: 'publish',
      confirm: true,
      access: code,
      ticket: offer.ticket,
      acceptFee: offer.fee,
      acceptPrice: offer.price,
    })
    if (receipt.value?.state === 'accepted') void loadCatalog(true)
  })
}
</script>
<template>
  <Modal :title="defaultLabel" @close="dismiss">
    <div class="stack market">
      <div class="row">
        <img v-if="group.icon" class="thumb" :src="group.icon" alt="" /><b class="grow">{{
          group.groupName
        }}</b
        ><span class="tag gray">FaceAccessory</span>
      </div>
      <template v-if="receipt">
        <h3>{{ receipt.order.name }}</h3>
        <div v-if="state === 'accepted'" class="note positive">
          <ShieldCheck /> Publication acceptée par Roblox. {{ dateLabel(receipt.order.start) }}.
        </div>
        <div v-else-if="state === 'pending'" class="note">
          Publication en cours chez Roblox. Vérifie la fiche dans le Creator Hub avant toute autre action.
        </div>
        <div v-else-if="state === 'refused'" class="warn">
          Roblox a refusé la publication. Vérifie les droits, la modération, les frais et le solde avant de
          refaire un devis.
        </div>
        <div v-else class="warn">
          Réponse de Roblox non confirmée. Pour éviter un double débit, un autre envoi est bloqué. Vérifie
          l’état dans le Creator Hub.
        </div>
        <small
          >Fiche {{ receipt.order.id }} · Prix minimum {{ fmt(receipt.order.price) }} R$ · Frais acceptés
          {{ fmt(receipt.order.fee) }} R$ · Demande du {{ stamp(receipt.at) }}</small
        >
        <a target="_blank" rel="noopener" :href="hub">Vérifier dans le Creator Hub <ArrowUpRight /></a>
        <button class="primary" @click="dismiss">Fermer</button>
      </template>
      <template v-else-if="order">
        <div class="row">
          <img v-if="estimate?.listing.image" :src="estimate.listing.image" class="product" alt="" />
          <div>
            <h3>{{ order.name }}</h3>
            <small>ID {{ order.id }} · Non limité</small>
          </div>
        </div>
        <p v-if="order.description" class="copy">{{ order.description }}</p>
        <dl class="facts">
          <dt>Compte payeur</dt>
          <dd>@{{ order.username }} · {{ order.payer }}</dd>
          <dt>Mise en vente</dt>
          <dd>
            {{ dateLabel(order.start) }}<br v-if="order.start" /><small v-if="order.start">{{ zone }}</small>
          </dd>
          <dt>Prix minimum</dt>
          <dd>{{ fmt(order.price) }} R$</dd>
          <dt>Prix régionaux</dt>
          <dd>{{ order.regional ? 'Activés' : 'Désactivés' }}</dd>
          <dt>Distribution</dt>
          <dd>Marketplace et toutes les expériences</dd>
          <dt>Frais de publication</dt>
          <dd class="cost">{{ fmt(order.fee) }} R$</dd>
        </dl>
        <p class="note">
          La demande part maintenant, y compris pour une vente programmée. Roblox peut prélever les frais dès
          la confirmation. Récapitulatif valable jusqu’à {{ stamp(order.expires) }}.
        </p>
        <label class="row"
          ><input type="checkbox" v-model="confirmed" /> J’autorise la publication et les frais de
          {{ fmt(order.fee) }} Robux pour ce groupe.</label
        >
        <label
          >Code propriétaire Rayro<input
            v-model.trim="access"
            type="password"
            autocomplete="off"
            placeholder="Code privé Rayro uniquement"
        /></label>
        <div class="row">
          <button
            :disabled="busy"
            @click="
              () => {
                order = undefined
                access = ''
                confirmed = false
              }
            "
          >
            Modifier
          </button>
          <button :disabled="!confirmed || !access || busy" class="primary grow" @click="publish">
            <LoaderCircle v-if="busy" class="spin" /><LockKeyhole v-else />Publier · {{ fmt(order.fee) }} R$
            de frais
          </button>
        </div>
      </template>
      <template v-else-if="estimate">
        <div class="row">
          <img v-if="estimate.listing.image" class="product" :src="estimate.listing.image" alt="" />
          <div>
            <b>{{ estimate.listing.name }}</b><small
              >{{ estimate.listing.status }} · {{ estimate.listing.id }}</small
            >
          </div>
        </div>
        <label>Nom du masque<input v-model="name" maxlength="50" /></label>
        <label>Description<textarea v-model="description" rows="2" maxlength="1000" /></label>
        <label
          >Compte payeur Roblox<input v-model.trim="payer" placeholder="ID ou lien de ton profil utilisateur"
        /></label>
        <label
          >Prix minimum en Robux<input type="number" step="1" :min="estimate.floor" v-model.number="price"
        /></label>
        <small>Plancher actuel de {{ fmt(estimate.floor) }} R$. Roblox peut l’ajuster.</small>
        <label class="row"><input type="checkbox" v-model="regional" />Activer les prix régionaux</label>
        <div class="tabs row">
          <button :class="{ active: !later }" @click="later = false"><Send /> Maintenant</button
          ><button :class="{ active: later }" @click="later = true"><Clock /> Programmer</button>
        </div>
        <label v-if="later"
          >Date et heure · {{ zone
          }}<input
            type="datetime-local"
            v-model="date"
            :min="dtLocal(Date.now() + 120000)"
            :max="dtLocal(Date.now() + 30 * 86400000)"
        /></label>
        <div class="note">
          <CircleAlert /> Frais annoncés par Roblox pour cet accessoire non limité ·
          <b>{{ fmt(estimate.fee) }} Robux</b>. L’étape suivante vérifie le total avant tout paiement.
        </div>
        <div class="row">
          <button @click="reset" :disabled="busy">Retour</button
          ><button
            class="primary grow"
            :disabled="busy || !name || !payer || !price || price < estimate.floor"
            @click="review"
          >
            <LoaderCircle v-if="busy" class="spin" /><ShieldCheck v-else />Vérifier le total
          </button>
        </div>
      </template>
      <template v-else-if="!group.keys.market">
        <div class="stack tight">
          <h3>Programmer dans Roblox</h3>
          <p>
            Pour un accessoire déjà soumis dans Studio. Le Creator Hub permet de choisir le prix et la date
            depuis ton téléphone.
          </p>
        </div>
        <label v-if="publicMasks.length"
          >Masques de {{ group.groupName }}
          <select
            aria-label="Masque du catalogue"
            :value="publicMask?.id || ''"
            @change="id = ($event.target as HTMLSelectElement).value"
          >
            <option value="">Tous les masques</option>
            <option v-for="m in publicMasks" :value="m.id" :key="m.id">{{ m.name }} · {{ m.id }}</option>
          </select>
        </label>
        <label
          >Ou colle un lien ou un ID
          <input
            v-model.trim="id"
            placeholder="Lien ou ID de l’accessoire"
            aria-label="Lien ou ID de l’accessoire"
          />
        </label>
        <small v-if="id && !selected" class="warn"
          >Indique un ID valide ou un lien du catalogue Roblox.</small
        >
        <div class="row" v-if="selected">
          <img v-if="publicMask?.image" class="thumb" :src="publicMask.image" alt="" />
          <div class="grow">
            <b>{{
              publicMask?.name || (job?.marketId === selected ? job.name : 'Accessoire ' + selected)
            }}</b>
            <small v-if="publicMask?.price != null">Prix au catalogue · {{ fmt(publicMask.price) }} R$</small>
          </div>
        </div>
        <a v-if="selected" class="btn primary" target="_blank" rel="noopener noreferrer" :href="hub"
          >Gérer cet objet sur Roblox <ArrowUpRight
        /></a>
        <a v-else class="btn primary" target="_blank" rel="noopener noreferrer" :href="avatarHub"
          >Mes objets sur Roblox <ArrowUpRight
        /></a>
        <small
          >Vérifie le créateur {{ group.groupName }}. Dans <b>Manage Item</b>, choisis
          <b>Schedule Sale</b> sous <b>On Sale</b>, jusqu’à 30 jours à l’avance. La première publication peut
          entraîner des frais. Seul Roblox les confirme.</small
        >
        <button
          @click="
            () => {
              dismiss()
              showProfile = true
            }
          "
        >
          <LockKeyhole />Configurer la clé facultative
        </button>
      </template>
      <template v-else>
        <button class="row between" @click="emit('schedule')" :disabled="busy">
          <CalendarClock />Programmer un article déjà publié<ArrowUpRight />
        </button>
        <div class="row between">
          <h3>Première mise en vente</h3>
          <button title="Actualiser les fiches" class="icon" @click="load(true)" :disabled="loading || busy">
            <RefreshCw :class="{ spin: loading }" />
          </button>
        </div>
        <p class="note">
          Pour un masque soumis dans Studio et approuvé par Roblox. Vérifie ici le prix et les frais avant de
          choisir la date.
        </p>

        <div class="row">
          <input
            class="grow"
            v-model.trim="id"
            :disabled="busy"
            placeholder="Lien ou ID de l’accessoire"
            aria-label="Lien ou ID de l’accessoire"
          /><button class="primary" :disabled="!selected || busy" @click="inspect()">
            <LoaderCircle v-if="busy" class="spin" /><Store v-else />Vérifier
          </button>
        </div>
        <small v-if="loading">Lecture des créations du groupe…</small>
        <p v-if="listError" class="warn">{{ listError }}</p>
        <div v-if="listings.length" class="list">
          <button
            v-for="item in listings"
            :key="item.id"
            class="row"
            :disabled="busy || !item.canRelease"
            @click="inspect(item)"
          >
            <img v-if="item.image" class="thumb" :src="item.image" alt="" /><span class="grow">{{
              item.name
            }}</span
            ><span class="tag" :class="{ good: item.canRelease }">{{ item.status }}</span>
          </button>
        </div>
        <a target="_blank" rel="noopener" :href="hub">Ouvrir le Creator Hub <ArrowUpRight /></a>
      </template>
      <p v-if="err" role="alert" class="warn">{{ err }}</p>
    </div>
  </Modal>
</template>
<style scoped>
.market select {
  appearance: none;
  -webkit-appearance: none;
  min-height: 44px;
  padding-right: 29px;
  background-image:
    linear-gradient(45deg, transparent 50%, #55596b 50%),
    linear-gradient(135deg, #55596b 50%, transparent 50%);
  background-position:
    calc(100% - 14px) 52%,
    calc(100% - 10px) 52%;
  background-size: 4px 4px;
  background-repeat: no-repeat;
  min-width: 0;
  width: 100%;
  max-width: 100%;
}
.market {
  overflow-wrap: anywhere;
  gap: 14px;
}
.product {
  width: 72px;
  height: 72px;
  object-fit: contain;
  background: var(--bg);
  border-radius: 12px;
}
.facts {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  align-items: center;
  font-size: 13px;
  margin: 0;
  gap: 12px;
}
.facts dt {
  color: var(--muted);
}
.facts dd {
  margin: 0;
  text-align: right;
  font-weight: 650;
}
.cost {
  color: var(--purple);
  font-size: 19px;
}
.copy {
  white-space: pre-line;
  font-size: 13px;
  max-height: 107px;
  overflow: auto;
}
.list {
  display: grid;
  gap: 5px;
  max-height: 300px;
  overflow: auto;
}
.list button {
  width: 100%;
  text-align: left;
  padding: 7px;
  min-height: 44px;
}
.list button:disabled {
  opacity: 0.79;
}
.market .tabs button {
  flex: 1;
}
.market a {
  font-size: 13px;
}
</style>
