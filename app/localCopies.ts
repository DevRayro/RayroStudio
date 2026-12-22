import { onMounted, onBeforeUnmount, shallowRef, ref } from 'vue'
import { api } from './state'
import {
  discard,
  keep,
  makeLock,
  previous,
  sealNote,
  type Area,
  type Copy,
  type Input,
  type Lock,
  type Ticket,
} from './scratch'

export function useLocalCopies<T>(profile: string, area: Area) {
  const id = crypto.randomUUID()
  const notes = shallowRef<Copy<T>[]>([])
  const stored = ref(false)
  const unavailable = ref(false)
  const corrupt = ref(false)
  let access: Promise<Lock> | undefined
  let queue = Promise.resolve()
  let latest: { id: string; rev: string } | undefined
  let reader: (() => Input<T> | undefined) | undefined
  let timer = 0
  let revision = 0
  function key() {
    return (access ??= api<Ticket>('recovery-key?space=' + area, undefined, profile)
      .then(makeLock)
      .catch((e) => {
        access = undefined
        throw e
      }))
  }
  async function refresh() {
    const n = ++revision
    try {
      const result = await previous<T>(await key(), id)
      if (n !== revision) return
      notes.value = result.copies
      corrupt.value = !!result.unreadable
    } catch {
      unavailable.value = true
    }
  }
  async function forget(note: Copy<T>) {
    try {
      const ok = await discard((await key()).scope, note)
      if (!ok) {
        await refresh()
        return false
      }
      revision++
      notes.value = notes.value.filter((v) => v.id !== note.id || v.rev !== note.rev)
      return true
    } catch {
      unavailable.value = true
      return false
    }
  }
  // Serialize writes and acknowledgements. A slow conversion of an earlier
  // image cannot restore it over a newer edit, or after a successful save.
  function flush() {
    clearTimeout(timer)
    if (!reader) return queue
    const read = reader
    reader = undefined
    const input = read()
    const n = ++change
    stored.value = false
    queue = queue
      .then(async () => {
        if (n !== change) return
        if (input) {
          const data = await sealNote(await key(), id, input)
          if (n !== change) return
          await keep(data)
          latest = { id, rev: data.rev }
          stored.value = n === change && !reader
          unavailable.value = false
        } else if (latest) {
          await discard((await key()).scope, latest)
          latest = undefined
        }
      })
      .catch(() => {
        if (n === change) {
          unavailable.value = true
          if (!reader && input) reader = read
        }
      })
    return queue
  }
  let change = 0
  function update(read: () => Input<T> | undefined, now = false) {
    stored.value = false
    reader = read
    clearTimeout(timer)
    if (now || document.hidden) void flush()
    else timer = window.setTimeout(flush, 150)
  }
  function clear() {
    update(() => undefined, true)
  }
  function resume() {
    void flush()
    void refresh()
  }
  function switchTab() {
    if (document.hidden) void flush()
    else resume()
  }
  onMounted(() => {
    void refresh()
    document.addEventListener('visibilitychange', switchTab)
    window.addEventListener('pagehide', flush)
    window.addEventListener('online', resume)
  })
  onBeforeUnmount(() => {
    void flush()
    document.removeEventListener('visibilitychange', switchTab)
    window.removeEventListener('pagehide', flush)
    window.removeEventListener('online', resume)
    revision++
  })
  return { notes, unavailable, stored, corrupt, refresh, flush, update, clear, forget }
}
