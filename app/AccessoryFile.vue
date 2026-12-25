<script setup lang="ts">
import { Download, CircleCheck } from '@lucide/vue'
import type { Inspection } from '../shared/model'
defineProps<{ report: Inspection; id: string; profile: string }>()
</script>
<template>
  <div class="stack tight">
    <div v-if="report.bytes" class="row wraprow">
      <a :href="'/api/accessory?p=' + profile + '&id=' + id" download>
        <Download /> {{ id === 'template' ? 'Download the template' : 'Download the mask' }} .rbxm
      </a>
      <small
        >Studio file verified ·
        {{ (report.bytes / 1024).toLocaleString('en-GB', { maximumFractionDigits: 1 }) }} KB</small
      >
    </div>
    <small v-else-if="report.fileError"
      >The export.rbxm is unavailable. Control of the place is independent.</small
    >
    <small v-if="report.validator === 'passed'" class="positive">
      <CircleCheck /> Successful technical control. Moderation and sending remain to be validated in Studio.
    </small>
    <div class="note" v-else-if="report.validator === 'check'">
      <b>Roblox points out a point to check in Studio.</b>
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
