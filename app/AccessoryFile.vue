<script setup lang="ts">
import { Download, CircleCheck } from '@lucide/vue'
import type { Inspection } from '../shared/model'
defineProps<{ report: Inspection; id: string; profile: string }>()
</script>
<template>
  <div class="stack tight">
    <div v-if="report.bytes" class="row wraprow">
      <a :href="'/api/accessory?p=' + profile + '&id=' + id" download>
        <Download /> {{ id === 'template' ? 'Télécharger le modèle' : 'Télécharger le masque' }} .rbxm
      </a>
      <small
        >Fichier Studio vérifié ·
        {{ (report.bytes / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }} Ko</small
      >
    </div>
    <small v-else-if="report.fileError"
      >L’export .rbxm est indisponible. Le contrôle de la place est indépendant.</small
    >
    <small v-if="report.validator === 'passed'" class="positive">
      <CircleCheck /> Contrôle technique réussi. La modération et l’envoi restent à valider dans Studio.
    </small>
    <div class="note" v-else-if="report.validator === 'check'">
      <b>Roblox signale un point à vérifier dans Studio.</b>
      <p v-for="(hint, index) in report.hints" :key="index">{{ hint }}</p>
    </div>
  </div>
</template>
<style scoped>
a {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 650;
}
.note p {
  margin-top: 5px;
  overflow-wrap: anywhere;
}
</style>
