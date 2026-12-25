import { test, it, vi, expect, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { commonLink } from '../app/receive'
import { robloxId } from '../shared/model'
import { alertLink } from '../shared/alerts'
import { validPushEndpoint } from '../worker/alerts'

const root = 'https://studio.example'
const manifest = JSON.parse(readFileSync('public/app.webmanifest', 'utf8'))
let events, showNotification, openWindow
beforeEach(() => {
  vi.useFakeTimers()
  events = {}
  showNotification = vi.fn().mockResolvedValue(undefined)
  openWindow = vi.fn().mockResolvedValue(undefined)
  runInNewContext(readFileSync('public/reception/relay.js', 'utf8'), {
    self: {
      location: new URL(root + '/reception/relay.js'),
      registration: { showNotification },
      clients: { openWindow },
      addEventListener: (name, fn) => {
        events[name] = fn
      },
    },
    URL,
    Response,
    File,
    setTimeout,
    clearTimeout,
    crypto,
  })
})
afterEach(() => vi.useRealTimers())

async function post(contents = [], options = {}) {
  const wait = vi.fn()
  const capture = vi.fn()
  const form = new FormData()
  for (const [key, value] of contents) form.append(key, value)
  events.fetch({
    request: {
      url: root + manifest.share_target.action,
      method: 'POST',
      mode: 'navigate',
      headers: new Headers({ 'Content-Type': 'multipart/form-data; boundary=example', Origin: root }),
      formData: async () => form,
      ...options,
    },
    waitUntil: wait,
    respondWith: capture,
  })
  if (!capture.mock.calls.length) return null
  const reply = await capture.mock.calls[0][0]
  expect(reply.status).toBe(303)
  const url = new URL(reply.headers.get('Location'))
  expect(url.origin).toBe(root)
  expect(url.search).toBe('')
  return url.hash.slice('#partage='.length)
}
function receive(key, origin = root) {
  const send = vi.fn()
  events.message({
    source: { type: 'window', url: origin + '/' },
    origin,
    data: { action: 'receive', key },
    ports: [{ postMessage: send }],
  })
  return send.mock.calls[0]?.[0]
}
it('accepts a Roblox link from a share caption without interpreting dates, product prices or tracking parameters as IDs', () => {
  expect(commonLink('Ma tenue 2026 https://www.roblox.com/fr/catalog/1344/Veste?utm=test (10 R$)')).toBe(
    '1344',
  )
  expect(
    commonLink(
      'https://www.roblox.com/users/77/profile?next=123 https://www.roblox.com/catalog/52/item @test',
    ),
  ).toBe('avatar:77 52 @test')
  expect(commonLink('16 18 18 rbxassetid://39')).toBe('16 18 39')
  expect(commonLink('https://www.roblox.com/asset/?id=45645')).toBe('45645')
  for (const input of [
    'https://foo.roblox.com:8888/catalog/12',
    'https://roblox.com/?id=42',
    'https://user@roblox.com/catalog/12',
    'https://www.roblox.com/share?id=123',
    'https://malicious.test/catalog/14',
    'https://www.roblox.com/logout?id=12',
  ]) {
    expect(robloxId(input)).toBe('')
    expect(commonLink(input)).toBe('')
  }
  expect(commonLink('private #acces=x https://www.roblox.com/catalog/123/X')).toBe('')
  expect(commonLink('prix 22 R$')).toBe('')
})
test('the mobile handoff does not intercept APIs, worker assets or other sites', async () => {
  expect(manifest.share_target).toMatchObject({
    method: 'POST',
    enctype: 'multipart/form-data',
    action: '/reception/',
  })
  for (const url of [
    root + '/api/file',
    root + '/reception/relay.js',
    root + '/api/login',
    'https://other.example/reception/',
  ])
    expect(await post([], { url })).toBeNull()
  expect(await post([], { method: 'GET' })).toBeNull()
  expect(
    await post([], {
      headers: new Headers({
        'Content-Type': 'multipart/form-data; boundary=a',
        Origin: 'https://other.example',
      }),
    }),
  ).toBe('refuse')
})
test('only the receiving app can claim a file once and an abandoned share expires', async () => {
  const textures = [
    ['textures', new File(['A'], 'my mask.png', { type: 'image/png' })],
    ['text', 'discarded'],
  ]
  const id = await post(textures)
  expect(id).toMatch(/^[a-f0-9-]{36}$/)
  expect(receive(id, 'https://other.example')).toBeUndefined()
  const ready = receive(id)
  expect(ready.files).toHaveLength(1)
  expect(await ready.files[0].text()).toBe('A')
  expect(ready.text).toBe('')
  expect(receive(id)).toBeNull()
  const expires = await post(textures)
  vi.advanceTimersByTime(30005)
  expect(receive(expires)).toBeNull()
})
test('a malicious, empty or oversized handoff cannot become a texture', async () => {
  expect(await post()).toBe('refuse')
  expect(await post([['url', 'x'.repeat(4097)]])).toBe('refuse')
  expect(await post([['textures', new File(['junk'], 'fake.png', { type: 'text/html' })]])).toBe('refuse')
  expect(
    await post(
      Array.from({ length: 13 }, () => ['textures', new File(['a'], 'x.png', { type: 'image/png' })]),
    ),
  ).toBe('refuse')
  const id = await post([['text', '@Roblox']])
  expect(receive(id)).toMatchObject({ text: '@Roblox', files: [] })
})
test('CSV, ZIP and JSON go only to the sales review route and cannot be shared with a texture', async () => {
  const share = (name, type) => ['reports', new File(['csv-data'], name, { type })]
  const docs = [
    share('a.csv', 'text/csv'),
    share('b.zip', 'application/zip'),
    share('c.json', 'application/json'),
  ]
  const id = await post([...docs, ['text', 'not forwarded']])
  const received = receive(id)
  expect(received.files).toHaveLength(0)
  expect(received.text).toBe('')
  expect(received.reports.map((f) => f.name)).toEqual(['a.csv', 'b.zip', 'c.json'])
  expect(receive(id)).toBeNull()
  expect(await post([share('a.zip', 'text/html')])).toBe('refuse')
  expect(await post([share('a.html', 'application/zip')])).toBe('refuse')
  expect(await post([...docs, ['textures', new File(['img'], 'a.png', { type: 'image/png' })]])).toBe(
    'refuse',
  )
  expect(await post(Array(13).fill(docs[0]))).toBe('refuse')
})

test('only allow the dedicated profile and fixed notification destinations, never user-supplied text or URLs', async () => {
  const waitUntil = vi.fn(),
    close = vi.fn()
  for (const kind of [
    'ready',
    'archived',
    'onSale',
    'saleError',
    'error',
    'desktop',
    'desktopError',
    'video',
    'videoError',
  ]) {
    const message = { kind, group: '138785748' }
    events.push({
      data: { json: () => ({ ...message, name: 'Confidentiel', url: 'https://outside.test' }) },
      waitUntil,
    })
    expect(waitUntil).toHaveBeenLastCalledWith(expect.any(Promise))
    const [title, options] = showNotification.mock.lastCall
    expect(title).toBe('Rayro Studio')
    const icon = manifest.icons.find((entry) => entry.sizes === '192x192')
    expect(icon).toBeDefined()
    expect(options).toMatchObject({ data: message, icon: icon.src })
    expect(JSON.stringify(options)).not.toContain('Confidentiel')
    expect(JSON.stringify(options)).not.toContain('outside.test')
    expect(options.body).not.toContain(message.group)
    events.notificationclick({ notification: { ...options, close }, waitUntil })
    expect(close).toHaveBeenCalled()
    const url = new URL(openWindow.mock.lastCall[0])
    expect(url.origin).toBe(root)
    expect(url.pathname).toBe('/')
    expect(alertLink(url.hash)).toEqual(message)
  }
  for (const data of [
    { group: '1', kind: '__proto__' },
    { kind: 'user', group: '1' },
    { kind: 'ready', group: '2#access=x' },
    null,
  ]) {
    events.push({ data: { json: () => data }, waitUntil })
    expect(showNotification.mock.lastCall[1].data).toEqual({})
    events.notificationclick({ notification: { data, close }, waitUntil })
    expect(openWindow).toHaveBeenLastCalledWith(root + '/')
  }
  expect(alertLink('#alert=ready.1/path')).toBeUndefined()
  expect(alertLink('#alert=alert.1')).toBeUndefined()
})
test('browser notifications accept only recognised push destinations', () => {
  const token = 'APbqK435fnWF8o-9H21v1gK4Fh32'
  for (const base of [
    'https://web.push.apple.com/',
    'https://fcm.googleapis.com/fcm/send/ae1BX7g:',
    'https://updates.push.services.mozilla.com/wpush/v2/',
    'https://wns2-par02p.notify.windows.com/w/?token=',
  ])
    expect(validPushEndpoint(base + token)).toBe(true)
  for (const base of [
    'https://example.com/',
    'https://evil-web.push.apple.com/',
    'https://updates.push.services.mozilla.com/wpush/v2/../',
    'https://web.push.apple.com/redirect?',
    'https://w.ns.notify.windows.com/?path=',
    'https://fcm.googleapis.com/fcm/send/\\',
    'https://www.google.com/',
  ])
    expect(validPushEndpoint(base + token)).toBe(false)
})
