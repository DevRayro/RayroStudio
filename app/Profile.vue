<script setup lang="ts">
import { ref, shallowRef, computed, watch, nextTick, reactive, onBeforeUnmount, onMounted } from 'vue'
import {
  Plus,
  Check,
  LockKeyhole,
  LogOut,
  ArrowUpRight,
  Trash2,
  Undo2,
  UsersRound,
  ChevronDown,
  Settings2,
  RefreshCw,
  LoaderCircle,
} from '@lucide/vue'
import { robloxId, isId, PLACE, UNIVERSE, type Inspection, type Profile } from '../shared/model'
import AccessoryFile from './AccessoryFile.vue'
import { api, profile, profiles, activate, notify, fmt, showProfile, openCredential } from './state'
import Modal from './Modal.vue'
import Pair from './Pair.vue'
import Alerts from './Alerts.vue'
import PrivateSpace from './PrivateSpace.vue'
import ZonePicker from './ZonePicker.vue'
const emit = defineEmits<{ close: [] }>()
const blank = () => ({
  id: '',
  group: '',
  groupName: '',
  members: 0,
  icon: '',
  place: PLACE,
  universe: UNIVERSE,
  name: '',
  syncAuto: false,
  timeZone: '',
  keys: { assets: false, catalog: false, place: false, mesh: false, market: false, sales: false },
})
const fields = [
  {
    key: 'assets',
    label: 'Textures PNG du groupe',
    hint: 'Réserve une clé asset:write au groupe choisi. Roblox accorde des droits sur ses assets. Rayro utilise cette clé uniquement pour créer de nouvelles textures PNG et suivre leur envoi.',
  },
  {
    key: 'place',
    label: 'Place UGC',
    hint: 'Clé utilisateur limitée à l’univers UGC. Droits universe.place:read, universe.place.luau-execution-session:read et :write. Pour sauvegarder, active les sauvegardes par API, accorde les droits de sauvegarde et ferme Team Create.',
  },
  {
    key: 'catalog',
    label: 'Objets 3D protégés',
    hint: 'Facultatif. Les objets publics et la bibliothèque fonctionnent sans clé. Si Roblox restreint la lecture, utilise une clé distincte avec thumbnail:read ou legacy-asset:manage selon le fichier.',
  },
  {
    key: 'mesh',
    label: 'Nouveaux maillages 3D',
    hint: 'Facultatif. Uniquement pour envoyer un nouveau fichier OBJ ou GLB. Utilise une clé distincte avec les droits Luau de la place et la création d’assets du groupe. Le masque habituel et les ID de maillage existants fonctionnent sans cette clé.',
  },
  {
    key: 'market',
    label: 'Marketplace',
    hint: 'marketplace.item:read pour les créations et les frais. :write pour reprogrammer un article déjà publié. :publish uniquement si tu souhaites autoriser la première mise en vente, qui peut coûter des Robux.',
  },
] as const
const secrets = reactive<Record<string, string | null>>({})
const form = ref({ ...blank(), ...profile.value })
const inspected = ref<Inspection>()
const busy = ref(false),
  err = ref(''),
  result = ref('')
type Role = (typeof fields)[number]['key']
type Section = 'group' | 'access' | 'devices'
type Lookup = Pick<Profile, 'id' | 'icon' | 'groupName' | 'members'>
const sections = [
  { id: 'group', title: 'Groupe' },
  { id: 'access', title: 'Roblox' },
  { id: 'devices', title: 'Appareils' },
] as const
const section = ref<Section>(openCredential.value && openCredential.value !== 'sales' ? 'access' : 'group')
const open = ref<Role | undefined>(openCredential.value === 'sales' ? undefined : openCredential.value)
const others = ref<'each' | 'all' | ''>('')
const pendingGroup = ref<string>()
const conflict = ref(false)
const requested = computed(() => robloxId(form.value.group, 'groups|communities'))
const candidate = shallowRef<Lookup>()
const existingGroup = computed(() => profiles.value.find((p) => p.group === requested.value))
const selected = computed(() => profiles.value.find((p) => p.id === form.value.id))
const preview = computed(() => selected.value || existingGroup.value || candidate.value)
const previewProblem = ref(''),
  checking = ref(false)
const retryLookup = ref(0)
const tabRoot = ref<HTMLElement>()
onMounted(() => {
  if (openCredential.value)
    void nextTick(() => {
      tabRoot.value
        ?.querySelector(openCredential.value === 'sales' ? '.sales-settings' : '.expanded')
        ?.scrollIntoView({ block: 'center' })
    })
})
const changedKey = computed(() => fields.filter((f) => !!secrets[f.key] || secrets[f.key] === null))
const changed = computed(() => {
  const p = selected.value
  if (changedKey.value.length) return true
  if (!p)
    return !!(
      form.value.name ||
      form.value.group ||
      form.value.timeZone ||
      form.value.place !== PLACE ||
      form.value.universe !== UNIVERSE
    )
  return (
    form.value.name !== p.name ||
    form.value.place !== p.place ||
    form.value.universe !== p.universe ||
    (form.value.timeZone || '') !== (p.timeZone || '') ||
    !!form.value.syncAuto !== !!p.syncAuto
  )
})
function top() {
  void nextTick(() => {
    const dialog = tabRoot.value?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  })
}
function selectSection(target: Section) {
  if (busy.value) return
  if (section.value === 'devices') err.value = ''
  section.value = target
  others.value = ''
  top()
}
watch([requested, () => form.value.id, retryLookup], ([id, active], _, cancel) => {
  checking.value = false
  previewProblem.value = ''
  candidate.value = undefined
  if (active || !id || existingGroup.value) return
  checking.value = true
  let alive = true
  const timer = window.setTimeout(async () => {
    try {
      const match = await api<Lookup>('profile-preview?group=' + id)
      if (alive && match.id === id) candidate.value = match
    } catch (e) {
      if (alive) previewProblem.value = (e as Error).message
    } finally {
      if (alive) checking.value = false
    }
  }, 420)
  cancel(() => {
    alive = false
    clearTimeout(timer)
  })
})
function choose(p?: Profile, force = false) {
  if (busy.value) return
  if (!force && form.value.id === (p?.id || '')) return
  if (
    !force &&
    changed.value &&
    !(
      existingGroup.value === p &&
      !form.value.id &&
      !form.value.name &&
      !form.value.timeZone &&
      !changedKey.value.length &&
      form.value.place === PLACE &&
      form.value.universe === UNIVERSE
    )
  ) {
    pendingGroup.value = p?.id || ''
    return
  }
  pendingGroup.value = undefined
  inspected.value = undefined
  conflict.value = false
  form.value = { ...blank(), ...p }
  for (const f of fields) secrets[f.key] = ''
  err.value = result.value = ''
  open.value = undefined
  selectSection('group')
}
function goTo(p: Profile) {
  activate(p.id)
  emit('close')
}
function remember(saved: Profile) {
  const existing = profiles.value.find((x) => x.id === saved.id)
  if (existing) Object.assign(existing, saved)
  profiles.value = [existing || saved, ...profiles.value.filter((y) => y.id !== saved.id)]
}
async function reload() {
  if (busy.value) return
  busy.value = true
  try {
    const s = await api<{ profiles: Profile[] }>('session')
    const latest = s.profiles.find((p) => p.id === requested.value)
    if (!latest) throw Error('Ce profil est introuvable.')
    remember(latest)
    busy.value = false
    choose(latest, true)
    notify('Profil actualisé.')
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function submit() {
  if (busy.value || section.value === 'devices' || pendingGroup.value !== undefined || conflict.value) return
  busy.value = true
  err.value = ''
  try {
    const group = requested.value
    if (!group) throw Error('Indique l’ID ou le lien du groupe Roblox.')
    if (!form.value.id && existingGroup.value)
      throw Error('Ce groupe possède déjà un profil. Ouvre-le dans la liste.')
    const { name, universe, place, syncAuto } = form.value
    if (!isId(place) || !isId(universe)) {
      section.value = 'access'
      throw Error('Vérifie les identifiants de la place et de l’univers.')
    }
    const saved = await api<Profile>('profile', {
      group,
      name,
      universe,
      place,
      syncAuto,
      timeZone: form.value.timeZone,
      expectedVersion: form.value.id ? (form.value.settingsVersion ?? 1) : 0,
      credentials: { ...secrets },
    })
    remember(saved)
    activate(saved.id)
    notify('Profil ' + saved.name + ' enregistré.')
    showProfile.value = false
  } catch (e) {
    conflict.value =
      (e as { status?: number }).status === 409 && (e as Error).message.startsWith('Les réglages du groupe')
    err.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
let stop = false
onBeforeUnmount(() => {
  stop = true
})
async function verify() {
  inspected.value = undefined
  busy.value = true
  err.value = result.value = ''
  const id = form.value.id
  try {
    let res = await api('verify', { inspect: true }, id)
    const start = Date.now()
    while (res.pending && !stop && id === form.value.id) {
      result.value = 'Lecture de la version ' + res.version + ' · Test sur une copie temporaire…'
      if (Date.now() - start > 180000)
        throw Error('Le test prend plus de trois minutes. Relance le diagnostic.')
      await new Promise((resolve) => setTimeout(resolve, 3500))
      if (stop || id !== form.value.id) return
      res = await api('verify', undefined, id)
    }
    if (!stop && id === form.value.id) {
      inspected.value = res.inspection
      result.value =
        'Version ' +
        res.version +
        ' · modèle, caméra et archivage vérifiés sur une copie. ' +
        res.archiveCount +
        ' masques dans old. Prochain Z = ' +
        res.nextZ.toFixed(2) +
        '. Aucune sauvegarde.'
    }
  } catch (e) {
    if (id === form.value.id) {
      result.value = ''
      err.value = (e as Error).message
    }
  } finally {
    busy.value = false
  }
}
async function logout() {
  if (!others.value || busy.value) return
  busy.value = true
  try {
    await api(others.value === 'all' ? 'logout?all' : 'logout', {})
    location.reload()
  } catch (e) {
    err.value = (e as Error).message
    busy.value = false
  }
}
</script>
<template>
  <Modal title="Profils et accès" @close="emit('close')">
    <div class="stack panel" ref="tabRoot">
      <div role="group" class="tabs profiles-tabs" aria-label="Réglages">
        <button
          type="button"
          v-for="tab in sections"
          :key="tab.id"
          :class="{ active: section === tab.id }"
          :aria-pressed="section === tab.id"
          :disabled="busy"
          @click="selectSection(tab.id)"
        >
          {{ tab.title }}
        </button>
      </div>
      <template v-if="section === 'devices'">
        <Pair />
        <section class="close-account stack tight">
          <h3>Déconnexion</h3>
          <div class="row wraprow" v-if="!others">
            <button type="button" @click="others = 'each'"><LogOut />Cet appareil</button>
            <button type="button" class="ghost danger" @click="others = 'all'">
              Fermer toutes les sessions
            </button>
          </div>
          <div class="warn stack tight" v-else>
            <b>{{ others === 'all' ? 'Fermer toutes les sessions' : 'Déconnecter cet appareil' }}</b>
            <span
              >Les copies locales des sessions fermées ne seront plus accessibles. Les préparations
              programmées et les vidéos en cours continueront sur le serveur.</span
            >
            <div class="row wraprow">
              <button :disabled="busy" @click="others = ''">Annuler</button>
              <button class="danger" :disabled="busy" @click="logout">Confirmer la déconnexion</button>
            </div>
          </div>
        </section>
        <div v-if="err" role="alert" class="warn">{{ err }}</div>
      </template>
      <template v-else>
        <div class="pills row" v-if="section === 'group' && (profiles.length > 1 || !selected)">
          <button
            type="button"
            v-for="p in profiles"
            :key="p.id"
            :disabled="busy"
            :class="{ selected: p.id === form.id }"
            @click="choose(p)"
          >
            <img v-if="p.icon" class="thumb" :src="p.icon" alt="" /><span class="truncate">{{ p.name }}</span>
          </button>
          <button type="button" :class="{ selected: !form.id }" @click="choose()" :disabled="busy">
            <Plus />Nouveau groupe
          </button>
        </div>
        <div class="warn stack tight" v-if="pendingGroup !== undefined">
          <span>Changer de groupe efface les réglages non enregistrés.</span>
          <div class="row wraprow">
            <button @click="pendingGroup = undefined">Annuler</button>
            <button
              class="danger"
              @click="
                choose(
                  profiles.find((p) => p.id === pendingGroup),
                  true,
                )
              "
            >
              Changer sans enregistrer
            </button>
          </div>
        </div>
        <div class="stack config">
          <div class="group-info row" v-if="selected || section === 'access'">
            <img class="thumb" v-if="preview?.icon" :src="preview.icon" alt="" /><UsersRound v-else />
            <div class="grow">
              <strong class="truncate">{{ preview?.groupName || 'Nouveau groupe' }}</strong>
              <small v-if="preview"
                >{{ preview.members ? fmt(preview.members) + ' membres · ' : '' }}{{ preview.id }}</small
              >
              <small v-else>Choisis le groupe avant de créer le profil.</small>
            </div>
            <button
              v-if="selected && selected.id !== profile.id"
              type="button"
              class="primary"
              :disabled="busy || changed"
              @click="goTo(selected)"
            >
              Utiliser
            </button>
            <button
              type="button"
              class="add-group"
              v-else-if="selected && profiles.length === 1 && section === 'group'"
              @click="choose()"
              :disabled="busy"
            >
              <Plus />Nouveau groupe
            </button>
            <span v-else-if="selected" class="tag positive"><Check /> Actif</span>
            <button v-else-if="!requested" type="button" @click="selectSection('group')">Choisir</button>
          </div>
          <template v-if="section === 'group'">
            <template v-if="!form.id">
              <label
                >Groupe Roblox<input
                  v-model.trim="form.group"
                  placeholder="ID ou lien de la communauté"
                  :disabled="busy || !!changedKey.length"
                  autocomplete="off"
                  maxlength="512"
              /></label>
              <small v-if="changedKey.length"
                >Efface les clés saisies dans Roblox pour changer de groupe.</small
              >
              <div v-if="preview" class="row preview-group">
                <img v-if="preview.icon" class="thumb" :src="preview.icon" alt="" />
                <div class="grow">
                  <b class="truncate">{{ preview.groupName }}</b>
                  <small>{{
                    preview.members ? fmt(preview.members) + ' membres' : 'ID ' + preview.id
                  }}</small>
                </div>
                <button v-if="existingGroup" type="button" @click="choose(existingGroup)">
                  Ouvrir ce profil
                </button>
              </div>
              <small v-else-if="checking" class="row" role="status"
                ><LoaderCircle class="spin" />Recherche du groupe…</small
              >
              <small v-else-if="previewProblem" role="alert"
                >{{ previewProblem }}
                <button type="button" class="plain" @click="retryLookup++">Réessayer</button></small
              >
              <small v-else-if="form.group && !requested"
                >Utilise un lien de groupe Roblox ou son numéro.</small
              >
            </template>
            <label
              >Nom du profil<input
                v-model="form.name"
                :placeholder="preview?.groupName || 'Nom du groupe'"
                :disabled="busy"
                maxlength="60"
            /></label>
            <label
              >Fuseau de l’atelier<ZonePicker v-model="form.timeZone" device :disabled="busy" />
              <small>Les préparations déjà enregistrées gardent leur heure de départ.</small>
            </label>
            <div v-if="selected" class="stack tight options">
              <Alerts :key="selected.id" :group="selected" />
              <PrivateSpace
                :key="'storage-' + selected.id"
                :group="selected.id"
                :label="form.groupName || form.name"
              />
            </div>
            <p v-else class="note">
              Le groupe suffit pour les ventes et le montage. Les accès de l’atelier se règlent dans Roblox.
            </p>
            <div class="sales-settings stack tight">
              <strong>Ventes</strong>
              <label v-if="form.keys.sales" class="row"
                ><input type="checkbox" v-model="form.syncAuto" :disabled="busy" /> Synchroniser toutes les 15
                minutes</label
              >
              <small v-else
                >Import CSV, ZIP ou JSON disponible. La synchronisation automatique nécessite l’accès aux
                transactions du groupe sur le serveur privé.</small
              >
            </div>
          </template>
          <div class="note" v-else-if="!selected && (!requested || existingGroup || !preview)">
            <p v-if="checking">Vérification du groupe…</p>
            <p v-else-if="existingGroup">Ouvre le profil existant depuis Groupe pour modifier ses clés.</p>
            <p v-else>Pour ajouter des clés, indique d’abord un groupe valide dans Groupe.</p>
          </div>
          <template v-else>
            <div class="row between wraprow credentials-heading">
              <h3><LockKeyhole /> Clés Open Cloud</h3>
              <a href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noopener"
                >Créer une clé <ArrowUpRight
              /></a>
            </div>
            <small
              >Les clés restent chiffrées sur ton serveur. Un champ vide conserve la clé. Ne saisis jamais de
              cookie Roblox ici.</small
            >
            <div class="stack tight">
              <section
                class="credential"
                v-for="f in fields"
                :key="f.key"
                :class="{ expanded: open === f.key }"
              >
                <button
                  type="button"
                  class="row expand"
                  :aria-expanded="open === f.key"
                  :disabled="busy"
                  @click="open = open === f.key ? undefined : f.key"
                >
                  <span class="grow">{{ f.label }}</span>
                  <small
                    :class="{
                      configured: form.keys[f.key] && secrets[f.key] !== null,
                      danger: secrets[f.key] === null,
                    }"
                    >{{
                      secrets[f.key] === null
                        ? 'À retirer'
                        : secrets[f.key]
                          ? 'À enregistrer'
                          : form.keys[f.key]
                            ? 'Enregistrée'
                            : 'Facultative'
                    }}</small
                  >
                  <ChevronDown />
                </button>
                <div v-if="open === f.key" class="stack tight inside">
                  <small>{{ f.hint }}</small>
                  <div class="row">
                    <input
                      v-if="secrets[f.key] !== null"
                      v-model.trim="secrets[f.key]"
                      type="password"
                      :aria-label="f.label"
                      :disabled="busy"
                      autocomplete="off"
                      maxlength="10000"
                      :placeholder="form.keys[f.key] ? 'Remplacer la clé' : 'Clé Open Cloud'"
                    />
                    <span v-else class="grow">Retrait au prochain enregistrement.</span>
                    <button
                      v-if="form.keys[f.key]"
                      type="button"
                      :disabled="busy"
                      class="icon"
                      title="Retirer ou rétablir la clé"
                      @click="secrets[f.key] = secrets[f.key] === null ? '' : null"
                    >
                      <Undo2 v-if="secrets[f.key] === null" /><Trash2 v-else />
                    </button>
                  </div>
                </div>
              </section>
            </div>
            <h3 class="row"><Settings2 /> Destination des masques</h3>
            <div class="fields">
              <label
                >ID de l’univers<input v-model.trim="form.universe" inputmode="numeric" :disabled="busy"
              /></label>
              <label
                >ID de la place UGC<input v-model.trim="form.place" inputmode="numeric" :disabled="busy"
              /></label>
            </div>
            <small v-if="!form.id"
              >Le modèle de référence est présélectionné. Vérifie la destination avant de connecter une
              clé.</small
            >
            <button type="button" v-if="form.keys.place" @click="verify" :disabled="busy || changed">
              Tester le modèle sans sauvegarder
            </button>
            <p v-if="result" class="positive">{{ result }}</p>
            <AccessoryFile v-if="inspected" id="template" :profile="form.id" :report="inspected" />
          </template>
          <div class="save stack tight">
            <small v-if="changedKey.length">{{
              changedKey
                .map(
                  (f) =>
                    (secrets[f.key] === null
                      ? 'Retrait · '
                      : form.keys[f.key]
                        ? 'Remplacement · '
                        : 'Ajout · ') + f.label,
                )
                .join(' / ')
            }}</small>
            <div v-if="err" role="alert" class="warn">{{ err }}</div>
            <template v-if="conflict">
              <small>Recharger remplace ta saisie par les réglages en ligne.</small>
              <button type="button" :disabled="busy" @click="reload"><RefreshCw />Recharger le profil</button>
            </template>
            <button
              v-else
              type="button"
              class="primary"
              @click="submit"
              :disabled="
                busy ||
                pendingGroup !== undefined ||
                (form.id ? !changed : !requested || !!existingGroup || checking || !preview)
              "
            >
              <LoaderCircle v-if="busy" class="spin" /><Check v-else />{{
                form.id ? 'Enregistrer' : 'Ajouter ce groupe'
              }}
            </button>
          </div>
        </div>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.panel,
.config {
  gap: 14px;
}
.profiles-tabs {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.profiles-tabs button {
  min-width: 0;
  min-height: 35px;
  padding: 6px 3px;
  font-size: 13px;
}
.pills {
  gap: 7px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: thin;
  padding: 1px 0 3px;
}
.pills button {
  flex: none;
  max-width: min(208px, 65%);
  min-height: 40px;
  font-size: 13px;
}
.group-info .thumb,
.preview-group .thumb {
  width: 42px;
  height: 42px;
  border-radius: 12px;
}
.group-info .truncate,
.preview-group .truncate {
  display: block;
}
.group-info strong {
  font-size: 16px;
}
.options :deep(.storage-link),
.options :deep(.alerts) {
  margin: 0;
}
.add-group {
  font-size: 12px;
  padding: 8px 10px;
  gap: 4px;
}
.add-group svg {
  width: 16px;
}
.config select {
  min-height: 40px;
  appearance: none;
  -webkit-appearance: none;
  padding-right: 30px;
  background-image:
    linear-gradient(45deg, transparent 50%, #55596b 50%),
    linear-gradient(135deg, #55596b 50%, transparent 50%);
  background-position:
    calc(100% - 14px) 52%,
    calc(100% - 10px) 52%;
  background-size: 4px 4px;
  background-repeat: no-repeat;
}
.group-info .tag {
  font-weight: 700;
}
.group-info .tag svg {
  width: 13px;
}
.group-info small,
.preview-group small {
  display: block;
  overflow-wrap: anywhere;
  margin-top: 1px;
}
.sales-settings {
  background: var(--bg);
  border-radius: 13px;
  padding: 12px 14px;
  gap: 5px;
}
.sales-settings label {
  font-weight: 500;
}
.credentials-heading h3,
.credentials-heading a {
  display: flex;
  gap: 6px;
  align-items: center;
}
.credentials-heading a {
  font-size: 13px;
}
.credentials-heading a svg {
  width: 15px;
}
.credential {
  border: 1px solid var(--border);
  border-radius: 13px;
  background: white;
}
.credential.expanded {
  border-color: #ccc4fe;
}
.expand {
  border: none;
  box-shadow: none;
  width: 100%;
  padding: 13px 12px;
  gap: 7px;
  font-size: 13px;
  text-align: left;
  border-radius: inherit;
  white-space: normal;
}
.expand small {
  font-weight: 500;
  text-align: right;
}
.expand svg {
  width: 16px;
  color: var(--muted);
}
.expanded .expand svg {
  transform: rotate(180deg);
}
.configured {
  color: var(--green);
}
.inside {
  padding: 0 12px 13px;
}
.config input[type='password'] {
  min-width: 0;
  flex: 1;
}
.close-account {
  padding: 16px 0 0;
  border-top: 1px solid var(--border);
}
.save {
  position: sticky;
  z-index: 4;
  bottom: -1px;
  background: white;
  padding: 9px 0;
  box-shadow: 0 -6px 9px white;
  margin-top: -6px;
  margin-bottom: -9px;
}
.save small {
  overflow-wrap: anywhere;
}
.save .primary {
  min-height: 44px;
}
@media (max-width: 380px) {
  .profiles-tabs button,
  .pills button,
  .expand {
    font-size: 12px;
  }
  .expand small {
    font-size: 11px;
  }
  .group-info,
  .preview-group {
    gap: 7px;
  }
  .group-info small,
  .preview-group small {
    font-size: 11px;
  }
  .group-info .add-group {
    padding: 7px;
    max-width: 96px;
    line-height: 1.15;
    white-space: normal;
  }
  .group-info .thumb {
    width: 34px;
    height: 34px;
  }
  .preview-group button {
    padding: 7px;
    font-size: 12px;
  }
  .fields {
    grid-template-columns: 1fr;
  }
}
</style>
