<script setup lang="ts">
import { ref, reactive, onBeforeUnmount } from 'vue'
import {
  Plus,
  Check,
  LockKeyhole,
  LogOut,
  ArrowUpRight,
  Trash2,
  Undo2,
  UsersRound,
  LoaderCircle,
} from '@lucide/vue'
import { robloxId, PLACE, UNIVERSE, type Inspection, type Profile } from '../shared/model'
import AccessoryFile from './AccessoryFile.vue'
import { api, profile, profiles, activate, notify, fmt, showProfile } from './state'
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
function choose(p?: Profile) {
  inspected.value = undefined
  form.value = { ...blank(), ...p }
  for (const f of fields) secrets[f.key] = ''
  err.value = result.value = ''
}
async function submit() {
  busy.value = true
  err.value = ''
  try {
    const group = robloxId(form.value.group, 'groups|communities')
    if (!group) throw Error('Indique l’ID ou le lien du groupe Roblox.')
    const { name, universe, place, syncAuto } = form.value
    const saved = await api<Profile>('profile', {
      group,
      name,
      universe,
      place,
      syncAuto,
      timeZone: form.value.timeZone,
      credentials: { ...secrets },
    })
    const existing = profiles.value.find((x) => x.id === saved.id)
    if (existing) Object.assign(existing, saved)
    profiles.value = [existing || saved, ...profiles.value.filter((y) => y.id !== saved.id)]
    activate(saved.id)
    notify('Profil ' + saved.name + ' enregistré.')
    showProfile.value = false
  } catch (e) {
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
  try {
    await api('logout?all', {})
    location.reload()
  } catch (e) {
    err.value = (e as Error).message
  }
}
</script>
<template>
  <Modal title="Profils et accès" @close="emit('close')">
    <Pair />
    <div class="pills row">
      <button v-for="p in profiles" :key="p.id" :class="{ selected: p.id === form.id }" @click="choose(p)">
        <img v-if="p.icon" class="thumb" :src="p.icon" />{{ p.name }}
      </button>
      <button @click="choose()"><Plus /> Nouveau groupe</button>
    </div>
    <div class="row between section" v-if="form.id">
      <span class="row muted"
        ><UsersRound />{{ profiles.find((x) => x.id === form.id)?.groupName }} ·
        {{ fmt(profiles.find((x) => x.id === form.id)?.members || 0) }} membres</span
      >
      <button
        v-if="form.id !== profile.id"
        class="primary"
        @click="
          () => {
            activate(form.id)
            emit('close')
          }
        "
      >
        Utiliser
      </button>
    </div>
    <Alerts v-if="form.id" :key="form.id" :group="profiles.find((x) => x.id === form.id)!" />
    <PrivateSpace
      v-if="form.id"
      :key="'storage-' + form.id"
      :group="form.id"
      :label="form.groupName || form.name"
    />
    <form class="stack" @submit.prevent="submit">
      <div class="fields">
        <label>Nom du profil<input v-model="form.name" placeholder="Nom du groupe" maxlength="60" /></label>
        <label
          >Groupe Roblox<input
            v-model.trim="form.group"
            placeholder="ID ou lien"
            :disabled="!!form.id"
            required
        /></label>
        <label>ID de l’univers<input v-model.trim="form.universe" inputmode="numeric" required /></label>
        <label>ID de la place UGC<input v-model.trim="form.place" inputmode="numeric" required /></label>
      </div>
      <label
        >Fuseau de l’atelier<ZonePicker v-model="form.timeZone" device :disabled="busy" />
        <small
          >Ce choix suit le groupe sur tous tes appareils. Les préparations déjà enregistrées gardent leur
          heure de déclenchement.</small
        >
      </label>

      <div class="row between">
        <h3>Clés Open Cloud</h3>
        <a href="https://create.roblox.com/dashboard/credentials" target="_blank" rel="noopener"
          >Créer une clé <ArrowUpRight
        /></a>
      </div>
      <p class="muted note">
        <LockKeyhole /> Clés chiffrées sur ton serveur. Laisse les champs vides pour conserver les clés
        existantes. Ne saisis jamais de cookie Roblox ici.
      </p>
      <div v-for="f in fields" :key="f.key">
        <label
          >{{ f.label }}
          <span class="row">
            <input
              v-if="secrets[f.key] !== null"
              autocomplete="off"
              type="password"
              :placeholder="form.keys[f.key] ? 'Clé enregistrée · remplacer' : 'Clé facultative'"
              v-model.trim="secrets[f.key]"
            />
            <span v-else class="warn">Clé à retirer</span>
            <button
              type="button"
              class="icon"
              v-if="form.keys[f.key]"
              @click="secrets[f.key] = secrets[f.key] === null ? '' : null"
              title="Retirer ou rétablir la clé"
            >
              <Undo2 v-if="secrets[f.key] === null" /><Trash2 v-else />
            </button>
          </span>
        </label>
        <small>{{ f.hint }}</small>
      </div>
      <button type="button" v-if="form.keys.place" @click="verify" :disabled="busy">
        Tester le modèle sans sauvegarder
      </button>
      <div class="note">
        <strong>Ventes</strong>
        <label class="row" v-if="form.keys.sales"
          ><input type="checkbox" v-model="form.syncAuto" /> Synchroniser toutes les 15 minutes</label
        >
        <p v-else>
          Import CSV, ZIP ou JSON disponible. La synchronisation automatique nécessite l’accès aux
          transactions du groupe sur le serveur privé.
        </p>
      </div>
      <p v-if="result" class="positive">{{ result }}</p>
      <AccessoryFile v-if="inspected" id="template" :profile="form.id" :report="inspected" />
      <div v-if="err" role="alert" class="warn">{{ err }}</div>
      <div class="row between wraprow">
        <button type="button" class="ghost" @click="logout"><LogOut /> Fermer toutes les sessions</button
        ><button class="primary" :disabled="busy">
          <LoaderCircle class="spin" v-if="busy" /><Check v-else /> Enregistrer
        </button>
      </div>
    </form>
  </Modal>
</template>
