// Deliberately scoped to /reception/. No application requests, caching or
// network forwarding. A share is readable once by its same-origin window.
const handoffs = new Map()
const endpoint = new URL('/reception/', self.location.origin)
const sendTo = (key) => Response.redirect(new URL('/#partage=' + key, endpoint), 303)
const types = new Set(['image/png', 'image/jpeg', 'image/webp'])
const reportTypes = new Set([
  'text/csv',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'application/octet-stream',
  '',
])
self.addEventListener('install', (evt) => evt.waitUntil(self.skipWaiting()))

self.addEventListener('fetch', (evt) => {
  const request = evt.request
  if (request.url !== endpoint.href || request.method !== 'POST') return
  const origin = request.headers.get('Origin')
  const limit = 48_000_000
  if (
    request.mode !== 'navigate' ||
    (origin && origin !== 'null' && origin !== self.location.origin) ||
    !/^multipart\/form-data;/i.test(request.headers.get('Content-Type') || '') ||
    Number(request.headers.get('Content-Length')) > limit + 65536 ||
    handoffs.size >= 3
  ) {
    evt.respondWith(sendTo('refuse'))
    return
  }
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  evt.waitUntil(held)
  evt.respondWith(
    (async () => {
      try {
        const form = await request.formData()
        const files = form.getAll('textures').filter((x) => x instanceof File && (x.name || x.size))
        const reports = form.getAll('reports').filter((x) => x instanceof File && (x.name || x.size))
        if (
          (reports.length && files.length) ||
          reports.length > 12 ||
          reports.some(
            (x) =>
              !reportTypes.has(x.type) ||
              !/\.(csv|zip|json)$/i.test(x.name) ||
              x.size > 40_000_000 ||
              x.size === 0,
          ) ||
          reports.reduce((total, x) => total + x.size, 0) > limit ||
          files.length > 12 ||
          files.some((x) => !types.has(x.type) || x.size > 16_000_000 || x.size === 0) ||
          files.reduce((total, x) => total + x.size, 0) > limit
        )
          throw Error()
        const text =
          files.length || reports.length
            ? ''
            : ['url', 'text']
                .map((k) => form.get(k))
                .filter((v) => typeof v === 'string')
                .join(' ')
                .trim()
        if (!files.length && !reports.length && (!text || text.length > 4096)) throw Error()
        const key = crypto.randomUUID()
        const done = () => {
          handoffs.delete(key)
          clearTimeout(timer)
          release()
        }
        const timer = setTimeout(done, 30000)
        handoffs.set(key, { files, reports, text, done })
        return sendTo(key)
      } catch {
        release()
        return sendTo('refuse')
      }
    })(),
  )
})
self.addEventListener('message', (evt) => {
  if (
    evt.origin !== self.location.origin ||
    evt.source?.type !== 'window' ||
    new URL(evt.source.url).origin !== self.location.origin ||
    !evt.ports[0] ||
    evt.data?.action !== 'receive'
  )
    return
  const handoff = handoffs.get(evt.data.key)
  try {
    evt.ports[0].postMessage(
      handoff ? { files: handoff.files, reports: handoff.reports, text: handoff.text } : null,
    )
  } finally {
    handoff?.done()
  }
})
