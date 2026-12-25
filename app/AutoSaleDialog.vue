<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue'
import { ArrowUpRight, LoaderCircle, ShieldCheck } from '@lucide/vue'
import { type Profile, robloxId } from '../shared/model'
import type { AutoSale } from '../shared/release'
import { api, stamp } from './state'
import Modal from './Modal.vue'

const props = defineProps<{ profile: Profile; rule: AutoSale | null }>()
const emit = defineEmits<{ close: []; saved: [rule: AutoSale | null, profile?: Profile] }>()
const marketKey = ref(''),
  ownerCode = ref(''),
  payer = ref('')
const price = ref<number | ''>(''),
  maxFee = ref<number | ''>(''),
  count = ref<number | ''>(1)
const regional = ref(true),
  confirm = ref(false),
  busy = ref(false),
  error = ref('')
const suggestion = ref<{ owner: { id: string; username: string } | null; price: number | null }>()
const changed = ref(false)
onMounted(async () => {
  if (props.rule) return
  try {
    const data = await api<NonNullable<typeof suggestion.value>>(
      'auto-sale?suggestions=1',
      undefined,
      props.profile.id,
    )
    if (changed.value || confirm.value || busy.value) return
    suggestion.value = data
    if (!payer.value && data.owner) payer.value = data.owner.id
    if (price.value === '' && data.price) price.value = data.price
  } catch {
    /* Optional public suggestions never block setup. */
  }
})
const user = computed(() => robloxId(payer.value, 'users'))
const total = computed(() => (maxFee.value !== '' && count.value ? maxFee.value * count.value : null))
const cookie = computed(() => /[\s;]|ROBLOSECURITY|WARNING:-|DO-NOT-SHARE/i.test(marketKey.value))
const connected = computed(() => props.profile.keys.market || (marketKey.value.length >= 16 && !cookie.value))
watch(
  [price, count, maxFee, regional, payer, marketKey],
  () => {
    confirm.value = false
    error.value = ''
  },
  { flush: 'sync' },
)
async function run(action: 'preview' | 'enable' | 'disable') {
  if (busy.value) return
  error.value = ''
  busy.value = true
  const p = props.profile
  try {
    if (action !== 'disable' && !connected.value) throw Error('Enter a dedicated Marketplace key.')
    if (action === 'enable' && !user.value) throw Error('Check the paying Roblox account ID.')
    const key = p.keys.market ? undefined : marketKey.value
    if (action === 'preview') {
      const result = await api<{ fee: number }>('auto-sale', { action, marketKey: key }, p.id)
      maxFee.value = result.fee
      return
    }
    const result = await api<{ rule: AutoSale | null; profile?: Profile }>(
      'auto-sale',
      action === 'disable'
        ? { action, id: props.rule?.id }
        : {
            action,
            marketKey: key,
            confirm: confirm.value,
            confirmGroup: p.group,
            expectedVersion: p.settingsVersion ?? 1,
            payer: user.value,
            price: price.value,
            maxFee: maxFee.value,
            regional: regional.value,
            count: count.value,
            ownerCode: ownerCode.value,
          },
      p.id,
    )
    marketKey.value = ''
    emit('saved', result.rule, result.profile)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
    if (action !== 'preview') ownerCode.value = ''
  }
}
</script>
<template>
  <Modal title="Auto-sale" @close="!busy && emit('close')">
    <div class="stack auto-dialog">
      <div class="row">
        <img v-if="profile.icon" class="thumb" :src="profile.icon" alt="" />
        <div class="grow">
          <b>{{ profile.groupName }}</b><small>Face accessories · UGC template</small>
        </div>
        <span class="tag" :class="rule?.remaining ? 'good' : 'gray'">{{
          rule?.remaining ? 'Active' : rule ? 'Limit reached' : 'Off'
        }}</span>
      </div>
      <template v-if="rule">
        <div class="stack tight note">
          <b>{{ rule.remaining }} of {{ rule.count }} masks left on this device</b>
          <span>{{ rule.price }} R$ each · Regional pricing {{ rule.regional ? 'on' : 'off' }}</span>
          <span>Publishing fee up to {{ rule.maxFee }} R$ per mask · @{{ rule.username }}</span>
          <span>Expires {{ stamp(rule.until) }}</span>
        </div>
        <p>
          Turning this off stops all pending auto-sales for this rule. Preparations continue. Requests already
          sent to Roblox cannot be recalled here.
        </p>
        <button type="button" class="danger" :disabled="busy" @click="run('disable')">
          Turn off auto-sale
        </button>
      </template>
      <form
        class="stack"
        v-else
        @submit.prevent="run('enable')"
        @input="changed = true"
        autocomplete="off"
        :inert="busy"
      >
        <p>
          Set the price once on this device. Confirm each new accessory in Studio. Rayro checks the listing
          and requests the sale after approval, even with your devices off.
        </p>
        <div v-if="!profile.keys.market" class="stack tight key">
          <div class="row between wraprow">
            <b>Marketplace access</b>
            <a
              href="https://create.roblox.com/dashboard/credentials"
              target="_blank"
              rel="noopener noreferrer"
              >Create key <ArrowUpRight
            /></a>
          </div>
          <small
            >Use a separate Open Cloud key for {{ profile.groupName }} with <b>marketplace.item:read</b> and
            <b>marketplace.item:publish</b>. Rayro encrypts it when you enable auto-sale.</small
          >
          <input
            v-model.trim="marketKey"
            type="password"
            maxlength="10000"
            autocomplete="new-password"
            aria-label="Marketplace key"
            placeholder="Open Cloud key"
            required
          />
          <small v-if="cookie" class="warn"
            >Never paste your Roblox session cookie. Use an Open Cloud key.</small
          >
        </div>
        <label
          >Paying Roblox user ID<input v-model.trim="payer" placeholder="User ID or profile link" required
        /></label>
        <small v-if="suggestion?.owner && user === suggestion.owner.id" class="suggestion"
          >Suggested group owner · @{{ suggestion.owner.username }}. Check the account before enabling.</small
        >
        <div class="pair">
          <label
            >Price (R$)<input
              type="number"
              inputmode="numeric"
              min="1"
              step="1"
              v-model.number="price"
              placeholder="Per mask"
              required
          /></label>
          <label
            >Masks<input
              type="number"
              min="1"
              max="30"
              step="1"
              inputmode="numeric"
              v-model.number="count"
              required
          /></label>
        </div>
        <small v-if="suggestion?.price && price === suggestion.price" class="suggestion"
          >Suggested price from this group’s face accessories.</small
        >
        <div class="row wraprow fee">
          <label class="grow"
            >Max publishing fee (R$)<input
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              v-model.number="maxFee"
              placeholder="Per mask"
              required
          /></label>
          <button type="button" :disabled="busy || !connected" @click="run('preview')">
            Use current fee
          </button>
        </div>
        <label class="row"><input type="checkbox" v-model="regional" />Regional pricing</label>
        <div class="stack tight note">
          <b>Up to {{ total ?? '—' }} R$ in publishing fees</b>
          <small
            >Non-limited items on Marketplace and in all experiences. The separate Studio upload fee is
            excluded. Each queued mask uses one slot. Authorization ends after 30 days at most, at sign-out or
            if profile settings change.</small
          >
          <label class="row"
            ><input type="checkbox" required v-model="confirm" />I authorize {{ count || '—' }} masks at
            {{ price || '—' }} R$ each with fees up to {{ maxFee === '' ? '—' : maxFee }} R$ each from user
            {{ user || '—' }}.</label
          >
        </div>
        <label
          >Rayro owner code<input v-model="ownerCode" type="password" autocomplete="off" required
        /></label>
        <button
          class="primary"
          type="submit"
          :disabled="busy || !confirm || !connected || !ownerCode || !user"
        >
          <LoaderCircle v-if="busy" class="spin" /><ShieldCheck v-else /> Enable auto-sale
        </button>
      </form>
      <div class="warn" role="alert" v-if="error">{{ error }}</div>
    </div>
  </Modal>
</template>
<style scoped>
.auto-dialog {
  font-size: 14px;
  line-height: 1.45;
}
.auto-dialog p {
  font-size: 14px;
  line-height: 1.5;
  color: var(--muted);
}
.auto-dialog small {
  display: block;
  line-height: 1.55;
}
.suggestion {
  margin-top: -10px;
  color: var(--muted);
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.fee {
  align-items: end;
}
.fee label {
  min-width: 135px;
}
.fee button {
  font-size: 13px;
}
.key {
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 12px;
  overflow-wrap: anywhere;
}
.key a {
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.key a svg {
  width: 15px;
}
</style>
