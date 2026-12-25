import { computed, onMounted, onActivated, onDeactivated, onBeforeUnmount, ref, shallowRef } from 'vue'
import { api } from './state'
import { activeExport, type ExportPlan, type VideoList } from '../shared/renders'

type Request = (({ action: 'start'; name: string } & ExportPlan) | { action: 'remove' | 'cancel' }) & {
  id: string
}
export function useCloudVideo(group: string) {
  const list = shallowRef<VideoList>()
  const entries = computed(() => list.value?.entries || [])
  const active = computed(() => entries.value.find(activeExport))
  const error = ref(''),
    changing = ref(false),
    loading = ref(false)
  const pending = shallowRef<Request>()
  let current = false,
    timer: number | undefined,
    revision = 0

  function update(status: VideoList) {
    list.value = status
    if (pending.value) {
      const command = pending.value
      const row = status.entries.find((x) => x.id === command.id)
      if (command.action === 'start' ? row : !row || row.phase === 'cancelling') pending.value = undefined
    }
    error.value = ''
  }
  function schedule() {
    window.clearTimeout(timer)
    if (current && !document.hidden && (list.value?.busy || pending.value))
      timer = window.setTimeout(refresh, error.value ? 10000 : 3800)
  }
  async function refresh() {
    if (changing.value || loading.value || document.hidden) return
    const seq = ++revision
    loading.value = true
    try {
      const data = await api<VideoList>('renders', undefined, group)
      if (seq === revision) update(data)
    } catch {
      if (seq === revision) error.value = 'Follow-up not available. Refresh when the connection returns.'
    } finally {
      if (seq === revision) {
        loading.value = false
        schedule()
      }
    }
  }
  async function change(command: Request) {
    if (changing.value) return false
    const seq = ++revision
    window.clearTimeout(timer)
    changing.value = true
    loading.value = false
    error.value = ''
    const frozen = JSON.parse(JSON.stringify(command)) as Request
    try {
      const data = await api<VideoList>('renders', frozen, group)
      if (seq !== revision) return false
      pending.value = undefined
      update(data)
      return true
    } catch (e) {
      if (seq !== revision) return false
      const status = (e as { status?: number }).status
      if (!status || status >= 500) {
        pending.value = frozen
        error.value = 'Lost response. Check the list or try the same request again.'
      } else {
        pending.value = undefined
        error.value = (e as Error).message
      }
      return false
    } finally {
      if (seq === revision) {
        changing.value = false
        schedule()
      }
    }
  }
  function start(plan: ExportPlan, name: string) {
    return change({ id: crypto.randomUUID(), action: 'start', name, ...plan })
  }
  function retry() {
    if (pending.value) return change(pending.value)
  }
  function visible() {
    if (!current) return
    if (document.hidden) window.clearTimeout(timer)
    else void refresh()
  }
  function enter() {
    if (current) return
    current = true
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('online', visible)
    visible()
  }
  function leave() {
    current = false
    document.removeEventListener('visibilitychange', visible)
    window.removeEventListener('online', visible)
    window.clearTimeout(timer)
  }
  onMounted(enter)
  onActivated(enter)
  onDeactivated(leave)
  onBeforeUnmount(() => {
    leave()
    revision++
    pending.value = undefined
  })
  return { list, entries, active, error, loading, changing, pending, refresh, change, start, retry }
}
export type CloudVideo = ReturnType<typeof useCloudVideo>
