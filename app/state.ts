import { ref, computed, shallowRef } from 'vue'
import type { Shared } from './receive'
import type { AlertDestination } from '../shared/alerts'
import { JAPAN, type Profile, type Product, type Mask, type Job } from '../shared/model'
type Session = { profiles: Profile[]; masks: Mask[]; template: string; returnToStudio?: string }
export const returnToStudio = ref('')
export const studioVisible = ref(false)
export const profiles = ref<Profile[]>([])
export const current = ref(localStorage.getItem('rayro:profile') || JAPAN)
export const profile = computed(() => profiles.value.find((x) => x.id === current.value)!)
export const masks = ref<Mask[]>([])
export const catalog = ref<Product[]>([]),
  catalogLoading = ref(false),
  catalogError = ref('')
export const template = ref('')
export const message = ref(''),
  error = ref(false),
  showProfile = ref(false)
export const auth = ref(false),
  loading = ref(true)
export const pendingItem = ref('')
export const sharedMedia = shallowRef<Shared>()
export const pendingDesign = ref<Job>()
export const pendingBatch = ref<Job[]>()
export const pendingAlert = ref<AlertDestination>()
export const openAlerts = ref(false)
export const openCredential = ref<'assets' | 'place' | 'catalog' | 'mesh' | 'market' | 'sales'>()
export function configureKey(role: NonNullable<typeof openCredential.value>) {
  openCredential.value = role
  showProfile.value = true
}
export const screen = ref('analytics')
export function navigate(next: string) {
  if (next !== screen.value && !error.value) message.value = ''
  location.hash = next
  screen.value = next
  window.scrollTo({ top: 0, behavior: 'instant' })
}
export function editItem(id: string) {
  pendingBatch.value = undefined
  pendingDesign.value = undefined
  pendingItem.value = id
  navigate('video')
}
export function editDesign(job: Job) {
  pendingBatch.value = undefined
  pendingItem.value = ''
  pendingDesign.value = job
  navigate('video')
}
export function editBatch(jobs: Job[]) {
  if (
    !jobs.length ||
    jobs.some((j) => j.profile !== current.value || j.step === 'cancelled' || !jobThumbnail(j))
  )
    return
  pendingDesign.value = undefined
  pendingItem.value = ''
  pendingBatch.value = jobs
  navigate('video')
}
let notice = 0
export function notify(x: any, bad = false) {
  error.value = bad || x instanceof Error
  message.value = x instanceof Error ? x.message : String(x)
  clearTimeout(notice)
  notice = window.setTimeout(() => (message.value = ''), error.value ? 7500 : 3800)
}
export async function api<T = any>(path: string, body?: unknown, p = current.value): Promise<T> {
  const url = new URL('/api/' + path, location.origin)
  url.searchParams.set('p', p)
  const binary = body instanceof Blob || body instanceof ArrayBuffer
  const payload = binary ? body : JSON.stringify(body)
  const keepalive =
    path === 'projects' &&
    document.hidden &&
    typeof payload === 'string' &&
    new TextEncoder().encode(payload).length < 58000
  const r = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'X-Rayro': 'studio',
      'Content-Type': binary ? 'application/octet-stream' : 'application/json',
    },
    body: payload,
    keepalive,
    credentials: 'same-origin',
    redirect: 'error',
  })
  if (!r.ok) {
    if (r.status === 401) auth.value = false
    const err: any = await r.json().catch(() => ({}))
    throw Object.assign(Error(err.error || 'The server could not complete this request. Try again.'), {
      status: r.status,
    })
  }
  return r.json()
}
export async function file(blob: Blob | ArrayBuffer, kind: string, pid: string) {
  const valid = (id: unknown): id is string =>
    typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
  // Avoid a second upload of a substantial file over a mobile connection.
  if ((blob instanceof Blob ? blob.size : blob.byteLength) >= 65536 && globalThis.crypto?.subtle) {
    const bytes = blob instanceof Blob ? await blob.arrayBuffer() : blob
    const fingerprint = btoa(
      String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))),
    )
    const known = await api<{ id: string | null }>('media-match', { kind, fingerprint }, pid).catch((e) => {
      if (e.status === 401) throw e
      return null
    })
    if (valid(known?.id)) return known.id
  }
  const id = crypto.randomUUID()
  const saved = await api<{ id?: string }>('file/' + id + '?type=' + kind + '&reuse=1', blob, pid)
  return valid(saved?.id) ? saved.id : id
}
export function fileUrl(id: string) {
  return '/api/file/' + id
}
export const textureUrl = (tex: string) => fileUrl('texture-' + tex)
export function jobThumbnail(job?: Job) {
  if (!job) return ''
  if (job.texture) return fileUrl(job.texture)
  return job.image && (job.image === template.value || masks.value.some((m) => m.texture === job.image))
    ? textureUrl(job.image)
    : ''
}
export async function loadCatalog(force = false) {
  const pid = current.value
  catalogLoading.value = true
  catalogError.value = ''
  try {
    const list = await api<Product[]>('catalog' + (force ? '?force' : ''))
    if (current.value === pid) catalog.value = list
  } catch (e) {
    if (current.value === pid) catalogError.value = (e as Error).message
  } finally {
    if (current.value === pid) catalogLoading.value = false
  }
}
export function activate(id: string) {
  const next = profiles.value.find((p) => p.id === id) || profiles.value[0]
  if (current.value !== next.id) {
    pendingAlert.value = undefined
    pendingBatch.value = undefined
    pendingItem.value = ''
    pendingDesign.value = undefined
  }
  current.value = next.id
  localStorage.setItem('rayro:profile', next.id)
  catalog.value = []
  void loadCatalog()
}
export async function enter(code?: string) {
  loading.value = true
  try {
    const s = code ? await api<Session>('login', { code }) : await api<Session>('session')
    profiles.value = s.profiles
    masks.value = s.masks
    template.value = s.template
    returnToStudio.value = s.profiles.some((p) => p.id === s.returnToStudio) ? s.returnToStudio! : ''
    auth.value = true
    activate(current.value)
  } catch (e) {
    if (code || (e as Error).message !== 'Connection required.') notify(e)
  } finally {
    loading.value = false
  }
}
export const fmt = (n: number, d = 0) => n.toLocaleString('en-GB', { maximumFractionDigits: d })
export const stamp = (n: number) =>
  new Date(n).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const dtLocal = (at: number) =>
  new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 120000)
}
