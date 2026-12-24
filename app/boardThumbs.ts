import { onBeforeUnmount, onMounted, reactive, watch, type Ref } from 'vue'
import { size, type Film } from './film'
import type { timeline } from './board'
import { Renderer } from './renderer'

// Use the same camera, poses and clothing as the preview. Never alter the
// editor's canvas or persist any of these small frames in a project.
export function boardThumbs(
  format: Film['format'],
  rows: Readonly<Ref<ReturnType<typeof timeline>>>,
  grid: Ref<HTMLElement | undefined>,
) {
  const pictures = reactive<Record<string, string>>({})
  const keys = new Map<string, string>()
  const visible = new Set<string>()
  let alive = true,
    rendering = false,
    task = 0
  let observer: IntersectionObserver | undefined
  let renderer: Renderer | undefined
  let unavailable = false
  type Row = ReturnType<typeof timeline>[number]
  // These are the only visual attributes modified inside the organizer.
  const key = ({ c, time }: Row) => [c.id, c.pose, c.duration, c.transition, time].join(':')
  function remove(id: string) {
    if (pictures[id]) URL.revokeObjectURL(pictures[id])
    delete pictures[id]
    keys.delete(id)
  }
  function request() {
    if (task || rendering || !alive || document.hidden) return
    task = requestAnimationFrame(() => {
      task = 0
      void renderNext()
    })
  }
  async function renderNext() {
    if (!alive || rendering || unavailable || document.hidden) return
    const target = rows.value.find((row) => visible.has(row.c.id) && !keys.has(row.c.id))
    if (!target) return
    rendering = true
    const id = target.c.id
    const token = key(target)
    keys.set(id, token)
    try {
      if (!renderer) {
        try {
          renderer = new Renderer(document.createElement('canvas'))
          const [width, height] = size(format, 150)
          renderer.resize(width, height)
        } catch {
          unavailable = true
          for (const row of rows.value) pictures[row.c.id] = ''
          return
        }
      }
      await renderer.prepare(target.c)
      if (!alive || keys.get(id) !== token) return
      renderer.render(target.c, 0.5, target.time)
      const result = await new Promise<Blob | null>((resolve) =>
        renderer!.canvas.toBlob(resolve, 'image/jpeg', 0.9),
      )
      if (alive && keys.get(id) === token) pictures[id] = result ? URL.createObjectURL(result) : ''
    } catch {
      if (alive && keys.get(id) === token) pictures[id] = ''
    } finally {
      rendering = false
      request()
    }
  }
  function update() {
    if (!grid.value || !alive) return
    const keep = new Map(rows.value.map((r) => [r.c.id, key(r)]))
    for (const [id, k] of keys) if (keep.get(id) !== k) remove(id)
    if (unavailable) {
      for (const row of rows.value) pictures[row.c.id] = ''
      return
    }
    observer?.disconnect()
    visible.clear()
    for (const tile of grid.value.querySelectorAll<HTMLElement>('[data-plan]')) {
      if (observer) observer.observe(tile)
      else visible.add(tile.dataset.plan!)
    }
    request()
  }
  onMounted(() => {
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.plan!
            if (entry.isIntersecting) visible.add(id)
            else visible.delete(id)
          }
          request()
        },
        { root: grid.value, rootMargin: '100px 0px' },
      )
    }
    document.addEventListener('visibilitychange', request)
    update()
  })
  watch(rows, update, { flush: 'post' })
  onBeforeUnmount(() => {
    alive = false
    cancelAnimationFrame(task)
    observer?.disconnect()
    document.removeEventListener('visibilitychange', request)
    renderer?.release()
    for (const id of keys.keys()) remove(id)
  })
  return pictures
}
