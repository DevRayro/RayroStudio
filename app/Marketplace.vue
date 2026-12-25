<script setup lang="ts">
import ScheduleField from './ScheduleField.vue'
import { deviceZone, localInput, offsetText, occurrences } from '../shared/time'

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
import { api, profile, configureKey, stamp, fmt, loadCatalog, catalog } from './state'
import { avatarHub, manageAvatar } from './creator'
import { robloxId, type Job } from '../shared/model'
import type { Listing, Order, Estimate, Receipt } from '../shared/market'
import Modal from './Modal.vue'
import { appointment } from '../shared/batches'

const props = defineProps<{ job?: Job }>()
const emit = defineEmits<{ close: []; schedule: [] }>()
const group = profile.value
const zone = ref(group.timeZone || deviceZone()),
  second = ref(false)
const id = ref(props.job?.marketId || ''),
  payer = ref(''),
  name = ref(''),
  description = ref('')
const price = ref<number | ''>(''),
  regional = ref(true),
  later = ref(false),
  date = ref(localInput(Date.now() + 3600_000, zone.value))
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

const state = computed(() => receipt.value?.state)
const dateLabel = (at: number | null) =>
  at === null
    ? 'From publication'
    : new Date(at).toLocaleString('en-GB', { timeZone: zone.value, dateStyle: 'long', timeStyle: 'short' }) +
      ' · ' +
      offsetText(at, zone.value)
const dismiss = () => {
  if (!busy.value) {
    access.value = ''
    emit('close')
  }
}
const defaultLabel = computed(() =>
  receipt.value
    ? 'Follow-up to publication'
    : order.value
      ? 'Confirm publication'
      : estimate.value
        ? 'Configure Sale'
        : 'Publish for sale',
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
    const intent = props.job?.marketId === selected.value ? props.job.sale : undefined
    price.value = intent?.price ?? res.estimate.floor
    if (intent) {
      regional.value = intent.regional
      payer.value = intent.authorization?.payer || ''
      later.value = intent.start !== null
      if (intent.start !== null) {
        date.value = localInput(intent.start, zone.value)
        second.value = occurrences(date.value, zone.value)[1] === intent.start
      }
    }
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
    if (!selected.value) throw Error('Enter a face accessory link or ID.')
    await request({ action: 'estimate' })
  })
}
function review() {
  return run(async () => {
    const user = robloxId(payer.value, 'users')
    if (!user) throw Error('Enter the Roblox account that will pay the fees.')
    if (!name.value.trim()) throw Error('Add a name.')
    if (later.value && !(appointment(date.value, zone.value, second.value) > Date.now() + 60000))
      throw Error('Choose a future date.')
    await request({
      action: 'quote',
      payer: user,
      name: name.value,
      description: description.value,
      price: price.value,
      regional: regional.value,
      start: later.value ? appointment(date.value, zone.value, second.value) : null,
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
          <ShieldCheck /> Publication accepted by Roblox. {{ dateLabel(receipt.order.start) }}.
        </div>
        <div v-else-if="state === 'pending'" class="note">
          Roblox is processing your publication. Check Creator Hub before resubmitting.
        </div>
        <div v-else-if="state === 'refused'" class="warn">
          Roblox declined the request. Check permissions, moderation and funds before requesting a new quote.
        </div>
        <div v-else class="warn">
          Roblox's response is unconfirmed. To prevent a duplicate charge, Rayro has blocked further requests.
          Check the state in the Creator Hub.
        </div>
        <small
          >Listing {{ receipt.order.id }} · Sale price {{ fmt(receipt.order.price) }} R$ · Fees accepted
          {{ fmt(receipt.order.fee) }} R$ · Request for {{ stamp(receipt.at) }}</small
        >
        <a target="_blank" rel="noopener" :href="hub">Check in Creator Hub <ArrowUpRight /></a>
        <button class="primary" @click="dismiss">Close</button>
      </template>
      <template v-else-if="order">
        <div class="row">
          <img v-if="estimate?.listing.image" :src="estimate.listing.image" class="product" alt="" />
          <div>
            <h3>{{ order.name }}</h3>
            <small>ID {{ order.id }} · Non-limited</small>
          </div>
        </div>
        <p v-if="order.description" class="copy">{{ order.description }}</p>
        <dl class="facts">
          <dt>Paying account</dt>
          <dd>@{{ order.username }} · {{ order.payer }}</dd>
          <dt>Publish for sale</dt>
          <dd>
            {{ dateLabel(order.start) }}<br v-if="order.start" /><small v-if="order.start">{{ zone }}</small>
          </dd>
          <dt>Sale price</dt>
          <dd>{{ fmt(order.price) }} R$</dd>
          <dt>Regional prices</dt>
          <dd>{{ order.regional ? 'Enabled' : 'Deactivated' }}</dd>
          <dt>Distribution</dt>
          <dd>Marketplace and all experiences</dd>
          <dt>Publication fees</dt>
          <dd class="cost">{{ fmt(order.fee) }} R$</dd>
        </dl>
        <p class="note">
          Confirming sends the request to Roblox now. Roblox may charge the fee immediately, even for a
          scheduled sale. This quote expires at {{ stamp(order.expires) }}.
        </p>
        <label class="row"
          ><input type="checkbox" v-model="confirmed" /> I authorize publication and a fee of
          {{ fmt(order.fee) }} Robux for this group.</label
        >
        <label
          >Rayro owner code<input
            v-model.trim="access"
            type="password"
            autocomplete="off"
            placeholder="Private Rayro code only"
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
            Edit
          </button>
          <button :disabled="!confirmed || !access || busy" class="primary grow" @click="publish">
            <LoaderCircle v-if="busy" class="spin" /><LockKeyhole v-else />Publish · {{ fmt(order.fee) }} R$
            fee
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
        <label>Mask name<input v-model="name" maxlength="50" /></label>
        <label>Description<textarea v-model="description" rows="2" maxlength="1000" /></label>
        <label
          >Paying Roblox account<input v-model.trim="payer" placeholder="ID or link to your user profile"
        /></label>
        <label
          >Sale price in Robux<input type="number" step="1" :min="estimate.floor" v-model.number="price"
        /></label>
        <small>Current floor of {{ fmt(estimate.floor) }} R$. Roblox can adjust it.</small>
        <label class="row"><input type="checkbox" v-model="regional" />Activate regional prices</label>
        <div class="tabs row">
          <button :class="{ active: !later }" @click="later = false"><Send /> Now</button
          ><button :class="{ active: later }" @click="later = true"><Clock /> Schedule</button>
        </div>
        <ScheduleField
          v-if="later"
          v-model="date"
          v-model:zone="zone"
          v-model:second="second"
          :max-days="30"
          :disabled="busy"
          :preferred="group.timeZone"
        />
        <div class="note">
          <CircleAlert /> Roblox publishing fee for this non-limited accessory ·
          <b>{{ fmt(estimate.fee) }} Robux</b>. Review the total before paying.
        </div>
        <div class="row">
          <button @click="reset" :disabled="busy">Back</button
          ><button
            class="primary grow"
            :disabled="busy || !name || !payer || !price || price < estimate.floor"
            @click="review"
          >
            <LoaderCircle v-if="busy" class="spin" /><ShieldCheck v-else />Check the total
          </button>
        </div>
      </template>
      <template v-else-if="!group.keys.market">
        <div v-if="job?.sale && job.marketId === selected" class="note">
          Target sale · {{ job.sale.start === null ? 'After approval' : dateLabel(job.sale.start) }} ·
          {{ job.sale.price }} R$ · regional pricing
          {{ job.sale.regional ? 'on' : 'off' }}
        </div>
        <div class="stack tight">
          <h3>Schedule on Roblox</h3>
          <p>
            For an accessory already submitted in Studio. The Creator Hub allows you to choose the price and
            date from your phone.
          </p>
        </div>
        <label v-if="publicMasks.length"
          >Masks of {{ group.groupName }}
          <select
            aria-label="Catalogue mask"
            :value="publicMask?.id || ''"
            @change="id = ($event.target as HTMLSelectElement).value"
          >
            <option value="">All masks</option>
            <option v-for="m in publicMasks" :value="m.id" :key="m.id">{{ m.name }} · {{ m.id }}</option>
          </select>
        </label>
        <label
          >Or add a link or ID
          <input v-model.trim="id" placeholder="Link or accessory ID" aria-label="Link or accessory ID" />
        </label>
        <small v-if="id && !selected" class="warn">Enter a valid ID or Roblox catalog link.</small>
        <div class="row" v-if="selected">
          <img v-if="publicMask?.image" class="thumb" :src="publicMask.image" alt="" />
          <div class="grow">
            <b>{{ publicMask?.name || (job?.marketId === selected ? job.name : 'Accessory ' + selected) }}</b>
            <small v-if="publicMask?.price != null">Catalogue price · {{ fmt(publicMask.price) }} R$</small>
          </div>
        </div>
        <a v-if="selected" class="btn primary" target="_blank" rel="noopener noreferrer" :href="hub"
          >Manage this item on Roblox <ArrowUpRight
        /></a>
        <a v-else class="btn primary" target="_blank" rel="noopener noreferrer" :href="avatarHub"
          >My avatar items on Roblox <ArrowUpRight
        /></a>
        <small
          >Check the creator {{ group.groupName }}. In <b>Manage Item</b>, select <b>Schedule Sale</b> under
          <b>On Sale</b>, up to 30 days in advance. The first publication may involve costs. Only Roblox
          confirms them.</small
        >
        <button
          @click="
            () => {
              dismiss()
              configureKey('market')
            }
          "
        >
          <LockKeyhole />Configure optional key
        </button>
      </template>
      <template v-else>
        <button class="row between" @click="emit('schedule')" :disabled="busy">
          <CalendarClock />Schedule a published item<ArrowUpRight />
        </button>
        <div class="row between">
          <h3>First publication</h3>
          <button title="Updating the cards" class="icon" @click="load(true)" :disabled="loading || busy">
            <RefreshCw :class="{ spin: loading }" />
          </button>
        </div>
        <p class="note">
          For a mask submitted in Studio and approved by Roblox. Review the price and fees before choosing the
          date.
        </p>

        <div class="row">
          <input
            class="grow"
            v-model.trim="id"
            :disabled="busy"
            placeholder="Link or accessory ID"
            aria-label="Link or accessory ID"
          /><button class="primary" :disabled="!selected || busy" @click="inspect()">
            <LoaderCircle v-if="busy" class="spin" /><Store v-else />Check
          </button>
        </div>
        <small v-if="loading">Loading group items…</small>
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
        <a target="_blank" rel="noopener" :href="hub">Open Creator Hub <ArrowUpRight /></a>
      </template>
      <p v-if="err" role="alert" class="warn">{{ err }}</p>
    </div>
  </Modal>
</template>
<style scoped>
.market select {
  min-height: 44px;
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
