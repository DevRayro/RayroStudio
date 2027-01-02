import { monthlyStatement } from '../shared/statements'
import { decodeSalesView } from '../shared/salesView'
import { matches } from '../shared/reconcile'
import { test, expect, beforeAll, afterAll } from 'vitest'
import { Miniflare, convertV4MiniflareOptions, Response as Reply } from 'miniflare'
import { build } from 'esbuild'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { clip } from '../app/film'
import { wrapFile } from '../shared/wrap'
import { JAPAN, PLACE, UNIVERSE, TEMPLATE, MESH } from '../shared/model'

// All fetches made by workerd terminate in this function, including alarm callbacks.
// No browser, real account, Cloudflare subscription, or Roblox write required.
const site = 'https://studio.example'
const owner = randomBytes(32).toString('base64url')
const assets = 'testing-asset-key-only',
  place = 'testing-place-key-only',
  market = 'testing-market-key-only'
const catalog = 'separate-catalog-test-key'
const meshKey = 'separate-mesh-test-key'
const remoteSigning = randomBytes(36).toString('base64url')
const remoteAccess = randomBytes(36).toString('base64url')
const remoteCalls = []
let simulateUpgrade = false
const videoSigning = randomBytes(36).toString('base64url')
const videoCalls = []
const alerts = []
let deliveryStatus = 201
const simulatedFile = Buffer.concat([Buffer.from('<roblox!\x89\xff\r\n\x1a\n', 'latin1'), Buffer.alloc(64)])
const requests = [],
  tasks = new Map()
const profile = {
  group: JAPAN,
  name: 'Tests',
  universe: '21',
  place: '32',
  credentials: { assets, place, market },
}
let app,
  session = '',
  nextFailure = false,
  dropCheckResult = false,
  fee = 125
let previewV1 = 0,
  previewV2 = 0
async function fake(req) {
  const u = new URL(req.url),
    key = req.headers.get('x-api-key')
  const good = (value) => Reply.json(value)
  const trace = { path: u.pathname, method: req.method, key, host: u.host }
  requests.push(trace)
  if (u.host === 'web.push.apple.com') {
    const sent = {
      url: u.href,
      headers: Object.fromEntries(req.headers),
      bytes: Buffer.from(await req.arrayBuffer()),
      method: req.method,
    }
    alerts.push(sent)
    if (deliveryStatus === 302)
      return new Reply('', { status: 302, headers: { Location: 'https://out-of-bounds.example/external' } })
    return new Reply('', { status: deliveryStatus })
  }
  if (u.host === 'fake-video.eu.modal.run') {
    const body = await req.text()
    const time = req.headers.get('x-rayro-time')
    const sig = createHmac('sha256', videoSigning)
      .update(time + '.' + body)
      .digest('hex')
    if (sig !== req.headers.get('x-rayro-signature') || Math.abs(Date.now() / 1000 - Number(time)) > 10)
      return new Reply('', { status: 403 })
    videoCalls.push(JSON.parse(body))
    return good({ accepted: true })
  }
  if (u.host === 'fake.us-east.modal.run') {
    const body = await req.text()
    const time = req.headers.get('x-rayro-time')
    const signed = createHmac('sha256', remoteSigning)
      .update(time + '.' + body)
      .digest('hex')
    if (req.headers.get('x-rayro-signature') !== signed || Math.abs(Number(time) - Date.now() / 1000) > 10)
      return new Reply('', { status: 403 })
    const command = JSON.parse(body)
    remoteCalls.push(command)
    if (command.action === 'stop') return good({ stopped: true })
    if (command.action === 'alive') return good({ phase: 'active' })
    if (command.action === 'check') return good({ phase: 'available' })
    if (command.action === 'start' && simulateUpgrade) return good({ phase: 'updating' })
    if (command.action === 'start')
      return good({ phase: 'waiting', expires: Math.floor(Date.now() / 1000) + 40 })
    await new Promise((resolve) => setTimeout(resolve, 35))
    return good({
      url: 'https://test.w.modal.host',
      token: remoteAccess,
      allocatedAt: Math.floor(Date.now() / 1000) - 1,
      expires: Math.floor(Date.now() / 1000) + 719,
    })
  }
  if (u.host === 'groups.roblox.com' && u.pathname === '/v1/groups/40215097') {
    previewV1++
    return new Reply('', { status: 429 })
  }
  if (u.host === 'groups.roblox.com' && u.pathname === '/v1/groups/40215099')
    return new Reply('', { status: 502 })
  if (u.host === 'groups.roblox.com' && u.pathname === '/v2/groups') {
    if (u.searchParams.get('groupIds') === '40215097') previewV2++
    return good({ data: [{ id: 40215097, name: 'Public' }] })
  }
  if (u.host === 'groups.roblox.com')
    return good({ name: 'Tests', id: Number(u.pathname.split('/').pop()), memberCount: 7 })
  if (u.host === 'thumbnails.roblox.com') return good({ data: [] })
  if (u.host === 'games.roblox.com')
    return good({
      data: [
        { id: 501, name: 'Lac' },
        { id: 502, name: '[TITLE UNAVAILABLE]', isContentRestricted: true },
        { id: 503, name: '[TITLE UNAVAILABLE]' },
      ],
    })
  if (u.host === 'economy.roblox.com' && u.pathname.endsWith('/details')) {
    const id = u.pathname.split('/').at(-2)
    return good({
      Name: 'Mask',
      AssetId: +id,
      AssetTypeId: id === '333' ? 8 : 42,
      Creator: { CreatorType: 'Group', CreatorTargetId: id === '222' ? 99 : Number(JAPAN) },
      IsForSale: id === '444',
      CollectibleItemId: '7996a319-257f-47b6-a391-a1a04d60030b',
    })
  }
  if (u.host === 'users.roblox.com') return good({ name: 'Tester', id: 295, isBanned: false })
  if (u.host === 'itemconfiguration.roblox.com' && key === market) {
    const mask = (id) => ({
      id,
      name: 'Mask',
      description: 'Original',
      creator: { Group: { GroupId: id === '222' ? 86 : +JAPAN } },
      marketplaceItemDetails: { assetDetails: { assetType: id === '333' ? 8 : 42 } },
      moderationStatus: id === '111' ? 1 : 3,
      saleStatus: id === '444' ? 0 : 1,
      cannotBePublishedReason: 0,
      isCollectible: id === '555',
    })
    if (u.pathname === '/v1/items/by-creator')
      return good({ items: ['111', '222', '333', '444', '555', '666'].map(mask) })
    if (u.pathname === '/v1/items' && u.searchParams.get('itemType') === '0')
      return good({ item: mask(u.searchParams.get('itemId')) })
    if (u.pathname === '/v1/collectibles/price-floor') return good({ priceFloorInRobux: 54 })
    if (u.pathname === '/v1/collectibles/publishing-fees')
      return good({ publishingFeeInRobux: fee, publishingFeeType: 2 })
    if (u.pathname === '/v1/collectibles' && req.method === 'POST') {
      trace.body = await req.json()
      if (trace.body.targetId === 777) return new Reply('Unknown', { status: 503 })
      return good({ status: 0 })
    }
  }
  if (u.host === 'itemconfiguration.roblox.com' && req.method === 'PATCH' && key === market) {
    trace.data = await req.json()
    return good({})
  }
  if (u.host === 'apis.roblox.com') {
    if (u.pathname.startsWith('/universes/v1/places/')) {
      const placeId = Number(u.pathname.split('/').at(-2))
      if (placeId === 4) return new Reply('Unknown', { status: 404 })
      if (placeId === 5) return new Reply('Slow', { status: 429 })
      return good({ universeId: 500 + placeId })
    }
    if (
      (key === place || key === meshKey) &&
      [
        '/place-version-history-api/v1/32/history',
        '/place-version-history-api/v1/' + PLACE + '/history',
      ].includes(u.pathname)
    )
      return good({ placeVersions: [{ version: '14' }, { version: '16' }, { version: '15' }] })
    if (key === assets && u.pathname === '/assets/v1/assets' && req.method === 'POST') {
      const form = await req.formData()
      trace.form = JSON.parse(form.get('request'))
      trace.size = form.get('fileContent').size
      if (trace.form.displayName === 'Missing image reply') return new Reply('Unavailable', { status: 503 })
      return good({ path: 'operations/image1' })
    }
    if (key === assets && u.pathname === '/assets/v1/operations/image1')
      return good({ done: true, response: { assetType: 'Image', assetId: 981 } })
    const base = u.pathname.includes('/places/' + PLACE + '/')
      ? 'universes/' + UNIVERSE + '/places/' + PLACE + '/versions/16'
      : 'universes/21/places/32/versions/16'
    if (
      (key === place || key === meshKey) &&
      u.pathname === '/cloud/v2/' + base + '/luau-execution-session-tasks' &&
      req.method === 'POST'
    ) {
      const { script } = await req.json()
      const path = base + '/luau-execution-sessions/now/tasks/' + (tasks.size + 1)
      const config = JSON.parse(
        Buffer.from(script.match(/buffer.fromstring\("([^"]+)"\)/)[1], 'base64').toString('utf8'),
      )
      trace.script = script
      trace.config = config
      if (config.name === 'Dropped response' && script.includes('SavePlaceAsync'))
        return new Reply('Accepted upstream but response interrupted', { status: 502 })
      const result = script.includes('local sandbox')
        ? { oldCount: 66, nextZ: 11 }
        : script.includes('CreateAssetAsync')
          ? { mesh: '987' }
          : config.review
            ? { unchanged: true, absent: config.withdraw, z: config.archive ? 11 : 2 }
            : config.archive
              ? { z: 11 }
              : { z: 2 }
      if (script.includes('SerializeInstancesAsync')) {
        result.inspection = {
          validator: 'passed',
          file: simulatedFile.toString('base64'),
          length: simulatedFile.length,
        }
      }
      tasks.set(
        '/cloud/v2/' + path,
        nextFailure
          ? { state: 'FAILED', error: { message: 'TEMPLATE_MISSING' } }
          : { state: 'COMPLETE', output: { results: [{ done: true, ...result }] } },
      )
      nextFailure = false
      return good({ path })
    }
    if ((key === place || key === meshKey) && tasks.has(u.pathname)) {
      if (dropCheckResult) {
        dropCheckResult = false
        return new Reply('Temporary interruption', { status: 503 })
      }
      return good(tasks.get(u.pathname))
    }
  }
  return new Reply('Blocked mock request', { status: 403 })
}
const send = (name, body, extra = {}, cookie = session, worker = app) =>
  worker.dispatchFetch(site + '/api/' + name, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      origin: site,
      'x-rayro': 'studio',
      'Content-Type': body instanceof Uint8Array ? 'application/octet-stream' : 'application/json',
      cookie,
      ...extra,
    },
    body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
  })
const json = async (...args) => {
  const reply = await send(...args)
  const value = await reply.json()
  expect(reply.status, JSON.stringify(value.error)).toBe(200)
  return value
}
const readCookie = (r) => r.headers.get('set-cookie').split(';')[0]
async function testServer(outboundService = fake) {
  const bundle = await build({
    entryPoints: ['worker/index.ts'],
    bundle: true,
    format: 'esm',
    write: false,
    external: ['cloudflare:workers'],
    platform: 'browser',
    loader: { '.luau': 'text' },
  })
  const server = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-09-01',
      durableObjects: { STUDIO: { className: 'Studio', useSQLite: true } },
      bindings: {
        VIDEO_OAUTH_CLIENT: '9876543210987654321',
        VIDEO_OAUTH_SECRET: 'test-secret-server-only',
        VIDEO_ORIGIN: site,
        VIDEO_REDIRECT: 'https://studio.rayro.moe/video/authorize',
        ACCESS_HASH: createHash('sha256').update(owner).digest('base64'),
        VAULT_KEY: randomBytes(32).toString('base64'),
        STUDIO_REMOTE: JSON.stringify({ url: 'https://fake.us-east.modal.run/', secret: remoteSigning }),
        RENDER_SERVICE: JSON.stringify({
          url: 'https://fake-video.eu.modal.run/',
          origin: 'https://rayro-atelier.tests.workers.dev',
          secret: videoSigning,
        }),
      },
      outboundService,
    }),
  )
  await server.ready
  return server
}
beforeAll(async () => {
  app = await testServer()
  const login = await send('login', { code: owner })
  expect(login.status).toBe(200)
  session = readCookie(login)
  expect(login.headers.get('set-cookie')).toMatch(/__Host-rayro=.*HttpOnly; SameSite=Strict; Secure/)
}, 30000)
afterAll(async () => {
  await app?.dispose()
})
test('sessions, cross-origin rejection and private installation', async () => {
  expect((await send('session', undefined, {}, '')).status).toBe(401)
  expect((await send('file/r6-studio', undefined, {}, '')).status).toBe(401)
  expect((await send('pair', {}, { origin: 'https://other.example' })).status).toBe(403)
  expect((await send('pair', {}, { 'x-rayro': '' })).status).toBe(403)
  expect((await send('library', { masks: [], template: '1' })).status).toBe(403)
  expect(await json('library', { masks: [], template: '1' }, { 'X-Rayro-Owner': owner })).toEqual({
    count: 0,
  })
  const old = await json('pair', {}),
    fresh = await json('pair', {})
  expect((await send('login', { code: old.code })).status).toBe(401)
  const both = await Promise.all([send('login', { code: fresh.code }), send('login', { code: fresh.code })])
  expect(both.map((r) => r.status).sort()).toEqual([200, 401])
  const paired = readCookie(both.find((r) => r.ok))
  expect((await send('session', undefined, {}, paired)).status).toBe(200)
  await json('logout', {}, {}, paired)
  expect((await send('session', undefined, {}, paired)).status).toBe(401)
})
test('local recovery uses distinct temporary keys per device and editor', async () => {
  const path = 'recovery-key?space=montage'
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  expect((await send(path, undefined, { 'x-rayro': '' })).status).toBe(403)
  expect((await send('recovery-key?space=anything')).status).toBe(400)
  expect((await send(path, {})).status).toBe(404)
  const response = await send(path)
  expect(response.headers.get('cache-control')).toContain('no-store')
  const first = await response.json()
  expect(Object.keys(first).sort()).toEqual(['key', 'scope'])
  expect(atob(first.scope)).toHaveLength(16)
  expect(atob(first.key)).toHaveLength(32)
  expect(await json(path)).toEqual(first)
  const other = await json('recovery-key?space=atelier')
  expect(other.scope).not.toEqual(first.scope)
  expect(other.key).not.toEqual(first.key)
  const { code } = await json('pair', {})
  const phone = readCookie(await send('login', { code }))
  const second = await json(path, undefined, {}, phone)
  expect(second.scope).not.toEqual(first.scope)
  expect(second.key).not.toEqual(first.key)
  await json('logout', {}, {}, phone)
  expect((await send(path, undefined, {}, phone)).status).toBe(401)
  expect(await json(path)).toEqual(first)
})
test('one device can be signed out without disclosing session credentials or closing the current session', async () => {
  const invite = await json('pair', {})
  const second = await send(
    'login',
    { code: invite.code },
    { 'user-agent': 'Mozilla/5.0 (iPhone) Safari/605.1.15' },
    '',
  )
  const paired = readCookie(second)
  const orphan = await json('pair', {}, {}, paired)
  const devices = await json('devices')
  expect(devices).toHaveLength(2)
  expect(devices[0]).toMatchObject({ method: 'code', current: true })
  expect(devices[1]).toMatchObject({ method: 'qr', current: false, label: 'iPhone · Safari' })
  expect(Object.keys(devices[1]).sort()).toEqual(['current', 'expires', 'id', 'label', 'method'])
  expect(JSON.stringify(devices)).not.toContain(paired.split('=')[1])
  expect((await send('devices', undefined, {}, '')).status).toBe(401)
  expect((await send('devices', { revoke: devices[0].id, confirm: true })).status).toBe(409)
  expect((await send('devices', { revoke: devices[1].id })).status).toBe(400)
  expect(await json('devices', { revoke: devices[1].id, confirm: true })).toEqual([devices[0]])
  expect((await send('session', undefined, {}, paired)).status).toBe(401)
  expect((await send('login', { code: orphan.code })).status).toBe(401)
  expect((await send('session')).status).toBe(200)
})
function transfer(command, body, access = command.access) {
  return send('desktop/files?id=' + command.session, body, { Authorization: 'Bearer ' + access }, '')
}
test('disposable Studio is bound to the initiating browser, validates the file and signs only fixed commands', async () => {
  const start = { action: 'start', item: 'template', confirm: true }
  expect((await send('desktop', start, {}, '')).status).toBe(401)
  expect((await send('desktop', start)).status).toBe(403)
  await json('profile', { ...profile, universe: UNIVERSE, place: PLACE })
  expect((await send('desktop', start)).status).toBe(409)
  expect((await send('desktop', { ...start, confirm: false })).status).toBe(400)
  await json('verify', { inspect: true })
  await json('verify')
  expect(await json('desktop')).toMatchObject({ phase: 'off', template: true, supported: true })
  expect((await send('desktop', { ...start, additional: [randomUUID()] })).status).toBe(400)
  expect((await send('desktop', { ...start, item: randomUUID(), additional: [{}] })).status).toBe(400)
  expect(
    (
      await send('desktop', {
        ...start,
        item: randomUUID(),
        additional: Array.from({ length: 6 }, () => randomUUID()),
      })
    ).status,
  ).toBe(400)
  const second = readCookie(await send('login', { code: owner }))
  const both = await Promise.all([
    send('desktop', { ...start, file: 'replaced', mesh: '7', script: 'ignored' }),
    send('desktop', start),
  ])
  expect(both.map((r) => r.status).sort()).toEqual([200, 409])
  expect(await json('desktop')).toMatchObject({ phase: 'preparing', stage: 'waiting' })
  const pendingDesk = await json('desktop')
  expect(pendingDesk.queueUntil).toBeUndefined()
  expect(pendingDesk.until - pendingDesk.started).toBeLessThan(60000)
  await new Promise((resolve) => setTimeout(resolve, 2200))
  expect((await json('desktop', undefined, {}, second)).phase).toBe('occupied')
  expect(remoteCalls).toHaveLength(1)
  const first = remoteCalls[0]
  expect(Object.keys(first).sort()).toEqual(['access', 'action', 'minutes', 'session'])
  expect(first.minutes).toBe(24)
  expect(first.access).toMatch(/^[a-zA-Z0-9_-]{43}$/)
  expect(JSON.stringify(pendingDesk)).not.toContain(first.access)
  expect((await transfer(first, undefined, 'h'.repeat(43))).status).toBe(401)
  expect((await send('desktop/files?id=' + first.session)).status).toBe(401)
  expect((await transfer(first, {})).status).toBe(409)
  expect(await (await transfer(first)).json()).toEqual({
    session: first.session,
    file: simulatedFile.toString('base64'),
    mesh: MESH,
    image: TEMPLATE,
    name: 'template',
    description: '',
  })
  expect((await transfer(first, {})).status).toBe(200)
  expect((await transfer(first)).status).toBe(401)
  const status = await json('desktop')
  expect(status.phase).toBe('open')
  expect(status.queueUntil).toBeUndefined()
  expect(status.allocatedAt).toBeLessThan(status.serverTime)
  expect(status.until - status.serverTime).toBeLessThanOrEqual(720000)
  expect(JSON.stringify(status)).not.toContain(remoteAccess)
  expect(JSON.stringify(status)).not.toContain(remoteSigning)
  const again = await json('session')
  expect(again.returnToStudio).toBe(JAPAN)
  expect(JSON.stringify(again)).not.toContain(status.ticket)
  expect((await json('session', undefined, {}, second)).returnToStudio).toBeUndefined()
  expect(await json('desktop', undefined, {}, second)).toMatchObject({ phase: 'occupied' })
  expect((await json('desktop', undefined, {}, second)).ticket).toBeUndefined()
  expect((await json('desktop', undefined, {}, second)).allocatedAt).toBeUndefined()
  expect((await send('desktop/socket')).status).toBe(403)
  expect(
    (await send('desktop/socket', undefined, { origin: 'https://unrelated.example', upgrade: 'websocket' }))
      .status,
  ).toBe(403)
  expect((await send('desktop/socket', undefined, { upgrade: 'websocket' }, second)).status).toBe(403)
  expect(remoteCalls).toEqual([
    {
      action: 'start',
      session: status.ticket,
      access: first.access,
      minutes: 24,
    },
    { action: 'status', session: status.ticket },
  ])
  const stop = { action: 'stop', ticket: status.ticket }
  expect((await send('desktop', stop, {}, second)).status).toBe(409)
  expect((await json('desktop', stop)).phase).toBe('off')
  expect((await json('session')).returnToStudio).toBeUndefined()
  expect(remoteCalls.at(-1)).toEqual({ action: 'stop', session: status.ticket })
  const resumed = await json('desktop', start, {}, second)
  expect(resumed.phase).toBe('preparing')
  expect((await send('desktop', stop, {}, second)).status).toBe(409)
  await json('logout', {}, {}, second)
  expect(remoteCalls.at(-1)).toEqual({ action: 'stop', session: resumed.ticket })
  expect((await transfer(remoteCalls.at(-2))).status).toBe(401)
  expect((await json('desktop')).phase).toBe('off')
  const prior = (await json('desktop')).remaining
  simulateUpgrade = true
  try {
    const unavailable = await json('desktop', start)
    expect(unavailable).toMatchObject({ phase: 'off', updating: true, remaining: prior })
    const msg = remoteCalls.at(-1)
    expect((await transfer(msg)).status).toBe(401)
    expect((await send('desktop/check', undefined, {}, '')).status).toBe(401)
    expect(await json('desktop/check')).toEqual({ updating: true })
  } finally {
    simulateUpgrade = false
  }
})
test('profile secrets, scoping and dry inspection', async () => {
  expect(
    (await send('profile', { ...profile, credentials: { assets: '.ROBLOSECURITY=DO-NOT-SHARE' } })).status,
  ).toBe(400)
  const out = await json('profile', profile)
  expect(out.group).toBe(JAPAN)
  expect(out.place).toBe('32')
  expect((await json('desktop')).supported).toBe(false)
  expect(out.keys).toMatchObject({ place: true, market: true, assets: true, sales: false })
  for (const secret of [assets, market, place])
    expect(JSON.stringify(await json('session'))).not.toContain(secret)
  expect(await json('verify', { inspect: true })).toEqual({ version: '16', pending: true })
  expect(await json('verify')).toMatchObject({ pending: false, nextZ: 11, archiveCount: 66 })
  expect(requests.find((r) => r.script).script).not.toContain('SavePlaceAsync')
  expect(requests.find((r) => r.script).script).toContain('DeserializeInstancesAsync')
  const file = await send('accessory?id=template')
  expect(file.headers.get('Content-Disposition')).toContain('template.rbxm')
  expect(Buffer.from(await file.arrayBuffer())).toEqual(simulatedFile)
  expect((await send('accessory?id=template', undefined, {}, '')).status).toBe(401)
})
const tiny = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
)

test('only signed-in creation of a new PNG and polling its own result can use the image key', async () => {
  const withData = new Uint8Array(tiny.length + 4)
  withData.set(tiny)
  const badCrc = tiny.slice()
  badCrc[43] ^= 0x11
  const wrongHeader = tiny.slice()
  wrongHeader[7] = 0xff
  const tooWide = tiny.slice()
  new DataView(tooWide.buffer).setUint32(16, 3000)
  for (const payload of [withData, badCrc, wrongHeader, tooWide, tiny.slice(0, -12)]) {
    expect((await send('file/' + randomUUID(), payload)).status).toBe(400)
  }
  expect((await send('3d?id=999')).ok).toBe(false)
  expect((await send('asset?id=999')).ok).toBe(false)
  expect(requests.some((r) => r.key === assets)).toBe(false)
  const out = await json('profile', { ...profile, credentials: { catalog } })
  expect(out.keys).toMatchObject({ catalog: true, assets: true })
  expect(JSON.stringify(await json('session'))).not.toContain(catalog)
  await send('asset?id=999')
  await send('3d?id=999')
  expect(requests.some((r) => r.key === catalog && r.host === 'apis.roblox.com')).toBe(true)
  expect(requests.some((r) => r.key === catalog && r.host === 'thumbnails.roblox.com')).toBe(true)
  expect(requests.some((r) => r.key === assets)).toBe(false)
})
test('preserves place and universe when Roblox withholds the title and retries transient failures', async () => {
  const names = await json('games?ids=1,2,3,4,5')
  expect(names).toHaveLength(4)
  expect(names[0]).toMatchObject({ place: '1', universe: '501', name: 'Lac' })
  for (const i of [1, 2])
    expect(names[i]).toMatchObject({
      place: String(i + 1),
      universe: String(501 + i),
      name: '',
      unavailable: 'title',
    })
  expect(names[3]).toMatchObject({ place: '4', name: '', universe: '', unavailable: 'place' })
  const start = requests.length
  await json('games?ids=1,2,3,4,5')
  expect(requests.slice(start).map((r) => r.path)).toEqual(['/universes/v1/places/5/universe'])
})
test('a public group card can omit its count, is reused on save and never accepts a different group ID', async () => {
  const group = '40215097'
  const preview = () => json('profile-preview?group=' + group)
  const [one, two] = await Promise.all([preview(), preview()])
  expect(one).toEqual({ id: group, groupName: 'Public', icon: '', members: 0 })
  expect(two).toEqual(one)
  expect((await json('profile', { group, expectedVersion: 0 })).groupName).toBe('Public')
  expect((await json('profile', { group, name: 'B', expectedVersion: 1 })).name).toBe('B')
  expect(await preview()).toEqual(one)
  expect([previewV1, previewV2]).toEqual([1, 1])
  expect((await send('profile-preview?group=40215099')).status).toBe(400)
  expect((await send('profile', { group: '40215099', expectedVersion: 0 })).status).toBe(400)
})
test('group preview creates nothing and a second device cannot overwrite a newer profile or remove a key', async () => {
  const group = '40215092'
  const path = 'profile-preview?group=' + group
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  expect((await send('profile-preview?group=abc')).status).toBe(400)
  const old = await json('session')
  const saved = old.profiles.find((p) => p.id === JAPAN)
  expect(await json('profile-preview?group=' + JAPAN)).toEqual({
    id: JAPAN,
    groupName: saved.groupName,
    icon: saved.icon,
    members: saved.members,
  })
  expect(await json(path)).toEqual({ id: group, groupName: 'Tests', icon: '', members: 7 })
  expect(await json('session')).toEqual(old)
  const base = { group, name: 'Équipe', expectedVersion: 0 }
  const created = await json('profile', base)
  expect(created.settingsVersion).toBe(1)
  expect((await send('profile', base)).status).toBe(409)
  const value = { group, expectedVersion: 1, credentials: { assets: 'mockaccess' + randomUUID() } }
  const replies = await Promise.all([
    send('profile', { ...value, name: 'Montagne' }),
    send('profile', { ...value, name: 'Mer' }),
  ])
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
  const winner = await replies.find((r) => r.ok).json()
  expect(winner.keys.assets).toBe(true)
  expect(winner.settingsVersion).toBe(2)
  expect(
    (await send('profile', { group, expectedVersion: 1, credentials: { assets: null }, timeZone: 'UTC' }))
      .status,
  ).toBe(409)
  expect((await json('session')).profiles.find((p) => p.group === group)).toEqual(winner)
  const zone = await json('profile', { group, expectedVersion: 2, timeZone: 'UTC' })
  expect(zone.settingsVersion).toBe(3)
  expect(zone.keys.assets).toBe(true)
})
test('groups stay independent, overlapping reports enrich a pseudonym only once', async () => {
  expect((await send('sales/view', undefined, {}, '')).status).toBe(401)
  expect((await send('sales/view', {})).status).toBe(404)
  const empty = await json('sales/view')
  expect(empty).toMatchObject({ format: 1, version: 0, lines: [] })
  const t = Date.parse('2026-03-08T10:00:00Z')
  const sale = {
    name: 'Mask',
    buyer: '1323456697',
    item: '25152',
    at: t,
    net: 27,
    source: 'Marketplace',
    status: 'held',
  }
  expect(await json('sales', [sale, sale])).toMatchObject({ count: 2, added: 1 })
  const held = await json('sales/view?version=' + empty.version)
  expect(decodeSalesView(held)[0].status).toBe('held')
  expect(await json('sales/view?version=' + held.version)).toEqual({
    format: 'unchanged',
    version: held.version,
  })
  const other = { ...sale, at: t + 5000, price: 65, status: 'released', source: 'Jeu', location: '78' }
  expect(await json('sales', [other])).toMatchObject({ added: 0, updated: 1 })
  expect(await json('sales', [sale, other])).toMatchObject({ added: 0, updated: 0 })
  const entries = await json('sales')
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({
    price: 65,
    status: 'released',
    location: '78',
    source: 'Jeu',
    at: t + 5000,
  })
  expect(JSON.stringify(entries)).not.toContain(sale.buyer)
  const response = await send('sales/view?version=' + held.version)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  const released = await response.json()
  expect(released.version).toBeGreaterThan(held.version)
  expect(decodeSalesView(released)[0]).toMatchObject({ status: 'released', price: 65, location: '78' })
  for (const id of [sale.buyer, entries[0].id, entries[0].buyer])
    expect(JSON.stringify(released)).not.toContain(id)
  await json('profile', { group: '8' })
  expect(await json('sales?p=8')).toEqual([])
  expect(await json('sales/view?p=8')).toEqual(empty)
  expect((await send('sales/view?p=812000')).status).toBe(404)
  expect(await json('sales/view')).toEqual(released)
})
test('delayed accounting rows match once and cannot swallow a second purchase', async () => {
  const at = Date.parse('2026-03-10T20:20:00Z')
  const feed = { name: 'A', buyer: '120000', item: '770001', at, net: 27, source: 'Autre', status: 'held' }
  const csv = { ...feed, price: 90, at: at + 350308, source: 'Jeu', location: '19', status: 'released' }
  expect(await json('sales', [csv, feed])).toMatchObject({ added: 1 })
  expect(await json('sales', [feed, csv])).toMatchObject({ added: 0, updated: 0 })
  expect(await json('sales', [{ ...feed, at: at + 40000 }])).toMatchObject({ added: 1 })
  const purchases = (await json('sales')).filter((t) => t.item === feed.item)
  expect(purchases).toHaveLength(2)
  expect(purchases[0]).toMatchObject({
    at: csv.at,
    price: 90,
    source: 'Jeu',
    location: '19',
    status: 'released',
  })
  const b = { ...feed, item: '770002' }
  expect(await json('sales', [b, { ...b, at: at + 40000 }, { ...csv, item: b.item }])).toMatchObject({
    added: 3,
  })
  expect(
    await json('sales', [
      { ...feed, item: '770003' },
      { ...csv, item: '770003', at: at + 600001 },
    ]),
  ).toMatchObject({ added: 2 })
})
test('manual duplicate decisions are scoped, reversible and preserve the more complete statement', async () => {
  const at = Date.parse('2026-03-08T11:11:00Z')
  const row = { item: '69001', name: 'A', buyer: '12345', net: 12, at, source: 'Autre', status: 'held' }
  const items = async () => (await json('sales')).filter((t) => t.item === row.item)
  await json('sales', [
    row,
    { ...row, at: at + 25000 },
    { ...row, source: 'Jeu', location: '6520', price: 40, at: at + 100000 },
  ])
  const [statement, other, feed] = await items()
  expect(await items()).toHaveLength(3)
  const visible = await json('sales/view')
  const pairs = (view) =>
    matches(decodeSalesView(view))
      .filter((x) => x.feed.item === row.item)
      .map((x) => [x.statement.id, x.feed.id])
  expect(pairs(visible)).toEqual([
    [statement.id, other.id],
    [statement.id, feed.id],
  ])
  const pair = { action: 'link', statement: statement.id, feed: feed.id, confirm: true }
  expect((await send('sales/links', { ...pair, confirm: false })).status).toBe(400)
  expect((await send('sales/links', { ...pair, statement: other.id })).status).toBe(409)
  await json('profile', { group: '9' })
  expect((await send('sales/links?p=9', pair)).status).toBe(404)
  expect(await json('sales/links', pair)).toEqual({ ok: true })
  const hidden = await json('sales/view?version=' + visible.version)
  expect(pairs(hidden)).toEqual([])
  const groupRows = decodeSalesView(hidden).filter((x) => x.item === row.item)
  expect(groupRows).toHaveLength(2)
  expect(groupRows[0].linked).toBe(true)
  expect((await send('sales/links', { ...pair, feed: other.id })).status).toBe(409)
  expect(await items()).toHaveLength(2)
  expect((await items())[0]).toMatchObject({ linked: true, location: '6520', price: 40 })
  expect(await json('sales', [row])).toMatchObject({ added: 0, updated: 0 })
  expect(await json('sales/links')).toHaveLength(1)
  await json('sales/links', { ...pair, action: 'unlink' })
  expect(pairs(await json('sales/view?version=' + hidden.version))).toEqual(pairs(visible))
  expect(await items()).toHaveLength(3)
  expect(await json('sales/links')).toEqual([])
})
test('completed month cross-check is order independent, reversible and scoped to one group', async () => {
  await json('profile', { group: '313' })
  const group = '312'
  await json('profile', { group })
  const sales = 'sales?p=' + group,
    endpoint = 'sales/reports?p=' + group
  const base = { name: 'A', kind: 'FaceAccessory', net: 27, buyer: '1001', source: 'Autre', status: 'other' }
  const at = Date.UTC(2025, 4, 7)
  const old = [
    { ...base, at, item: '701' },
    { ...base, at: at + 50000, item: '702' },
    { ...base, at: at + 50000, item: '703' },
  ]
  const official = old.map((r, i) => ({
    ...r,
    source: 'Jeu',
    location: '123',
    status: 'released',
    price: 80,
    buyer: i === 0 ? '1001' : '1002',
    at: r.at + [644930, 1022, 8000][i],
  }))
  await json(sales, [...old, ...official])
  const rows = await json(sales)
  expect(rows.length).toBe(6)
  const proof = await monthlyStatement('Sales_Group312_2025-05.csv (2).zip', group, official)
  expect(proof.month).toBe('2025-05')
  expect(await monthlyStatement('Sales_Group12_2025-05.csv.zip', group, official)).toBeUndefined()
  expect(await monthlyStatement('Sales_Group312_2025-06.csv.zip', group, official)).toBeUndefined()
  const check = { action: 'check', ...proof }
  const prefer = { action: 'prefer', ...proof, confirm: true }
  expect((await send(endpoint, prefer)).status).toBe(409)
  expect((await send(endpoint, { ...check, signature: '0'.repeat(64) })).status).toBe(409)
  expect((await send('sales/reports?p=313', check)).status).toBe(409)
  const report = await json(endpoint, check)
  expect(report.count).toBe(3)
  expect(report.net).toBe(81)
  expect(report.candidates).toHaveLength(2)
  expect(JSON.stringify(report)).not.toContain('buyer')
  expect((await send(endpoint, { ...prefer, confirm: false })).status).toBe(409)
  const snapshot = 'sales/view?p=' + group
  const before = await json(snapshot)
  expect(decodeSalesView(before)).toHaveLength(6)
  expect((await json(endpoint, prefer)).preferred).toBe(true)
  const preferred = await json(snapshot + '&version=' + before.version)
  expect(
    decodeSalesView(preferred)
      .map((x) => x.item)
      .sort(),
  ).toEqual(['701', '702', '703', '703'])
  expect((await json(sales)).map((x) => x.item).sort()).toEqual(['701', '702', '703', '703'])
  expect((await json(endpoint, check)).preferred).toBe(true)
  expect(await json(sales, [...old, ...official])).toMatchObject({ added: 0, updated: 0 })
  expect(await json(sales)).toHaveLength(4)
  await json(endpoint, { action: 'restore', month: proof.month, confirm: true })
  expect(await json(sales)).toEqual(rows)
  expect(decodeSalesView(await json(snapshot + '&version=' + preferred.version))).toEqual(
    decodeSalesView(before),
  )
  const sameTime = rows.filter((s) => s.at === at + 50000)
  expect(sameTime).toHaveLength(2)
  const page = await json(
    sales + '&before=' + sameTime[0].at + '&after=' + encodeURIComponent(sameTime[0].id),
  )
  expect(page).toEqual(rows.slice(rows.findIndex((r) => r.id === sameTime[0].id) + 1))
  expect(page[0].id).toBe(sameTime[1].id)
  expect((await send(sales + '&before=123&after=bad')).status).toBe(400)
  expect((await send(sales + '&before=5&offset=2&after=' + encodeURIComponent(rows[0].id))).status).toBe(400)
})

test('file chunking across a row boundary, suffix ranges and immutability', async () => {
  const id = randomUUID(),
    raw = new Uint8Array(2_050_000)
  raw.set(new TextEncoder().encode('RIFF'))
  raw.set([17, 21, 34, 55], 799998)
  raw.set([9, 8, 7], raw.length - 3)
  await json('file/' + id + '?type=audio', raw)
  const slice = await send('file/' + id, undefined, { range: 'bytes=799998-800001' })
  expect(slice.status).toBe(206)
  expect(slice.headers.get('Content-Type')).toBe('audio/wav')
  expect(slice.headers.get('Content-Range')).toBe('bytes 799998-800001/2050000')
  expect([...new Uint8Array(await slice.arrayBuffer())]).toEqual([17, 21, 34, 55])
  const last = await send('file/' + id, undefined, { range: 'bytes=-3' })
  expect([...new Uint8Array(await last.arrayBuffer())]).toEqual([9, 8, 7])
  expect((await send('file/' + id, undefined, { range: 'bytes=3000000-' })).status).toBe(416)
  expect((await send('file/' + id + '?type=audio', raw)).status).toBe(409)
})
test('optimistic updates and deletion of a cloud film', async () => {
  const film = { id: randomUUID(), name: 'Portrait', data: { clips: [clip()], format: '9:16' } }
  const saved = await json('projects', film)
  expect(saved.version).toBe(1)
  expect((await send('projects', film)).status).toBe(409)
  expect((await json('projects'))[0].data).toEqual(film.data)
  await json('projects', { id: film.id, version: 1, remove: true })
  expect(await json('projects')).toEqual([])
})
test('no accidental release or scheduling another group or already on sale', async () => {
  const start = Date.now() + 3600_000
  for (const id of ['222', '333', '444'])
    expect((await send('market', { confirm: JAPAN, id, start })).status).toBe(400)
  expect((await send('market', { confirm: '8', id: '111', start })).status).toBe(400)
  expect((await send('market', { confirm: JAPAN, id: '111', start: Date.now() })).status).toBe(400)
  expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  expect(await json('market', { confirm: JAPAN, id: '111', start })).toEqual({ name: 'Mask', start })
  expect(requests.filter((r) => r.method === 'PATCH').map((r) => r.data)).toEqual([
    { onSaleTime: new Date(start).toISOString() },
  ])
})
const newJob = () => ({
  id: randomUUID(),
  action: 'create',
  name: 'Mask',
  image: '12',
  description: 'Go',
  autoArchive: false,
})
test('draft, idempotency, invalid schedule, changing a date, cancellation and ownership', async () => {
  const job = { ...newJob(), draft: true }
  expect((await json('jobs', job)).step).toBe('draft')
  expect((await json('jobs', job)).step).toBe('draft')
  const launch = { action: 'launch', id: job.id }
  for (const due of [null, '', 0, Date.now() - 1, Date.now() + 400 * 86400_000])
    expect((await send('jobs', { ...launch, due })).status).toBe(400)
  expect((await send('jobs?p=8', launch)).status).toBe(404)
  expect((await json('jobs', { ...launch, due: Date.now() + 60000 })).step).toBe('scheduled')
  const due = Date.now() + 120000
  expect((await json('jobs', { id: job.id, action: 'reschedule', due })).due).toBe(due)
  expect((await json('jobs', { id: job.id, action: 'cancel' })).step).toBe('cancelled')
})
test('multiple PNGs enter the queue atomically and two requests schedule each accessory only once', async () => {
  const count = (await json('jobs')).length
  const files = [randomUUID(), randomUUID(), randomUUID()]
  const blue = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgNdr7HwADKAH0M6ZUEQAAAABJRU5ErkJggg==',
      'base64',
    ),
  )
  for (const [i, file] of files.entries()) await json('file/' + file, i === 1 ? blue : tiny)
  const t = Date.now() + 3600_000
  const a = { id: randomUUID(), texture: files[0], name: 'Lune', description: 'Lot', due: t }
  const b = { id: randomUUID(), texture: files[1], name: 'Soleil', description: '', due: t + 1000 }
  const batch = {
    id: randomUUID(),
    profile: JAPAN,
    place: profile.place,
    universe: profile.universe,
    items: [a, b],
    autoArchive: true,
    draft: false,
  }
  expect((await send('jobs/batch', batch, {}, '')).status).toBe(401)
  expect((await send('jobs/batch', { ...batch, profile: '8' })).status).toBe(409)
  for (const update of [
    { texture: files[2] },
    { texture: randomUUID() },
    { id: a.id },
    { name: ' lune ' },
    { due: 1 },
  ]) {
    const res = await send('jobs/batch', { ...batch, items: [a, { ...b, ...update }] })
    expect([400, 404, 409]).toContain(res.status)
    expect(await json('jobs')).toHaveLength(count)
  }
  const both = await Promise.all([json('jobs/batch', batch), json('jobs/batch', batch)])
  expect(both[0]).toEqual(both[1])
  expect(both[0]).toHaveLength(2)
  expect((await json('jobs')).length).toBe(count + 2)
  expect(both[0][0]).toMatchObject({
    name: 'Lune',
    step: 'scheduled',
    due: t,
    batch: { id: batch.id, index: 1, count: 2 },
  })
  expect((await send('jobs/batch', { ...batch, items: [b, a] })).status).toBe(409)
  const plan = {
    profile: JAPAN,
    place: profile.place,
    universe: profile.universe,
    batch: batch.id,
    id: randomUUID(),
    action: 'later',
    items: both[0].map((j, i) => ({ id: j.id, current: j.step, due: j.due, next: t + 86400000 * (i + 1) })),
  }
  const [aa, bb] = plan.items
  expect((await send('jobs/plan', plan, {}, '')).status).toBe(401)
  expect((await send('jobs/plan?p=8', plan)).status).toBe(409)
  for (const invalid of [
    { items: [] },
    { batch: randomUUID() },
    { place: '888' },
    { items: [bb, aa] },
    { items: [aa, aa] },
    { items: [aa, { ...bb, current: 'draft' }] },
    { items: [aa, { ...bb, due: bb.due - 1 }] },
    { items: [aa, { ...bb, next: 1 }] },
    { items: [aa, { ...bb, next: undefined }] },
    { action: 'draft' },
  ]) {
    expect([400, 409]).toContain((await send('jobs/plan', { ...plan, ...invalid })).status)
    expect((await json('jobs')).find((j) => j.id === aa.id).due).toBe(t)
  }
  const replies = await Promise.all([json('jobs/plan', plan), json('jobs/plan', plan)])
  expect(replies[0]).toEqual(replies[1])
  expect(replies[0].map((j) => j.due)).toEqual([aa.next, bb.next])
  expect((await send('jobs/plan', { ...plan, id: randomUUID() })).status).toBe(409)
  expect((await send('jobs/plan', { ...plan, items: [aa] })).status).toBe(409)
  const pause = {
    ...plan,
    id: randomUUID(),
    action: 'draft',
    items: [{ id: aa.id, current: 'scheduled', due: aa.next }],
  }
  const [paused] = await json('jobs/plan', pause)
  expect(paused.step).toBe('draft')
  expect((await json('jobs/plan', plan)).map((j) => j.step)).toEqual(['draft', 'scheduled'])
  const beginAgain = {
    ...plan,
    id: randomUUID(),
    items: [
      { id: aa.id, current: 'draft', due: paused.due, next: t },
      { id: bb.id, current: 'scheduled', due: bb.next, next: t + 1000 },
    ],
  }
  const restarted = await json('jobs/plan', beginAgain)
  expect(restarted.map((j) => j.due)).toEqual([t, t + 1000])
  expect(restarted.every((j) => j.step === 'scheduled')).toBe(true)
  expect((await json('jobs')).length).toBe(count + 2)
  for (const row of both[0]) await json('jobs', { id: row.id, action: 'cancel' })
  expect((await json('jobs/plan', beginAgain)).every((j) => j.step === 'cancelled')).toBe(true)
  expect((await send('jobs/plan', { ...plan, id: randomUUID() })).status).toBe(409)
  expect((await json('jobs/batch', batch)).every((j) => j.step === 'cancelled')).toBe(true)
  expect(requests.some((r) => r.form)).toBe(false)
})

const lookup = async (id) => (await json('jobs')).find((j) => j.id === id)
const until = async (id, step) => {
  await expect.poll(async () => (await lookup(id)).step, { timeout: 48000, interval: 600 }).toBe(step)
  return lookup(id)
}
const ugcProfile = { ...profile, universe: UNIVERSE, place: PLACE }
test('workshop time zone persists per group and cannot move an existing preparation', async () => {
  const server = await testServer()
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body) => json(name, body, {}, c, server)
    const update = (timeZone) => data('profile', { ...ugcProfile, timeZone })
    const zone = async () => (await data('session')).profiles.find((p) => p.id === JAPAN)?.timeZone
    await update('Europe/Paris')
    expect(await zone()).toBe('Europe/Paris')
    const due = Date.now() + 3600_000
    const job = await data('jobs', { ...newJob(), due })
    await update('Asia/Tokyo')
    await update(undefined)
    expect(await zone()).toBe('Asia/Tokyo')
    for (const bad of ['UTC+2', 'Europe/Unknown', null, []])
      expect((await send('profile', { ...ugcProfile, timeZone: bad }, {}, c, server)).status).toBe(400)
    expect(await zone()).toBe('Asia/Tokyo')
    await update('UTC')
    expect(await zone()).toBe('UTC')
    await update('')
    expect(await zone()).toBe('')
    expect((await data('jobs')).find((j) => j.id === job.id)).toMatchObject({ due, step: 'scheduled' })
    await data('jobs', { id: job.id, action: 'cancel' })
  } finally {
    await server.dispose()
  }
})
test('real Durable Object alarms serialize preparation, only archive after confirmation, stop if the template is absent', async () => {
  await json('profile', ugcProfile)
  const id = randomUUID()
  await json('file/' + id, tiny)
  const job = { ...newJob(), texture: id, image: undefined, due: Date.now() + 1500 }
  const job2 = { ...newJob(), due: job.due + 500 }
  await json('jobs', job)
  await json('jobs', job2)
  expect((await lookup(job.id)).step).toBe('scheduled')
  expect(requests.some((r) => r.form)).toBe(false)
  const ready = await until(job.id, 'ready')
  expect(ready.image).toBe('981')
  expect(ready.imageCreated).toBe(true)
  expect(ready.verifiedVersion).toBe('16')
  expect(ready.inspection).toEqual({ validator: 'passed', bytes: simulatedFile.length })
  const download = await send('accessory?id=' + ready.id)
  expect(download.headers.get('Content-Disposition')).toContain('Mask.rbxm')
  expect(Buffer.from(await download.arrayBuffer())).toEqual(simulatedFile)
  expect((await send('accessory?p=8&id=' + ready.id)).status).toBe(404)
  expect(
    requests
      .filter((r) => r.script?.includes('SerializeInstancesAsync'))
      .every((r) => !r.script.includes('SavePlaceAsync')),
  ).toBe(true)
  const upload = requests.find((r) => r.form)
  expect(upload.form).toMatchObject({
    assetType: 'Image',
    displayName: 'Mask',
    creationContext: { expectedPrice: 0, creator: { groupId: JAPAN } },
  })
  expect(upload.size).toBe(tiny.byteLength)
  expect(requests.filter((r) => r.key === assets).map((r) => [r.method, r.host, r.path])).toEqual([
    ['POST', 'apis.roblox.com', '/assets/v1/assets'],
    ['GET', 'apis.roblox.com', '/assets/v1/operations/image1'],
  ])
  await until(job2.id, 'ready')
  const load = { action: 'start', item: job.id, additional: [job2.id], confirm: true }
  const before = remoteCalls.length
  expect((await send('desktop', { ...load, additional: [job.id] })).status).toBe(400)
  expect((await send('desktop', { ...load, additional: [randomUUID()] })).status).toBe(409)
  expect(remoteCalls.length).toBe(before)
  const desk = await json('desktop', { ...load, file: 'client-file', description: 'client text' })
  expect(desk.items).toEqual([job.id, job2.id])
  expect(desk.phase).toBe('preparing')
  const command = remoteCalls.at(-1)
  expect(Object.keys(command).sort()).toEqual(['access', 'action', 'minutes', 'session'])
  const packet = await (await transfer(command)).json()
  expect(packet).toMatchObject({
    session: desk.ticket,
    prepared: true,
    description: 'Go',
    image: '981',
    file: simulatedFile.toString('base64'),
    additional: [{ file: simulatedFile.toString('base64'), mesh: MESH, image: '12', description: 'Go' }],
  })
  for (let i = 0; i < 2; i++) expect(await (await transfer(command)).json()).toEqual(packet)
  expect((await transfer(command)).status).toBe(410)
  expect((await transfer(command, {})).status).toBe(200)
  expect((await transfer(command)).status).toBe(401)
  const otherDesk = readCookie(await send('login', { code: owner }))
  expect((await json('desktop', undefined, {}, otherDesk)).items).toBeUndefined()
  await json('logout', {}, {}, otherDesk)
  expect((await send('jobs', { action: 'withdraw', confirm: true, id: job2.id, version: '16' })).status).toBe(
    409,
  )
  await json('desktop', { action: 'stop', ticket: desk.ticket })
  expect(
    requests.filter((r) => r.config && [job.id, job2.id].includes(r.config.id)).map((r) => r.config.id),
  ).toEqual([job.id, job.id, job.id, job2.id, job2.id, job2.id])
  const current = requests.filter((r) => r.config?.id === job.id)
  expect(current.at(-2).script).toContain('SaveWithoutPublish=true')
  expect(current.at(-1).config.review).toBe(true)
  expect(current.at(-1).script).not.toContain('SavePlaceAsync')
  expect((await send('jobs', { action: 'archive', id: job.id, marketId: '222', confirm: true })).status).toBe(
    400,
  )
  expect((await send('jobs', { action: 'archive', id: job.id, marketId: '111' })).status).toBe(400)
  await json('jobs', { action: 'archive', id: job.id, marketId: '111', confirm: true })
  expect((await until(job.id, 'archived')).archiveZ).toBe(11)
  expect((await send('desktop', { ...load, item: job2.id, additional: [job.id] })).status).toBe(409)
  const copy = { ...newJob(), image: ready.image, draft: true }
  expect((await send('jobs', { ...copy, texture: id })).status).toBe(400)
  expect(await json('jobs', copy)).toMatchObject({ step: 'draft', image: '981', texture: id })
  const other = await json('jobs?p=8', { ...copy, id: randomUUID() })
  expect(other.texture).toBeUndefined()
  await json('jobs', { action: 'launch', id: copy.id })
  expect((await until(copy.id, 'ready')).image).toBe('981')
  expect(requests.filter((r) => r.form)).toHaveLength(1)
  const remove = { action: 'withdraw', confirm: true, version: '16', id: job2.id }
  expect((await send('jobs', { ...remove, id: job.id })).status).toBe(400)
  expect((await send('jobs', { ...remove, version: '15' })).status).toBe(400)
  expect((await send('jobs', { ...remove, confirm: false })).status).toBe(400)
  await json('jobs', remove)
  expect((await until(job2.id, 'cancelled')).withdrew).toBe(true)
  expect((await send('accessory?id=' + job2.id)).status).toBe(404)
  const trace = requests.filter((r) => r.config?.id === job2.id && r.config.withdraw)
  expect(trace).toHaveLength(2)
  expect(trace[0].script).toContain('SaveWithoutPublish=true')
  expect(trace[1].script).not.toContain('SavePlaceAsync')
  const fail = { ...newJob(), texture: id, image: undefined }
  nextFailure = true
  await json('jobs', fail)
  expect((await until(fail.id, 'error')).reason).toContain('template')
  expect(requests.filter((r) => r.form)).toHaveLength(1)
  expect(
    requests.every((r) => {
      if (!r.key) return true
      if (r.key === market) return r.host === 'itemconfiguration.roblox.com'
      if (r.key === place)
        return r.host === 'apis.roblox.com' && /^\/(place-version-history-api|cloud)\//.test(r.path)
      if (r.key === assets) return r.host === 'apis.roblox.com' && r.path.startsWith('/assets/v1/')
      return (
        r.key === catalog &&
        r.method === 'GET' &&
        ((r.host === 'apis.roblox.com' && r.path.startsWith('/asset-delivery-api/v1/assetId/')) ||
          (r.host === 'thumbnails.roblox.com' && r.path === '/v1/assets-thumbnail-3d'))
      )
    }),
  ).toBe(true)
}, 135000)

test('new geometry requires its own access before sending a texture, existing masks do not', async () => {
  const geometry = randomUUID()
  await json(
    'file/' + geometry + '?type=mesh',
    new Uint8Array(
      new Float32Array([0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1]).buffer,
    ),
  )
  const j = { ...newJob(), geometry }
  const current = requests.length
  expect((await send('jobs', j)).status).toBe(400)
  expect((await json('jobs', { ...j, draft: true })).step).toBe('draft')
  expect((await send('jobs', { id: j.id, action: 'launch' })).status).toBe(400)
  expect(requests.length).toBe(current)
  expect((await send('profile', { ...ugcProfile, credentials: { mesh: assets } })).status).toBe(400)
  const saved = await json('profile', { ...ugcProfile, credentials: { mesh: meshKey } })
  expect(saved.keys).toMatchObject({ mesh: true, place: true, assets: true })
  expect((await send('profile', { ...ugcProfile, credentials: { assets: meshKey } })).status).toBe(400)
  expect(JSON.stringify(await json('session'))).not.toContain(meshKey)
  await json('jobs', { id: j.id, action: 'launch' })
  expect((await until(j.id, 'ready')).mesh).toBe('987')
  const stages = requests.slice(current).filter((x) => x.config?.id === j.id)
  expect(stages.map((r) => r.key)).toEqual([place, meshKey, place, place])
  expect(stages[1].script).toContain('Enum.AssetType.Mesh')
  expect(stages[1].script).not.toContain('SavePlaceAsync')
  expect(requests.slice(current).some((r) => r.key === assets)).toBe(false)
  expect((await json('profile', { ...ugcProfile, credentials: { mesh: null } })).keys.mesh).toBe(false)
}, 70000)
test('a lost place write triggers read-back only, a failed read resumes, a missing image reply stays blocked', async () => {
  const mask = { ...newJob(), name: 'Dropped response' }
  const start = requests.length
  dropCheckResult = true
  await json('jobs', mask)
  const recovered = await until(mask.id, 'ready')
  expect(recovered.history.some((r) => r.step === 'checking' && r.try === 1)).toBe(true)
  expect(recovered.history.some((r) => r.step === 'verifying' && r.uncertain)).toBe(true)
  expect(recovered.history.at(-1)).toMatchObject({ step: 'ready', version: '16' })
  expect(recovered.uncertain).toBeUndefined()
  const trace = requests.slice(start).filter((r) => r.config?.id === mask.id)
  expect(trace.filter((r) => r.script.includes('SavePlaceAsync'))).toHaveLength(1)
  expect(trace.at(-1).config.review).toBe(true)
  expect(trace.at(-1).script).not.toContain('SavePlaceAsync')
  const id = randomUUID()
  await json('file/' + id, tiny)
  const png = { ...newJob(), name: 'Missing image reply', texture: id, image: undefined }
  await json('jobs', png)
  const blocked = await until(png.id, 'error')
  expect(blocked).toMatchObject({ unsafeRetry: true, resume: 'upload' })
  expect((await send('jobs', { action: 'retry', id: png.id })).status).toBe(400)
  expect(requests.slice(start).filter((r) => r.form)).toHaveLength(1)
}, 70000)
test('paid publishing accepts only a matching, fresh, owner-confirmed quote once', async () => {
  const listing = await json('listings')
  expect(listing.filter((x) => x.canRelease).map((x) => x.id)).toEqual(['666'])
  const charges = () => requests.filter((r) => r.path === '/v1/collectibles' && r.method === 'POST')
  for (const id of ['111', '222', '333', '444', '555']) {
    expect((await send('offer', { action: 'estimate', id })).status).toBe(400)
  }
  const id = '666',
    start = Date.now() + 7200000
  const draft = {
    action: 'quote',
    payer: '295',
    price: 61,
    regional: true,
    start,
    id,
    name: 'First sale',
    description: 'Text',
  }
  expect((await json('offer', { action: 'estimate', id })).estimate).toMatchObject({ fee: 125, floor: 54 })
  expect((await send('offer', { ...draft, price: 1 })).status).toBe(400)
  expect((await send('offer', { ...draft, start: '' })).status).toBe(400)
  const { order } = await json('offer', draft)
  expect(order).toMatchObject({ price: 61, fee: 125, username: 'Tester' })
  const purchase = {
    action: 'publish',
    access: owner,
    confirm: true,
    ticket: order.ticket,
    id,
    acceptFee: 125,
    acceptPrice: 61,
  }
  expect((await send('offer', { ...purchase, confirm: false })).status).toBe(400)
  expect((await send('offer', { ...purchase, access: 'wrong' })).status).toBe(403)
  expect((await send('offer', { ...purchase, acceptFee: 124 })).status).toBe(409)
  expect((await send('offer', { ...purchase, ticket: randomUUID() })).status).toBe(409)
  fee = 128
  expect((await send('offer', purchase)).status).toBe(409)
  expect(charges()).toHaveLength(0)
  fee = 125
  const results = await Promise.all([send('offer', purchase), send('offer', purchase)])
  expect(results.some((r) => r.status === 200)).toBe(true)
  expect(charges()).toHaveLength(1)
  expect(charges()[0].body).toMatchObject({
    idempotencyToken: order.ticket,
    priceInRobux: 61,
    targetId: 666,
    targetType: 0,
    publishingType: 2,
    agreedPublishingFee: 125,
    creatorGroupId: Number(JAPAN),
    publisherUserId: 295,
    onSaleTime: new Date(start).toISOString(),
  })
  expect(JSON.stringify(charges()[0])).not.toContain(owner)
  expect((await json('offer', purchase)).receipt.state).toBe('accepted')
  expect(charges()).toHaveLength(1)
  const other = (await json('offer', { ...draft, start: null, id: '777' })).order
  const second = { ...purchase, id: '777', ticket: other.ticket }
  expect((await json('offer', second)).receipt.state).toBe('unknown')
  expect((await json('offer', second)).receipt.state).toBe('unknown')
  expect(charges()).toHaveLength(2)
  expect(charges()[1].body).not.toHaveProperty('onSaleTime')
})

const createFilmJob = () => ({
  id: randomUUID(),
  action: 'start',
  name: 'Montage confidentiel',
  quality: 720,
  fps: 30,
  film: {
    format: '9:16',
    clips: [
      { ...clip(), torso: 'girl', text: 'Sur la vidéo', title: 'Un titre privé', extra: 'Champ inattendu' },
    ],
  },
})
async function setupVideo() {
  const rig = new Uint8Array(18000)
  rig.set([31, 139, 8])
  await json('file/r6-studio?type=rig', rig, { 'x-rayro-owner': owner })
}
async function submitted(index) {
  await expect.poll(() => videoCalls.length, { timeout: 3500 }).toBe(index + 1)
  const { session: job, token: bearer } = videoCalls[index]
  return (params, body, access = bearer) =>
    send('render-task?job=' + job + '&' + params, body, { Authorization: 'Bearer ' + access }, '')
}
test('a photo is a private film input and never a Roblox texture or audio file', async () => {
  const file = randomUUID(),
    audio = randomUUID()
  const film = { id: randomUUID(), name: 'Photographie', data: { clips: [clip()], format: '16:9' } }
  const c = film.data.clips[0]
  c.backdrop = { file, name: 'Photo.jpg', x: 0.6, y: 0.1, scale: 1.75, shade: 0.18 }
  expect((await send('projects', film)).status).toBe(404)
  await json('file/' + audio + '?type=audio', tiny)
  c.backdrop.file = audio
  expect((await send('projects', film)).status).toBe(404)
  expect((await send('renders', { ...createFilmJob(), film: film.data })).status).toBe(404)
  c.backdrop.file = file
  const invalid = tiny.slice()
  invalid[44] ^= 1
  expect((await send('file/' + file + '?type=backdrop', invalid)).status).toBe(400)
  await json('file/' + file + '?type=backdrop', tiny)
  expect((await send('file/' + file, undefined, {}, '')).status).toBe(401)
  expect((await send('file/' + file + '?type=image', tiny)).status).toBe(409)
  expect((await send('jobs', { ...newJob(), draft: true, texture: file, image: undefined })).status).toBe(400)
  const saved = await json('projects', film)
  expect(saved.data.clips[0].backdrop).toEqual(c.backdrop)
  await json('projects', { id: film.id, version: saved.version, remove: true })
})
test('background MP4 is private, signed once, bound to the initial clip and verified before download', async () => {
  await setupVideo()
  const b = createFilmJob(),
    audio = randomUUID()
  const source = new Uint8Array(759)
  source.set([82, 73, 70, 70])
  await json('file/' + audio + '?type=audio', source)
  b.film.audio = { name: 'Audio personnel', file: audio, offset: 0, volume: 0.7 }
  const backdrop = randomUUID()
  await json('file/' + backdrop + '?type=backdrop', tiny)
  b.film.clips[0].backdrop = {
    file: backdrop,
    name: 'Image personnelle',
    x: 0.5,
    y: 1,
    scale: 1.2,
    shade: 0.4,
  }
  const index = videoCalls.length
  expect((await send('renders', b, {}, '')).status).toBe(401)
  expect((await send('renders', { ...b, fps: 29 })).status).toBe(400)
  await json('profile', { group: '851504' })
  const elsewhere = 'renders?p=851504'
  const quota = (await json(elsewhere)).remaining
  expect((await send(elsewhere, b)).status).toBe(404)
  expect(await json(elsewhere)).toMatchObject({ entries: [], remaining: quota })
  expect(videoCalls).toHaveLength(index)
  const [a, c] = await Promise.all([json('renders', b), json('renders', b)])
  expect(a.entries).toHaveLength(1)
  expect(c.entries[0].id).toBe(b.id)
  expect(c.remaining).toBe(a.limit - a.minutes)
  expect((await send('renders', createFilmJob())).status).toBe(409)
  const call = await submitted(index)
  const request = videoCalls[index]
  expect(Object.keys(request).sort()).toEqual(['expires', 'origin', 'session', 'token'])
  expect(request.origin).toBe('https://rayro-atelier.tests.workers.dev')
  expect(JSON.stringify(await json('renders'))).not.toContain(request.token)
  expect((await call('get=manifest', undefined, 'z'.repeat(43))).status).toBe(401)
  expect((await send('render-task?job=' + request.session + '&get=manifest')).status).toBe(401)
  const manifest = await (await call('get=manifest')).json()
  for (const name of [
    'Montage confidentiel',
    'Audio personnel',
    'Image personnelle',
    'Un titre privé',
    'Champ inattendu',
    owner,
    JAPAN,
  ])
    expect(JSON.stringify(manifest)).not.toContain(name)
  expect(manifest.ticket.film.clips[0].text).toBe('Sur la vidéo')
  expect(manifest.inputs).toEqual(['/api/file/r6-studio', '/api/file/' + audio, '/api/file/' + backdrop])
  expect((await call('get=input&index=3')).status).toBe(404)
  const image = await call('get=input&index=2')
  expect(image.headers.get('Content-Type')).toBe('image/png')
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(tiny)
  expect(manifest.ticket.film.clips[0].backdrop).toEqual({ ...b.film.clips[0].backdrop, name: '' })
  expect((await call('get=input&index=-1')).status).toBe(400)
  const part = await call('get=input&index=1')
  expect(part.headers.get('Content-Type')).toBe('audio/wav')
  expect(new Uint8Array(await part.arrayBuffer())).toEqual(source)
  expect((await call('send=progress', { value: 46 })).ok).toBe(true)
  expect((await call('send=progress', { value: 15 })).ok).toBe(true)
  expect((await json('renders')).entries[0].percent).toBe(46)
  const raw = randomBytes(1_432_389)
  raw.write('ftyp', 4)
  const finish = { size: raw.length, sha: createHash('sha256').update(raw).digest('hex'), frames: 90 }
  expect((await call('send=part&index=0', new Uint8Array(48))).status).toBe(400)
  expect((await call('send=part&index=0', raw.subarray(0, 700001))).status).toBe(413)
  expect((await call('send=finish', finish)).status).toBe(409)
  expect((await send('renders?id=' + b.id)).status).toBe(404)
  for (const n of [0, 1, 1, 2])
    expect((await call('send=part&index=' + n, raw.subarray(n * 700000, (n + 1) * 700000))).ok).toBe(true)
  expect((await call('send=part&index=1', raw.subarray(2, 700002))).status).toBe(409)
  expect((await call('send=finish', { ...finish, sha: 'a'.repeat(64) })).status).toBe(409)
  expect((await call('send=finish', { ...finish, frames: 89 })).status).toBe(400)
  expect((await call('send=finish', finish)).status).toBe(200)
  expect((await call('get=manifest')).status).toBe(401)
  expect((await call('send=finish', finish)).status).toBe(401)
  const ready = await json('renders')
  expect(ready.entries[0]).toMatchObject({ phase: 'ready', percent: 100, size: raw.length, sha: finish.sha })
  expect(ready.remaining).toBe(a.limit - 1)
  const path = 'renders?id=' + b.id
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  const body = await send(path + '&download=1')
  expect(body.headers.get('Content-Type')).toBe('video/mp4')
  expect(body.headers.get('Content-Disposition')).toContain('.mp4')
  expect(body.headers.get('Cache-Control')).toContain('no-store')
  expect(
    createHash('sha256')
      .update(new Uint8Array(await body.arrayBuffer()))
      .digest('hex'),
  ).toBe(finish.sha)
  const segment = await send(path, undefined, { Range: 'bytes=699998-700002' })
  expect(segment.status).toBe(206)
  expect(segment.headers.get('Content-Range')).toBe('bytes 699998-700002/' + raw.length)
  expect([...new Uint8Array(await segment.arrayBuffer())]).toEqual([...raw.subarray(699998, 700003)])
  expect((await send(path, undefined, { Range: 'bytes=1500000-' })).status).toBe(416)
  const tail = await send(path, undefined, { Range: 'bytes=-5' })
  expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([...raw.subarray(-5)])
  await json('renders', { action: 'remove', id: b.id })
  expect((await send(path)).status).toBe(404)
  expect((await send('renders', b)).status).toBe(409)
  expect(videoCalls).toHaveLength(index + 1)
}, 15000)

test('background MP4 cancellation stops media access, clears parts and revokes the job capability', async () => {
  await setupVideo()
  const index = videoCalls.length,
    b = createFilmJob()
  const active = await json('renders', b)
  const call = await submitted(index)
  expect((await call('get=manifest')).ok).toBe(true)
  expect((await send('renders', { action: 'remove', id: b.id })).status).toBe(409)
  await json('renders', { action: 'cancel', id: b.id })
  expect((await call('get=input&index=0')).status).toBe(410)
  expect(await (await call('send=progress', { value: 23 })).json()).toEqual({ stop: true })
  expect((await call('send=error', { error: 'stopped' })).ok).toBe(true)
  expect((await call('get=manifest')).status).toBe(401)
  expect(await json('renders')).toMatchObject({
    entries: [],
    busy: false,
    remaining: active.remaining + active.minutes - 1,
  })
})
test('background MP4 failures have bounded, actionable messages and cannot overwrite a retry', async () => {
  await setupVideo()
  const index = videoCalls.length,
    b = createFilmJob()
  await json('renders', b)
  const call = await submitted(index)
  expect((await call('send=error', { error: 'url + user data' })).ok).toBe(true)
  const state = await json('renders')
  expect(state.entries[0].phase).toBe('error')
  expect(JSON.stringify(state)).not.toContain('user data')
  const second = createFilmJob()
  await json('renders', second)
  const current = await submitted(index + 1)
  expect((await call('send=error', { error: 'timeout' })).status).toBe(401)
  expect((await current('send=error', { error: 'audio' })).ok).toBe(true)
  expect((await json('renders')).entries[0].error).toContain('WAV')
  for (const { id } of [b, second]) await json('renders', { action: 'remove', id })
})

async function simulatedPhone(preferences = { masks: true, desktop: true, movies: true }) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey'])
  const pub = await crypto.subtle.exportKey('raw', keys.publicKey)
  const { publicKey } = await json('alerts')
  return {
    ...preferences,
    publicKey,
    subscription: {
      endpoint: 'https://web.push.apple.com/' + randomBytes(72).toString('base64url'),
      expirationTime: null,
      keys: { auth: randomBytes(16).toString('base64url'), p256dh: Buffer.from(pub).toString('base64url') },
    },
  }
}
const stopPush = { masks: false, movies: false, desktop: false }
const sentPush = async (number) =>
  expect.poll(() => alerts.length, { timeout: 16000, interval: 250 }).toBe(number)

test('push preferences stay private and require a browser endpoint and explicit enrolment by the connected device', async () => {
  await json('profile', ugcProfile)
  expect((await send('alerts', undefined, {}, '')).status).toBe(401)
  const [a, b] = await Promise.all([json('alerts'), json('alerts')])
  expect(a).toEqual(b)
  expect(Buffer.from(a.publicKey, 'base64url').length).toBe(65)
  expect(a).toMatchObject({ ...stopPush, active: 0, fingerprint: '' })
  const options = await simulatedPhone()
  expect((await send('alerts', options, { origin: 'https://fake.example' })).status).toBe(403)
  const subscription = options.subscription
  for (const endpoint of [
    'http://web.push.apple.com/' + 'a'.repeat(30),
    'https://web.push.apple.com.example.org/' + 'a'.repeat(35),
    'https://web.push.apple.com:443/x',
    'https://192.168.0.2/',
    'https://web.push.apple.com@localhost/' + 'a'.repeat(40),
    subscription.endpoint + '?next=/a',
    subscription.endpoint + '#other',
    subscription.endpoint + '/..',
    'https://fcm.googleapis.com/v1/projects/test/messages:send',
  ])
    expect((await send('alerts', { ...options, subscription: { ...subscription, endpoint } })).status).toBe(
      400,
    )
  for (const invalid of [
    { expirationTime: 1 },
    { keys: { auth: 'invalid' } },
    { keys: { ...subscription.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } },
  ])
    expect((await send('alerts', { ...options, subscription: { ...subscription, ...invalid } })).status).toBe(
      400,
    )
  expect((await send('alerts', { ...options, publicKey: 'other' })).status).toBe(409)
  const active = await json('alerts', options)
  expect(active).toMatchObject({ masks: true, desktop: true, movies: true, active: 1 })
  expect(active.fingerprint).toBe(createHash('sha256').update(subscription.endpoint).digest('base64'))
  const phone = readCookie(await send('login', { code: owner }))
  expect(await json('alerts', undefined, {}, phone)).toMatchObject({ ...stopPush, active: 0 })
  for (const raw of [active, await json('session'), await json('devices')]) {
    for (const text of [subscription.endpoint, subscription.keys.auth, subscription.keys.p256dh])
      expect(JSON.stringify(raw)).not.toContain(text)
  }
  await json('profile', { ...profile, group: '38205', credentials: {} })
  expect((await json('alerts?p=38205')).active).toBe(1)
  expect((await send('alerts?p=38205', options)).status).toBe(400)
  expect((await json('alerts?p=38205', { ...options, desktop: false })).active).toBe(2)
  expect(await json('alerts', stopPush)).toMatchObject({ ...stopPush, active: 1 })
  expect(await json('alerts?p=38205')).toMatchObject({ masks: true, desktop: false })
  expect(await json('alerts', options, {}, phone)).toMatchObject({ active: 1 })
  expect(await json('alerts?p=38205')).toMatchObject({ ...stopPush, active: 0 })
  await json('logout', {}, {}, phone)
  expect(alerts.length).toBe(0)
})
test('push sends an encrypted mobile alert only to the initiating device after Studio becomes available with all tabs closed', async () => {
  const count = alerts.length
  await json('profile', ugcProfile)
  await json('verify', { inspect: true })
  await json('verify')
  const phone = readCookie(await send('login', { code: owner }))
  const options = await simulatedPhone()
  await json('alerts', options)
  await json('alerts', await simulatedPhone(), {}, phone)
  let start
  try {
    start = await json('desktop', { action: 'start', item: 'template', confirm: true })
    expect(start.phase).toBe('preparing')
    // There is deliberately no GET /desktop or status call from the client.
    await sentPush(count + 1)
    const [request] = alerts.slice(count)
    expect(request.url).toBe(options.subscription.endpoint)
    expect(request.method).toBe('POST')
    const h = request.headers
    expect(h['content-encoding']).toBe('aes128gcm')
    expect(h['content-type']).toBe('application/octet-stream')
    expect(h['authorization']).toMatch(/^vapid t=[A-Za-z0-9._-]+, k=/)
    expect(h['authorization'].endsWith(options.publicKey)).toBe(true)
    expect(h['urgency']).toBe('high')
    expect(+h.ttl).toBeGreaterThan(0)
    expect(+h.ttl).toBeLessThanOrEqual(100)
    expect(h.cookie).toBeUndefined()
    expect(h['x-api-key']).toBeUndefined()
    expect(h['x-rayro']).toBeUndefined()
    expect(request.bytes.length).toBe(4096)
    expect(request.bytes.toString()).not.toContain(JAPAN)
    expect(request.bytes.toString()).not.toContain('desktop')
    expect(await json('desktop')).toMatchObject({ phase: 'open', ticket: start.ticket })
  } finally {
    if (start) await json('desktop', { action: 'stop', ticket: start.ticket })
    await json('alerts', stopPush)
    await json('logout', {}, {}, phone)
  }
  expect(alerts.length).toBe(count + 1)
}, 26000)
test('push reports each verified preparation once and releases a stale subscription on 410', async () => {
  const count = alerts.length
  await json('profile', ugcProfile)
  const options = await simulatedPhone({ masks: true, desktop: false, movies: false })
  await json('alerts', options)
  deliveryStatus = 410
  try {
    const j = newJob()
    await json('jobs', j)
    await until(j.id, 'ready')
    await sentPush(count + 1)
    expect(alerts[count].headers.urgency).toBe('normal')
    await expect.poll(async () => (await json('alerts')).active).toBe(0)
    await json('jobs')
    expect(alerts.length).toBe(count + 1)
  } finally {
    deliveryStatus = 201
    await json('alerts', stopPush)
  }
}, 58000)
test('push honours movie preferences and never follows a redirect or delivers to a signed-out device', async () => {
  const count = alerts.length
  await setupVideo()
  const settings = await simulatedPhone({ movies: true, masks: false, desktop: false })
  const other = readCookie(await send('login', { code: owner }))
  await json('alerts', settings)
  await json('alerts', await simulatedPhone(), {}, other)
  await json('logout', {}, {}, other)
  deliveryStatus = 302
  try {
    const i = videoCalls.length
    const b = createFilmJob()
    await json('renders', b)
    const call = await submitted(i)
    expect((await call('send=error', { error: 'audio' })).ok).toBe(true)
    await sentPush(count + 1)
    expect(alerts[count].url).toBe(settings.subscription.endpoint)
    expect((await json('renders')).entries.find((j) => j.id === b.id).phase).toBe('error')
    await json('renders', { action: 'remove', id: b.id })
    expect(alerts.length).toBe(count + 1)
    expect(requests.some((r) => r.host === 'out-of-bounds.example')).toBe(false)
  } finally {
    deliveryStatus = 201
    await json('alerts', stopPush)
  }
}, 22000)
test('offline preflight checks the installation once and cannot start Studio or send any mask', async () => {
  const checks = []
  const server = await testServer(async (req) => {
    const host = new URL(req.url).host
    if (['thumbnails.roblox.com', 'groups.roblox.com'].includes(host)) return fake(req)
    checks.push({ host, data: await req.json() })
    return new Reply('', { status: 503 })
  })
  let client = ''
  const call = async (name, body) => send(name, body, {}, client, server)
  const enter = async () => {
    client = readCookie(await call('login', { code: owner }))
  }
  const data = async (name, body) => {
    const response = await call(name, body)
    expect(response.status).toBe(200)
    return response.json()
  }
  try {
    await enter()
    await data('profile', ugcProfile)
    const start = await data('desktop')
    expect(start.phase).toBe('off')
    const due = Date.now() + 12 * 60000 + 1600
    const items = [
      { ...newJob(), due },
      { ...newJob(), due: due + 10 },
    ]
    for (const item of items) await data('jobs', item)
    expect(checks).toHaveLength(0)
    await data('logout', {})
    expect((await call('session')).status).toBe(401)
    await expect.poll(() => checks.length, { timeout: 8500, interval: 250 }).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(checks).toEqual([
      {
        host: 'fake.us-east.modal.run',
        data: { action: 'check', session: expect.stringMatching(/^[a-f0-9]{32}$/) },
      },
    ])
    await enter()
    expect(await data('desktop')).toMatchObject({ phase: 'off', remaining: start.remaining, updating: false })
    const jobs = await data('jobs')
    for (const { id, due } of items) {
      expect(jobs.find((j) => j.id === id)).toMatchObject({ step: 'scheduled', due })
      await data('jobs', { action: 'cancel', id })
    }
  } finally {
    await server.dispose()
  }
}, 18000)
test('approved library masks can mix with new PNGs and be rescheduled without duplicate image creation', async () => {
  const server = await testServer()
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const call = (name, body, headers = {}) => send(name, body, headers, c, server)
    const data = async (name, body, headers) => {
      const r = await call(name, body, headers),
        result = await r.json()
      expect(r.status, JSON.stringify(result.error)).toBe(200)
      return result
    }
    expect((await send('known-textures', undefined, {}, '', server)).status).toBe(401)
    const admin = { 'X-Rayro-Owner': owner }
    const blue = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgNdr7HwADKAH0M6ZUEQAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    await data('profile', ugcProfile)
    await data('file/texture-232', tiny, admin)
    await data('library', { masks: [{ texture: '232', name: 'Hiver', id: '112' }], template: '232' }, admin)
    const index = await data('known-textures')
    expect(index.images).toHaveLength(1)
    expect(index.images[0]).toMatchObject({
      source: 'collection',
      file: 'texture-232',
      image: '232',
      asset: '112',
    })
    expect(index.remaining).toBe(0)
    expect(await data('known-textures')).toEqual(index)
    await data('profile', { group: '98' })
    expect((await data('known-textures?p=98')).images).toEqual([])
    const a = randomUUID(),
      b = randomUUID()
    await data('file/' + a, tiny)
    await data('file/' + b, blue)
    const same = { profile: JAPAN, place: PLACE, universe: UNIVERSE }
    const batch = { ...same, id: randomUUID(), draft: true, autoArchive: false }
    const old = { id: randomUUID(), name: 'Reprise', description: '', image: '232' }
    const other = { id: randomUUID(), name: 'Nouvelle', description: '', texture: b }
    for (const rows of [
      [old, { ...other, texture: a }],
      [{ ...old, image: '9999' }],
      [{ ...old, texture: b }],
      [{ ...old, image: '1.4' }],
    ]) {
      expect((await call('jobs/batch', { ...batch, items: rows })).status).toBe(400)
      expect(await data('jobs')).toHaveLength(0)
    }
    const payload = { ...batch, items: [old, other] }
    const result = await data('jobs/batch', payload)
    expect(await data('jobs/batch', payload)).toEqual(result)
    expect(result[0].texture).toBeUndefined()
    expect(result[0].image).toBe('232')
    expect(result[1].texture).toBe(b)
    expect(result[1].image).toBeUndefined()
    await data('profile', { ...ugcProfile, credentials: { assets: null } })
    const t = Date.now() + 3600_000
    const plan = {
      ...same,
      id: randomUUID(),
      batch: batch.id,
      action: 'later',
      items: result.map(({ id, due }) => ({ id, due, current: 'draft', next: t })),
    }
    expect((await call('jobs/plan', plan)).status).toBe(400)
    expect((await data('jobs')).every((j) => j.step === 'draft')).toBe(true)
    const selected = { ...plan, items: [plan.items[0]] }
    expect(await data('jobs/plan', selected)).toMatchObject([{ step: 'scheduled', image: '232', due: t }])
    await data('jobs', { action: 'cancel', id: old.id })
    await data('file/texture-232', blue, admin)
    expect((await data('known-textures')).images[0].key).not.toBe(index.images[0].key)
  } finally {
    await server.dispose()
  }
}, 18000)
test('long absences keep only a service installation receipt, never exposed in a Studio session', async () => {
  const proof = randomBytes(180).toString('base64url'),
    next = randomBytes(180).toString('base64url')
  const operations = []
  const server = await testServer(async (req) => {
    if (new URL(req.url).host !== 'fake.us-east.modal.run') return fake(req)
    const body = await req.text()
    const time = req.headers.get('x-rayro-time')
    const signed = createHmac('sha256', remoteSigning)
      .update(time + '.' + body)
      .digest('hex')
    if (req.headers.get('x-rayro-signature') !== signed) return new Reply('', { status: 403 })
    const packet = JSON.parse(body)
    operations.push(packet)
    if (packet.action === 'check') return Reply.json({ phase: 'available', receipt: proof })
    if (packet.action === 'start')
      return Reply.json({ phase: 'waiting', expires: Math.floor(Date.now() / 1000) + 40, receipt: next })
    if (packet.action === 'stop') return Reply.json({ stopped: true })
    return new Reply('', { status: 500 })
  })
  try {
    let c = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body) => json(name, body, {}, c, server)
    await data('profile', ugcProfile)
    await data('verify', { inspect: true })
    await data('verify')
    expect(await data('desktop/check')).toEqual({ updating: false })
    expect(operations[0]).toEqual({ action: 'check', session: expect.any(String) })
    await data('logout', {})
    c = readCookie(await send('login', { code: owner }, {}, '', server))
    for (const [index, expected] of [proof, next].entries()) {
      const response = await data('desktop', {
        action: 'start',
        item: 'template',
        confirm: true,
        receipt: 'wrong'.repeat(38),
      })
      const go = operations.at(-1)
      expect(go).toMatchObject({ action: 'start', receipt: expected })
      const file = await json(
        'desktop/files?id=' + go.session,
        undefined,
        { Authorization: 'Bearer ' + go.access },
        '',
        server,
      )
      const result = await data('desktop', { action: 'stop', ticket: response.ticket })
      expect(operations.at(-1)).toEqual({ action: 'stop', session: go.session })
      const publicResponse = JSON.stringify({ response, result, file, session: await data('session') })
      for (const value of [proof, next]) expect(publicResponse).not.toContain(value)
      expect(operations).toHaveLength(3 + index * 2)
    }
  } finally {
    await server.dispose()
  }
}, 12000)
test('a calendar open on a second device cannot overwrite a more recent change, even after moving back to the same date', async () => {
  const server = await testServer()
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const other = readCookie(await send('login', { code: owner }, {}, '', server))
    const call = (name, body) => json(name, body, {}, c, server)
    await call('profile', ugcProfile)
    const due = Date.now() + 3600_000
    const original = await call('jobs', { ...newJob(), draft: true })
    const id = original.id
    expect(original.revision).toBe(1)
    const first = await call('jobs', { action: 'launch', id, due, expectedRevision: original.revision })
    const second = await call('jobs', {
      action: 'reschedule',
      id,
      due: due + 3600_000,
      expectedRevision: first.revision,
    })
    const last = await call('jobs', { action: 'reschedule', id, due, expectedRevision: second.revision })
    expect(last.revision).toBe(4)
    for (const action of ['cancel', 'reschedule', 'launch']) {
      const attempt = await send(
        'jobs',
        { action, id, due: due + 1800_000, expectedRevision: first.revision },
        {},
        other,
        server,
      )
      expect(attempt.status).toBe(409)
    }
    expect((await call('jobs')).find((j) => j.id === id)).toMatchObject({
      step: 'scheduled',
      due,
      revision: last.revision,
    })
    expect((await call('jobs', { id, action: 'cancel', expectedRevision: last.revision })).step).toBe(
      'cancelled',
    )
  } finally {
    await server.dispose()
  }
})
test('edit one mask atomically, retry a lost response and refuse a stale, cancelled or mismatched change', async () => {
  const server = await testServer()
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const run = (name, body) => json(name, body, {}, c, server)
    const save = (body) => run('jobs', body)
    const fail = async (body, status = 409, path = 'jobs') =>
      expect((await send(path, body, {}, c, server)).status).toBe(status)
    await run('profile', ugcProfile)
    const draft = await save({ ...newJob(), draft: true })
    const texture = randomUUID()
    await run('file/' + texture, tiny)
    const revise = {
      action: 'edit',
      change: randomUUID(),
      id: draft.id,
      place: PLACE,
      universe: UNIVERSE,
      autoArchive: true,
      expectedRevision: draft.revision,
      name: 'Ciel',
      description: 'Azuré',
      texture,
      draft: true,
    }
    await fail({ ...revise, draft: false }, 400)
    await fail({ ...revise, due: Date.now() + 10000 }, 400)
    await fail({ ...revise, expectedRevision: undefined }, 400)
    await fail({ ...revise, place: '1' })
    await fail({ ...revise, texture: randomUUID() }, 400)
    await fail({ ...revise, expectedRevision: 0 })
    const receipt = 'jobs/receipt?id=' + draft.id
    const edit = receipt + '&change=' + revise.change
    expect((await send(receipt, undefined, {}, '', server)).status).toBe(401)
    expect((await send(receipt + '&change=x', undefined, {}, c, server)).status).toBe(400)
    expect(await run('jobs/receipt?id=' + randomUUID())).toEqual({ received: false, job: null })
    expect(await run(receipt)).toEqual({ received: true, job: draft })
    expect(await run(edit)).toEqual({ received: false, job: draft })
    const result = await save(revise)
    expect(await run(edit)).toEqual({ received: true, job: result })
    expect((await run(receipt + '&change=' + randomUUID())).received).toBe(false)
    expect(await run('jobs')).toEqual([result])
    expect(result).toMatchObject({
      name: 'Ciel',
      description: 'Azuré',
      texture,
      id: draft.id,
      step: 'draft',
      created: draft.created,
      revision: 2,
    })
    expect(result.history.at(-1)).toMatchObject({ edited: true, step: 'draft' })
    expect(result.image).toBeUndefined()
    expect(await save(revise)).toEqual(result)
    await fail({ ...revise, name: 'Étoile' })
    await fail({ ...revise, change: randomUUID() })
    await fail({ action: 'launch', id: draft.id })
    const due = Date.now() + 7200000
    const proposed = {
      ...revise,
      texture: undefined,
      image: '897',
      draft: false,
      name: 'Printemps',
      expectedRevision: 2,
      change: randomUUID(),
      due,
    }
    const final = await save(proposed)
    expect(final.texture).toBeUndefined()
    expect(final).toMatchObject({
      step: 'scheduled',
      due,
      name: 'Printemps',
      revision: 3,
      image: '897',
      id: draft.id,
    })
    expect(await save(proposed)).toEqual(final)
    expect(await run('jobs')).toHaveLength(1)
    await fail(revise)
    const paused = await save({ ...revise, change: randomUUID(), expectedRevision: 3 })
    expect(paused).toMatchObject({ step: 'draft', revision: 4, id: draft.id })
    await save({ id: draft.id, action: 'cancel', expectedRevision: 4 })
    await fail({ ...revise, expectedRevision: 5 })
    expect((await run('jobs'))[0]).toMatchObject({ step: 'cancelled', name: 'Ciel' })
  } finally {
    await server.dispose()
  }
}, 12000)
test('edited series keep distinct names, textures, order and the place model, even across a batch retry', async () => {
  const server = await testServer()
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const run = (name, body, headers = {}) => json(name, body, headers, c, server)
    await run('profile', ugcProfile)
    const admin = { 'X-Rayro-Owner': owner }
    await run('file/texture-232', tiny, admin)
    await run('library', { masks: [{ texture: '232', name: 'Hiver', id: '112' }], template: '232' }, admin)
    await run('known-textures')
    const blue = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgNdr7HwADKAH0M6ZUEQAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    const a = randomUUID(),
      b = randomUUID()
    await run('file/' + a, tiny)
    await run('file/' + b, blue)
    const same = { profile: JAPAN, place: PLACE, universe: UNIVERSE }
    const batch = {
      ...same,
      id: randomUUID(),
      draft: true,
      autoArchive: false,
      items: [
        { id: randomUUID(), name: 'Étoile', description: '', image: '232' },
        { id: randomUUID(), name: 'Nuit', description: '', texture: b },
      ],
    }
    const original = await run('jobs/batch', batch)
    const item = original[1]
    const revise = {
      ...same,
      action: 'edit',
      id: item.id,
      texture: b,
      change: randomUUID(),
      expectedRevision: 1,
      draft: true,
      name: 'Astres',
      description: 'Net',
      autoArchive: false,
    }
    for (const extra of [
      { image: '232', texture: undefined },
      { image: '229', texture: undefined },
      { texture: a },
      { mesh: '17' },
      { name: 'e\u0301TOILE' },
    ]) {
      const res = await send('jobs', { ...revise, ...extra }, {}, c, server)
      expect(res.status).toBe(400)
    }
    expect((await run('jobs')).find((j) => j.id === item.id)).toEqual(item)
    const changed = await run('jobs', revise)
    expect(changed).toMatchObject({
      revision: 2,
      name: 'Astres',
      texture: b,
      created: item.created,
      batch: { id: batch.id, index: 2, count: 2 },
    })
    const plan = {
      ...same,
      id: randomUUID(),
      batch: batch.id,
      action: 'later',
      items: original.map((j) => ({
        id: j.id,
        current: j.step,
        due: j.due,
        expectedRevision: j.revision,
        next: Date.now() + 3600_000,
      })),
    }
    expect((await send('jobs/plan', plan, {}, c, server)).status).toBe(409)
    const refreshed = await run('jobs/batch', batch)
    expect(refreshed).toEqual([original[0], changed])
    expect(await run('jobs')).toHaveLength(2)
  } finally {
    await server.dispose()
  }
}, 12000)

test('item costs stay scoped and changes are atomic, versioned and safe to retry after a lost response', async () => {
  const path = 'item-costs'
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  const prices = { advance: 1500, repaid: 120, upload: 80, creation: 0, promotion: 0 }
  const changes = ['7', '8', '9'].map((item) => ({
    item,
    version: 0,
    costs: { ...prices, unexpected: 'private' },
  }))
  expect((await send(path, { changes: [...changes, changes[1]] })).status).toBe(400)
  expect(
    (
      await send(path, {
        changes: [...changes, { item: '13', version: 0, costs: { ...prices, repaid: 2000 } }],
      })
    ).status,
  ).toBe(400)
  expect(
    (
      await send(path, {
        changes: [...changes, { item: '13', version: 0, costs: { ...prices, upload: '50' } }],
      })
    ).status,
  ).toBe(400)
  expect(
    (
      await send(path, {
        changes: [...changes, { item: '13', version: 0, costs: { ...prices, promotion: -1 } }],
      })
    ).status,
  ).toBe(400)
  expect(await json(path)).toEqual([])
  const rows = await json(path, { changes })
  expect(rows).toHaveLength(3)
  expect(rows[0].costs).toEqual(prices)
  expect(rows.every((x) => x.version === 1)).toBe(true)
  expect(await json(path, { changes })).toEqual(rows)
  await json('profile', { group: '452' })
  expect(await json('item-costs?p=452')).toEqual([])
  const one = await json(path, { changes: [{ item: '8', version: 1, costs: { ...prices, promotion: 999 } }] })
  const stale = [
    { item: '7', version: 1, costs: null },
    { item: '8', version: 1, costs: { ...prices, promotion: 1 } },
  ]
  expect((await send(path, { changes: stale })).status).toBe(409)
  expect(await json(path)).toEqual(one)
  const removed = await json(path, { changes: stale.slice(0, 1) })
  expect(removed[0]).toMatchObject({ item: '7', version: 2, costs: null })
  expect((await send(path, { changes })).status).toBe(409)
  expect(await json(path)).toEqual(removed)
  expect(await json('item-costs?p=452')).toEqual([])
})

test('film history survives retries, preserves a removed shot and disappears with its parent', async () => {
  const left = { ...clip(), title: 'One' },
    right = { ...clip(), title: 'Retired' }
  const id = randomUUID(),
    path = 'project-history?id=' + id
  const doc = {
    safeRetry: true,
    id,
    name: 'Rayro',
    version: 0,
    data: { format: '1:1', clips: [left, right] },
  }
  const before = await json('projects', doc)
  expect(await json('projects', doc)).toEqual(before)
  expect(await json(path)).toMatchObject({ current: { version: 1 }, versions: [] })
  doc.data.clips.pop()
  doc.version = 1
  const next = await json('projects', doc)
  expect(next.version).toBe(2)
  expect(await json('projects', doc)).toEqual(next)
  expect(await json('projects', { ...doc, version: 2 })).toEqual(next)
  expect((await send('projects', { ...doc, name: 'Stale' })).status).toBe(409)
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  await json('profile', { group: '615' })
  expect((await send(path + '&p=615')).status).toBe(404)
  expect((await send(path + '&version=1&p=615')).status).toBe(404)
  expect((await send(path + '&version=-1')).status).toBe(400)
  expect((await send(path + '&version=0')).status).toBe(400)
  expect((await send(path + '&version=2')).status).toBe(404)
  for (let v = 2; v < 19; v++) {
    left.text = 'Test ' + v
    const saved = await json('projects', { ...doc, version: v })
    expect(saved.version).toBe(v + 1)
  }
  const list = await json(path)
  expect(list.versions).toHaveLength(12)
  expect(list.current).toMatchObject({ version: 19, count: 1 })
  expect(list.versions[0].version).toBe(18)
  expect(list.versions.at(-1)).toMatchObject({ version: 1, count: 2, missing: 1 })
  const former = await json(path + '&version=1')
  expect(former).toEqual(before)
  const copied = await json('projects', { ...former, id: randomUUID(), version: 0, name: 'Copy' })
  expect(copied.data.clips[1].title).toBe('Retired')
  const drop = { id, remove: true, version: 19, safeRetry: true }
  expect((await send('projects', { ...drop, version: 17 })).status).toBe(409)
  expect(await json('projects', drop)).toEqual({ ok: true })
  expect(await json('projects', drop)).toEqual({ ok: true })
  expect((await send(path + '&version=1')).status).toBe(404)
  expect((await send(path)).status).toBe(404)
  expect((await send('projects', { ...doc, version: 18 })).status).toBe(409)
  expect((await send('projects', { ...before, version: 0, safeRetry: true })).status).toBe(409)
  expect(await json('projects')).toEqual([copied])
  await json('projects', { id: copied.id, version: 1, remove: true })
})

test('storage only reuses matching file types in the same group, keeps the library private, tracks live references', async () => {
  const group = '8861',
    other = '8862'
  await json('profile', { group })
  await json('profile', { group: other })
  const path = 'storage?p=' + group,
    lookup = 'media-match?p=' + group
  const id = randomUUID()
  const route = (kind, uuid = randomUUID()) => 'file/' + uuid + '?p=' + group + '&reuse=1&type=' + kind
  const stamp = { kind: 'image', fingerprint: createHash('sha256').update(tiny).digest('base64') }
  expect((await send(path, undefined, {}, '')).status).toBe(401)
  expect((await send(lookup, stamp, {}, '')).status).toBe(401)
  expect((await send(lookup, { ...stamp, kind: 'rig' })).status).toBe(400)
  expect((await send(lookup, { ...stamp, fingerprint: 'abc' })).status).toBe(400)
  expect((await json(lookup, stamp)).id).toBeNull()
  expect((await json(route('image', id), tiny)).id).toBe(id)
  expect((await json(lookup, stamp)).id).toBe(id)
  expect((await json(lookup, { ...stamp, kind: 'audio' })).id).toBeNull()
  expect((await json('media-match?p=' + other, stamp)).id).toBeNull()
  const sentAgain = await Promise.all([json(route('image'), tiny), json(route('image'), tiny)])
  expect(sentAgain).toEqual([{ id }, { id }])
  const initial = await json(path)
  expect(initial.database).toBeGreaterThan(0)
  expect(initial.group.types.image).toEqual({ count: 1, bytes: tiny.byteLength })
  expect(initial.group.saved).toBe(3 * tiny.byteLength)
  expect(initial.group.pending).toBe(tiny.byteLength)
  expect(initial.group.unlinked).toHaveLength(0)
  expect(JSON.stringify(initial)).not.toContain(stamp.fingerprint)
  expect((await send(path, { confirm: group, remove: [id] })).status).toBe(409)
  expect((await send(path, { confirm: other, remove: [id] })).status).toBe(400)
  expect((await send(path, { confirm: group, remove: ['r6-studio'] })).status).toBe(400)
  const c = clip()
  c.face = { name: 'file', file: id }
  const doc = { id: randomUUID(), data: { format: '1:1', clips: [c] }, name: 'Test' }
  const project = 'projects?p=' + group
  expect((await send('projects?p=' + other, doc)).status).toBe(404)
  expect(await json('projects?p=' + other)).toHaveLength(0)
  const submission = {
    id: randomUUID(),
    name: 'Fichier du groupe',
    texture: id,
    action: 'create',
    draft: true,
  }
  expect((await send('jobs?p=' + other, submission)).status).toBe(400)
  expect(await json('jobs?p=' + other)).toHaveLength(0)
  const mine = await json('recovery-key?p=' + group + '&space=atelier')
  const theirs = await json('recovery-key?p=' + other + '&space=atelier')
  expect(mine.key).not.toEqual(theirs.key)
  expect(mine.scope).not.toEqual(theirs.scope)
  const result = await json(project, doc)
  expect((await json(path)).group.pending).toBe(0)
  delete c.face
  const next = await json(project, { ...doc, version: result.version })
  expect((await json(path)).group.pending).toBe(0)
  await json(project, { id: doc.id, version: next.version, remove: true })
  expect((await json(path)).group.pending).toBe(tiny.byteLength)
  c.clothing = { shirt: { file: randomUUID(), name: 'Shirt' } }
  expect((await send(project, { ...doc, id: randomUUID() })).status).toBe(404)
  delete c.clothing
  c.face = { file: id, name: 'Valid' }
  expect((await json(project, { ...doc, id: randomUUID() })).version).toBe(1)
  expect((await json('storage?p=' + other)).group.types.image).toEqual({ count: 0, bytes: 0 })
})
test('one automatic sale requires separate consent, exact terms, a verified archive and moderation', async () => {
  const paid = []
  let approvedAt, createdTime
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.host === 'itemconfiguration.roblox.com') {
      const listing = {
        id: '958',
        creator: { Group: { GroupId: +JAPAN } },
        name: 'Mask',
        createdTime: (createdTime ??= new Date().toISOString()),
        description: 'Go',
        moderationStatus: 3,
        marketplaceItemDetails: { assetDetails: { assetType: 42 } },
        saleStatus: 1,
        cannotBePublishedReason: 0,
        isCollectible: false,
      }
      if (url.pathname === '/v1/items/by-creator') return Reply.json({ items: [listing] })
      if (url.pathname === '/v1/items') {
        approvedAt ??= Date.now()
        return Reply.json({ item: listing })
      }
      if (url.pathname === '/v1/collectibles' && req.method === 'POST') paid.push(await req.clone().json())
    }
    return fake(req)
  })
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const call = (name, body) => json(name, body, {}, c, server)
    const attempt = (body) => send('jobs', body, {}, c, server)
    await call('profile', ugcProfile)
    const sale = {
      start: Date.now() + 3600_000,
      price: 61,
      regional: false,
      authorization: { fee: 125, payer: '295' },
    }
    const body = { ...newJob(), draft: false, autoArchive: true, confirmSale: JAPAN, sale }
    expect((await attempt(body)).status).toBe(403)
    const data = { ...body, ownerCode: owner }
    expect((await attempt({ ...data, confirmSale: '9' })).status).toBe(403)
    expect((await attempt({ ...data, sale: { ...sale, price: 0 } })).status).toBe(400)
    expect((await attempt({ ...data, autoArchive: false })).status).toBe(400)
    const later = { ...data, id: randomUUID(), due: Date.now() + 180000 }
    const scheduled = await call('jobs', later)
    expect(scheduled.sale.state).toBe('waiting')
    expect(JSON.stringify(scheduled)).not.toContain(owner)
    expect((await attempt({ action: 'cancel', id: later.id })).status).toBe(409)
    const stop = await call('jobs', {
      action: 'stopSale',
      id: later.id,
      expectedRevision: scheduled.revision,
    })
    expect(stop.sale.state).toBe('stopped')
    await call('jobs', { action: 'cancel', id: later.id })
    const review = await call('jobs', {
      ...later,
      id: randomUUID(),
      ownerCode: undefined,
      sale: { ...sale, authorization: undefined, state: 'waiting' },
    })
    expect(review.sale.state).toBe('review')
    await call('jobs', { action: 'cancel', id: review.id })
    expect(paid.length).toBe(0)
    const job = await call('jobs', data)
    const get = async () => (await call('jobs')).find((j) => j.id === job.id)
    const waitFor = async (ok) => {
      const end = Date.now() + 50000
      do {
        const result = await get()
        if (ok(result)) return result
        if (result.step === 'error' || result.sale.state === 'stopped')
          throw Error(result.reason || result.sale.note)
        await new Promise((resolve) => setTimeout(resolve, 300))
      } while (Date.now() < end)
      throw Error('Timed out waiting for ' + (await get()).step)
    }
    await waitFor((j) => j.step === 'ready')
    expect(paid.length).toBe(0)
    await call('jobs', { action: 'checkListing', id: job.id })
    const result = await waitFor((j) => j.sale.state === 'accepted')
    expect(result).toMatchObject({ marketId: '958', automatic: true, archiveZ: 11, step: 'archived' })
    expect(approvedAt).toBeGreaterThanOrEqual(result.submittedAt)
    expect(paid).toHaveLength(1)
    expect(paid[0]).toMatchObject({
      targetId: 958,
      creatorGroupId: +JAPAN,
      publisherUserId: 295,
      agreedPublishingFee: 125,
      priceInRobux: 61,
      optOutFromRegionalPricing: true,
      onSaleTime: new Date(sale.start).toISOString(),
    })
    expect((await call('offer', { action: 'estimate', id: '958' })).receipt.state).toBe('accepted')
    await call('jobs', data)
    expect(paid).toHaveLength(1)
  } finally {
    await server.dispose()
  }
}, 110000)

test('R6 fallback accepts only catalog wearables in UGC, reads the attachment once and never saves', async () => {
  let scripts = 0
  const nodes = [
    { id: 1, parent: -1, kind: 'Accessory', props: {} },
    { id: 2, parent: 1, kind: 'MeshPart', props: { MeshId: 'rbxassetid://65' } },
  ]
  const root = 'universes/' + UNIVERSE + '/places/' + PLACE + '/versions/16'
  const task = root + '/luau-execution-sessions/test/tasks/1'
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.host === 'assetdelivery.roblox.com') {
      expect(req.headers.has('x-api-key')).toBe(false)
      if (url.searchParams.get('id') === '321') return new Reply('model')
      return new Reply('Private file', { status: 401 })
    }
    if (url.host === 'economy.roblox.com' && url.pathname.includes('/711/'))
      return Reply.json({ Name: 'Audio', AssetId: 711, AssetTypeId: 3 })
    if (
      url.host === 'apis.roblox.com' &&
      url.pathname === '/cloud/v2/' + root + '/luau-execution-session-tasks'
    ) {
      expect(req.headers.get('x-api-key')).toBe(place)
      const { script } = await req.json()
      expect(script).toContain('local itemId=333')
      expect(script).toContain('InsertService')
      expect(script).toContain('container:Destroy()')
      expect(script).not.toMatch(/\.Parent\s*=|SavePlace|Publish|CreateAsset|require\(/)
      scripts++
      return Reply.json({ path: task })
    }
    if (url.host === 'apis.roblox.com' && url.pathname === '/cloud/v2/' + task)
      return Reply.json({ state: 'COMPLETE', output: { results: [{ done: true, nodes }] } })
    return fake(req)
  })
  try {
    const cookie = readCookie(await send('login', { code: owner }, {}, '', server))
    const fit = (id) => send('wearable', { id }, {}, cookie, server)
    await json('profile', profile, {}, cookie, server)
    expect((await send('wearable', { id: '333' }, {}, '', server)).status).toBe(401)
    expect((await fit('333')).status).toBe(403)
    expect(await (await fit('321')).text()).toBe('model')
    await json('profile', ugcProfile, {}, cookie, server)
    expect((await fit('711')).status).toBe(400)
    expect((await fit('333;print()')).status).toBe(400)
    expect(scripts).toBe(0)
    const results = await Promise.all([fit('333'), fit('333')])
    for (const r of results) expect(await r.json()).toEqual(nodes)
    expect(await (await fit('333')).json()).toEqual(nodes)
    expect(scripts).toBe(1)
  } finally {
    await server.dispose()
  }
}, 20000)

const enableSale = (p) => ({
  action: 'enable',
  confirmGroup: JAPAN,
  confirm: true,
  expectedVersion: p.settingsVersion,
  ownerCode: owner,
  payer: '295',
  price: 90,
  regional: true,
  maxFee: 150,
  count: 2,
})

test('device auto-sale validates access once, reserves atomically and cancels outstanding plans', async () => {
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.pathname === '/v1/collectibles/publishing-fees/preview') {
      expect(url.searchParams.get('AssetType')).toBe('42')
      expect(req.headers.get('x-api-key')).toBe(market)
      return Reply.json({ publishingFeeInRobux: 125, publishingFeeType: 2 })
    }
    return fake(req)
  })
  try {
    const login = async () => readCookie(await send('login', { code: owner }, {}, '', server))
    const c = await login(),
      other = await login()
    const call = (name, body, who = c) => json(name, body, {}, who, server)
    const attempt = (name, body, who = c) => send(name, body, {}, who, server)
    const p = await call('profile', { ...ugcProfile, credentials: { assets, place } })
    const config = { ...enableSale(p), marketKey: market }
    expect((await call('auto-sale')).rule).toBeNull()
    expect(await call('auto-sale', { action: 'preview', marketKey: market })).toEqual({ fee: 125 })
    for (const bad of [
      { confirmGroup: '17' },
      { ownerCode: 'not authorized' },
      { confirm: false },
      { maxFee: -1 },
      { count: 0 },
      { count: 31 },
      { marketKey: assets },
      { marketKey: '_|WARNING:-DO-NOT-SHARE-THIS' },
      { payer: '296' },
    ])
      expect((await attempt('auto-sale', { ...config, ...bad })).status).toBeGreaterThanOrEqual(400)
    expect((await call('session')).profiles[0].keys.market).toBe(false)
    const saved = await call('auto-sale', config)
    expect(saved.profile.keys.market).toBe(true)
    expect(saved.rule).toMatchObject({ remaining: 2, username: 'Tester', price: 90, maxFee: 150 })
    expect(JSON.stringify(saved)).not.toContain(market)
    expect(JSON.stringify(saved)).not.toContain(owner)
    expect((await call('auto-sale', undefined, other)).rule).toBeNull()
    const use = { id: saved.rule.id, start: null, maxFee: 800, payer: '17', price: 1 }
    const job = { ...newJob(), draft: false, autoArchive: true, autoSale: use, due: Date.now() + 3600000 }
    expect((await attempt('jobs', job, other)).status).toBe(409)
    for (const bad of [
      { draft: true },
      { autoArchive: false },
      { mesh: '333' },
      { due: saved.rule.until },
      { autoSale: { id: use.id } },
      { autoSale: { ...use, id: randomUUID() } },
      { sale: { start: null, price: 20, regional: true } },
    ])
      expect((await attempt('jobs', { ...job, ...bad })).status).toBeGreaterThanOrEqual(400)
    const res = await call('jobs', job)
    expect(res.sale).toMatchObject({
      price: 90,
      state: 'waiting',
      authorization: { payer: '295', fee: 150 },
      start: null,
      rule: use.id,
    })
    expect((await call('jobs', job)).id).toBe(res.id)
    expect((await call('auto-sale')).rule.remaining).toBe(1)
    const results = await Promise.all([1, 2].map(() => attempt('jobs', { ...job, id: randomUUID() })))
    expect(results.map((x) => x.status).sort()).toEqual([200, 409])
    expect((await call('auto-sale')).rule.remaining).toBe(0)
    expect((await attempt('auto-sale', { action: 'disable', id: use.id }, other)).status).toBe(409)
    expect((await call('auto-sale', { action: 'disable', id: use.id })).rule).toBeNull()
    expect((await call('jobs')).map((j) => j.sale.state)).toEqual(['stopped', 'stopped'])
    const { rule } = await call('auto-sale', enableSale(saved.profile))
    const image = async () => (await call('file/' + randomUUID() + '?type=image', tiny)).id
    const batch = {
      id: randomUUID(),
      profile: JAPAN,
      place: PLACE,
      universe: UNIVERSE,
      draft: false,
      autoArchive: true,
      autoSale: { id: rule.id, start: null },
      items: [{ id: randomUUID(), name: 'Bulk', texture: await image(), due: job.due }],
    }
    const [mask] = await call('jobs/batch', batch)
    expect(mask.sale.rule).toBe(rule.id)
    await call('jobs/batch', batch)
    expect((await call('auto-sale')).rule.remaining).toBe(1)
    expect(
      (
        await attempt('jobs/plan', {
          id: randomUUID(),
          batch: batch.id,
          profile: JAPAN,
          place: PLACE,
          universe: UNIVERSE,
          action: 'draft',
          items: [{ id: mask.id, current: 'scheduled', due: mask.due }],
        })
      ).status,
    ).toBe(409)
    await call('logout', {})
    expect((await call('jobs', undefined, other)).find((j) => j.id === mask.id).sale.state).toBe('stopped')
  } finally {
    await server.dispose()
  }
})

test('immediate auto-sale sends a single paid request after verification and reads back on-sale status', async () => {
  const posted = []
  let listed = false,
    approved = false,
    createdTime
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.host === 'itemconfiguration.roblox.com') {
      const listing = {
        id: '965',
        creator: { Group: { GroupId: +JAPAN } },
        name: 'Mask',
        description: 'Go',
        createdTime: listed ? (createdTime ??= new Date().toISOString()) : '',
        moderationStatus: approved ? 3 : 1,
        marketplaceItemDetails: { assetDetails: { assetType: 42 } },
        saleStatus: posted.length ? 0 : 1,
        cannotBePublishedReason: 0,
        isCollectible: !!posted.length,
      }
      if (url.pathname === '/v1/items/by-creator') return Reply.json({ items: listed ? [listing] : [] })
      if (url.pathname === '/v1/items') return Reply.json({ item: listing })
      if (url.pathname === '/v1/collectibles' && req.method === 'POST') posted.push(await req.clone().json())
    }
    return fake(req)
  })
  try {
    const c = readCookie(await send('login', { code: owner }, {}, '', server))
    const call = (name, body) => json(name, body, {}, c, server)
    const p = await call('profile', ugcProfile)
    const { rule } = await call('auto-sale', enableSale(p))
    const texture = (await call('file/' + randomUUID() + '?type=image', tiny)).id
    const body = {
      ...newJob(),
      texture,
      image: undefined,
      draft: false,
      autoArchive: true,
      autoSale: { id: rule.id, start: null },
    }
    const job = await call('jobs', body)
    const status = async () => (await call('jobs')).find((j) => j.id === job.id)
    await expect.poll(async () => (await status()).step, { timeout: 57000, interval: 500 }).toBe('ready')
    expect(posted).toHaveLength(0)
    const start = { action: 'start', item: job.id, additional: [], confirm: true }
    const desk = await call('desktop', start)
    await expect
      .poll(async () => (await call('desktop')).phase, { timeout: 10000, interval: 400 })
      .toBe('open')
    listed = true
    await call('desktop', { action: 'stop', ticket: desk.ticket })
    await expect
      .poll(async () => (await status()).awaitingReview, { timeout: 10000, interval: 400 })
      .toBe(true)
    expect((await status()).step).toBe('ready')
    expect(posted).toHaveLength(0)
    expect((await send('desktop', start, {}, c, server)).status).toBe(409)
    approved = true
    await call('jobs', { action: 'checkListing', id: job.id })
    await expect
      .poll(async () => !!(await status()).sale.confirmedAt, { timeout: 58000, interval: 500 })
      .toBe(true)
    expect(await status()).toMatchObject({
      step: 'archived',
      marketId: '965',
      automatic: true,
      archiveZ: 11,
      sale: { state: 'accepted', chargedFee: 125, start: null },
    })
    await call('jobs', body)
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({
      targetId: 965,
      agreedPublishingFee: 125,
      priceInRobux: 90,
      creatorGroupId: +JAPAN,
      publisherUserId: 295,
    })
    expect(posted[0]).not.toHaveProperty('onSaleTime')
  } finally {
    await server.dispose()
  }
}, 125000)

test('cloud Studio opens once after verified readback without any tab or desktop request', async () => {
  const calls = []
  const server = await testServer(async (req) => {
    if (new URL(req.url).host === 'fake.us-east.modal.run') calls.push(await req.clone().json())
    return fake(req)
  })
  try {
    const phone = readCookie(await send('login', { code: owner }, {}, '', server))
    const other = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body, device = phone) => json(name, body, {}, device, server)
    await data('profile', ugcProfile)
    const b = { ...newJob(), draft: false, openStudio: true, due: Date.now() + 1100 }
    await data('jobs', b)
    await data('jobs', b)
    expect((await data('jobs'))[0].studio).toBe('queued')
    expect((await data('jobs', undefined, other))[0].studio).toBe('other')
    expect((await send('desktop', { action: 'cancelPlan', item: b.id }, {}, other, server)).status).toBe(409)
    const starts = () => calls.filter((x) => x.action === 'start')
    expect(starts()).toHaveLength(0)
    // Nothing calls the Worker during this wait. The alarm has to prepare,
    // start, collect the provider result and arm the encrypted session itself.
    await expect
      .poll(() => calls.some((c) => c.action === 'status'), { timeout: 53000, interval: 400 })
      .toBe(true)
    await expect.poll(async () => (await data('jobs'))[0].studio).toBe('open')
    expect(starts()).toHaveLength(1)
    const desk = await data('desktop')
    expect(desk).toMatchObject({ item: b.id, phase: 'open', items: [b.id] })
    expect((await data('desktop', undefined, other)).phase).toBe('occupied')
    expect((await data('jobs'))[0]).toMatchObject({ step: 'ready', verifiedVersion: '16' })
    await data('desktop', { action: 'stop', ticket: desk.ticket })
    await data('jobs', b)
    expect((await data('jobs'))[0].studio).toBeUndefined()
    expect(starts()).toHaveLength(1)
  } finally {
    await server.dispose()
  }
}, 65000)

test('cloud Studio plans can be stopped independently and revocation cannot start a guest', async () => {
  const server = await testServer()
  try {
    const phone = readCookie(await send('login', { code: owner }, {}, '', server))
    const other = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body, device = phone) => json(name, body, {}, device, server)
    await data('profile', ugcProfile)
    const b = { ...newJob(), draft: false, openStudio: true, due: Date.now() + 3600000 }
    expect((await send('jobs', { ...b, draft: true }, {}, phone, server)).status).toBe(400)
    expect((await send('jobs', { ...b, due: Date.now() + 32 * 86400000 }, {}, phone, server)).status).toBe(
      409,
    )
    await data('jobs', b)
    await data('desktop', { action: 'cancelPlan', item: b.id })
    expect((await data('jobs'))[0].step).toBe('scheduled')
    expect((await data('jobs'))[0].studio).toBeUndefined()
    await data('jobs', { ...b, id: randomUUID() })
    await data('logout', {})
    expect((await data('jobs', undefined, other)).every((j) => !j.studio && j.step === 'scheduled')).toBe(
      true,
    )
  } finally {
    await server.dispose()
  }
})

test('cloud Studio batch gives the guest only a revocable progress hint, never a publishing scope', async () => {
  let command,
    listed = false,
    serial = 980
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.host === 'fake.us-east.modal.run') {
      const data = await req.clone().json()
      if (data.action === 'start') command = data
    }
    if (url.pathname === '/assets/v1/operations/image1')
      return Reply.json({ done: true, response: { assetType: 'Image', assetId: ++serial } })
    if (url.host === 'itemconfiguration.roblox.com' && url.pathname === '/v1/items/by-creator') {
      const match = {
        id: '913',
        name: 'Dawn',
        description: 'Go',
        creator: { Group: { GroupId: +JAPAN } },
        marketplaceItemDetails: { assetDetails: { assetType: 42 } },
        moderationStatus: 1,
        saleStatus: 1,
        isCollectible: false,
        createdTime: new Date().toISOString(),
      }
      return Reply.json({ items: listed ? [match] : [] })
    }
    return fake(req)
  })
  try {
    const phone = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body) => json(name, body, {}, phone, server)
    const p = await data('profile', ugcProfile)
    const { rule } = await data('auto-sale', enableSale(p))
    const other = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgNdr7HwADKAH0M6ZUEQAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    const image = async (blob) => (await data('file/' + randomUUID() + '?type=image', blob)).id
    const start = Date.now() + 3600000,
      starts = [start, start + 3600000]
    const b = {
      id: randomUUID(),
      profile: JAPAN,
      place: PLACE,
      universe: UNIVERSE,
      draft: false,
      autoArchive: true,
      openStudio: true,
      autoSale: { id: rule.id, start, starts, allowLate: true },
      items: [
        { id: randomUUID(), name: 'Dawn', texture: await image(tiny) },
        { id: randomUUID(), name: 'Rain', texture: await image(other) },
      ],
    }
    const invalid = { ...b, autoSale: { ...b.autoSale, starts: [start, null] } }
    expect((await send('jobs/batch', invalid, {}, phone, server)).status).toBe(400)
    expect(await data('jobs')).toHaveLength(0)
    expect((await data('auto-sale')).rule.remaining).toBe(2)
    const created = await data('jobs/batch', b)
    expect(created.map((j) => j.sale.start)).toEqual(starts)
    expect((await data('auto-sale')).rule.remaining).toBe(0)
    await expect.poll(() => !!command, { timeout: 85000, interval: 250 }).toBe(true)
    const packet = await json(
      'desktop/files?id=' + command.session,
      undefined,
      { Authorization: 'Bearer ' + command.access },
      '',
      server,
    )
    const progress = (key) => send('desktop/progress', undefined, { 'X-Rayro-Progress': key }, '', server)
    expect(packet.progress).toMatch(/^[a-zA-Z0-9_-]{43}$/)
    expect((await progress(command.access)).status).toBe(403)
    await expect
      .poll(async () => (await data('desktop')).phase, { timeout: 10000, interval: 450 })
      .toBe('open')
    expect(await (await progress(packet.progress)).text()).toBe('00')
    expect((await send('jobs', undefined, { 'X-Rayro-Progress': packet.progress }, '', server)).status).toBe(
      401,
    )
    for (const path of ['desktop', 'jobs', 'session'])
      expect(JSON.stringify(await data(path))).not.toContain(packet.progress)
    listed = true
    // The alarm must find it without a browser refresh or a manual lookup.
    await expect
      .poll(async () => await (await progress(packet.progress)).text(), { timeout: 26000, interval: 300 })
      .toBe('10')
    const first = (await data('jobs')).find((j) => j.id === b.items[0].id)
    expect(first).toMatchObject({
      reviewId: '913',
      awaitingReview: true,
      step: 'ready',
      sale: { state: 'waiting' },
    })
    expect(first.marketId).toBeUndefined()
    await data('desktop', { action: 'stop', ticket: command.session })
    expect((await progress(packet.progress)).status).toBe(403)
  } finally {
    await server.dispose()
  }
}, 110000)

test('cloud Studio release needs no browser calls after scheduling once Roblox reports submission', async () => {
  const posted = [],
    calls = []
  let listedAt = '',
    verified = false,
    approvalReads = 0
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    if (url.host === 'fake.us-east.modal.run') {
      const command = await req.clone().json()
      calls.push(command.action)
      // Simulate Roblox accepting the initial creator-confirmed Studio upload.
      if (command.action === 'status') listedAt ||= new Date().toISOString()
    }
    if (url.host === 'itemconfiguration.roblox.com') {
      const listing = {
        id: '934',
        name: 'Away',
        description: 'Go',
        creator: { Group: { GroupId: +JAPAN } },
        createdTime: listedAt,
        marketplaceItemDetails: { assetDetails: { assetType: 42 } },
        moderationStatus: 3,
        saleStatus: posted.length ? 0 : 1,
        cannotBePublishedReason: 0,
        isCollectible: !!posted.length,
      }
      if (url.pathname === '/v1/items/by-creator')
        return Reply.json({ items: listedAt ? [{ ...listing, moderationStatus: 1 }] : [] })
      if (url.pathname === '/v1/items') {
        if (posted.length) verified = true
        else approvalReads++
        return Reply.json({ item: listing })
      }
      if (url.pathname === '/v1/collectibles' && req.method === 'POST')
        posted.push({ at: Date.now(), body: await req.clone().json() })
    }
    return fake(req)
  })
  try {
    const phone = readCookie(await send('login', { code: owner }, {}, '', server))
    const data = (name, body) => json(name, body, {}, phone, server)
    const p = await data('profile', ugcProfile)
    const { rule } = await data('auto-sale', enableSale(p))
    const texture = (await data('file/' + randomUUID() + '?type=image', tiny)).id
    const start = Date.now() + 65000
    const input = {
      ...newJob(),
      draft: false,
      autoArchive: true,
      texture,
      image: undefined,
      name: 'Away',
      due: Date.now() + 1000,
      openStudio: true,
      autoSale: { id: rule.id, start, allowLate: true },
    }
    const created = await data('jobs', input)
    // Only inspect the simulated upstream's counters. Do not query the app
    // until the alarms have sent the order, verified it, and ended the guest.
    await expect.poll(() => verified && calls.includes('stop'), { timeout: 158000, interval: 700 }).toBe(true)
    const job = (await data('jobs')).find((j) => j.id === created.id)
    expect(job).toMatchObject({
      step: 'archived',
      marketId: '934',
      automatic: true,
      sale: { state: 'accepted', start, chargedFee: 125 },
    })
    expect(job.sale.confirmedAt).toBeGreaterThan(start)
    expect(approvalReads).toBeGreaterThan(1)
    expect(calls.filter((v) => v === 'start')).toHaveLength(1)
    expect(posted).toHaveLength(1)
    expect(posted[0].at).toBeGreaterThanOrEqual(start)
    expect(posted[0].body).toMatchObject({
      targetId: 934,
      agreedPublishingFee: 125,
      priceInRobux: 90,
      creatorGroupId: +JAPAN,
    })
    expect(posted[0].body).not.toHaveProperty('onSaleTime')
  } finally {
    await server.dispose()
  }
}, 175000)

test('video asset reads never contact Open Cloud or forward any credentials, even when keys exist', async () => {
  const calls = []
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    calls.push({
      host: url.host,
      key: req.headers.get('x-api-key'),
      cookie: req.headers.get('cookie'),
      auth: req.headers.get('authorization'),
    })
    if (url.host === 'assetdelivery.roblox.com') {
      const id = url.searchParams.get('id')
      if (id === '51') return new Reply('Restricted', { status: 401 })
      if (id === '54')
        return new Reply(null, {
          status: 302,
          headers: { Location: 'https://test.rbxcdn.com/abc', 'Roblox-AssetId': '52' },
        })
      return new Reply(null, {
        status: 302,
        headers: {
          Location: id === '52' ? 'https://test.rbxcdn.com/abc' : 'https://example.com/abc',
          'Roblox-AssetId': id,
        },
      })
    }
    if (url.host === 'test.rbxcdn.com') return new Reply('mesh')
    return fake(req)
  })
  try {
    const cookie = readCookie(await send('login', { code: owner }, {}, '', server))
    await json(
      'profile',
      { ...ugcProfile, credentials: { ...ugcProfile.credentials, catalog } },
      {},
      cookie,
      server,
    )
    const get = (id) => send('video-asset?id=' + id, undefined, {}, cookie, server)
    calls.length = 0
    expect((await send('video-asset?id=52', undefined, {}, '', server)).status).toBe(401)
    expect((await get('bad')).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect((await get('51')).status).toBe(403)
    expect(await (await get('52')).text()).toBe('mesh')
    expect((await get('53')).ok).toBe(false)
    expect((await get('54')).status).toBe(422)
    expect(calls.map((x) => x.host)).toEqual([
      'assetdelivery.roblox.com',
      'assetdelivery.roblox.com',
      'test.rbxcdn.com',
      'assetdelivery.roblox.com',
      'assetdelivery.roblox.com',
    ])
    for (const call of calls) expect(call).toMatchObject({ key: null, cookie: null, auth: null })
  } finally {
    await server.dispose()
  }
}, 20000)

test('private R6 model files are validated, deduplicated and scoped to their group and media type', async () => {
  const server = await testServer()
  try {
    const cookie = readCookie(await send('login', { code: owner }, {}, '', server))
    const post = (path, data) => send(path, data, {}, cookie, server)
    const read = (path, data) => json(path, data, {}, cookie, server)
    const upload = (kind, data) => read('file/' + randomUUID() + '?type=' + kind + '&reuse=1', data)
    const invalid = new Float32Array(24)
    invalid[1] = NaN
    expect((await post('file/' + randomUUID() + '?type=rigid', new Uint8Array(invalid.buffer))).status).toBe(
      400,
    )
    expect((await post('file/' + randomUUID() + '?type=surface', new Uint8Array(96))).status).toBe(400)
    const triangle = new Uint8Array(
      new Float32Array([0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1]).buffer,
    )
    const { id: modelFile } = await upload('rigid', triangle)
    const { id: privateFile } = await upload('surface', tiny)
    const invalidWrap = new Uint8Array(96)
    expect((await post('file/' + randomUUID() + '?type=wrap', invalidWrap)).status).toBe(400)
    for (const id of ['r6-cage', 'r15-atlas']) {
      const path = 'file/' + id + '?type=rig'
      expect((await post(path, invalidWrap)).status).toBe(403)
      expect((await send(path, invalidWrap, { 'X-Rayro-Owner': owner }, cookie, server)).status).toBe(400)
    }
    const wrap = new Uint8Array(wrapFile(Array(36).fill(0), new Uint8Array(24)))
    const { id: wrapId } = await upload('wrap', wrap)
    expect((await upload('wrap', wrap)).id).toBe(wrapId)
    wrap[wrap.length - 1] = 100
    expect((await post('file/' + randomUUID() + '?type=wrap', wrap)).status).toBe(400)
    expect((await upload('rigid', triangle)).id).toBe(modelFile)
    const shot = clip()
    shot.items.push({
      id: '125',
      kind: 8,
      mode: 'rigid',
      name: 'hat',
      image: '',
      slot: 'Tête',
      scale: 1,
      y: 0,
      z: 0,
      angle: 0,
      modelFile,
      privateFile,
      mount: {
        mesh: '100',
        texture: '101',
        anchor: 'HatAttachment',
        frame: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
        offset: [0, 0, 0],
        scale: [1, 1, 1],
        tint: [1, 1, 1],
      },
    })
    const doc = { id: randomUUID(), name: 'test', data: { format: '9:16', clips: [shot] } }
    expect((await read('projects', doc)).data.clips[0].items[0].modelFile).toBe(modelFile)
    const previous = structuredClone(doc)
    previous.id = randomUUID()
    const oldItem = previous.data.clips[0].items[0]
    oldItem.mount.size = [1, 1, 1]
    oldItem.mount.texture = ''
    oldItem.modelFile = (await upload('mesh', triangle)).id
    oldItem.privateFile = (await upload('image', tiny)).id
    expect((await read('projects', previous)).data.clips[0].items[0]).toMatchObject(oldItem)
    const layers = structuredClone(doc)
    layers.id = randomUUID()
    const jacket = layers.data.clips[0].items[0]
    const frame = jacket.mount.frame
    jacket.kind = 67
    jacket.mode = 'layered'
    jacket.mount.wrap = { inner: '87', outer: '88', reference: frame, cage: frame, bind: frame, file: wrapId }
    jacket.mount.maps = { normal: { id: '105', file: privateFile } }
    expect((await read('projects', layers)).data.clips[0].items[0]).toEqual(jacket)
    const renders = await read('renders')
    expect(renders.originals).toBe(false)
    const blocked = await post('renders', { ...createFilmJob(), film: layers.data })
    expect(blocked.status).toBe(400)
    expect((await blocked.json()).error).toContain('This device')
    expect(await read('renders')).toEqual(renders)
    layers.id = randomUUID()
    jacket.kind = { note: 'private data' }
    expect((await post('projects', layers)).status).toBe(400)
    jacket.kind = 67
    jacket.mount.wrap.file = privateFile
    expect((await post('projects', layers)).status).toBe(404)
    jacket.mount.wrap.file = wrapId
    jacket.mount.maps.normal.file = modelFile
    expect((await post('projects', layers)).status).toBe(404)
    const body = structuredClone(doc)
    body.id = randomUUID()
    const head = body.data.clips[0].items[0]
    head.kind = 79
    head.mode = 'body'
    const { anchor, ...piece } = head.mount
    Object.assign(piece, { modelFile, privateFile, target: { mesh: '90', file: modelFile, frame } })
    delete head.mount
    delete head.privateFile
    head.body = { mesh: piece.mesh, assembly: { pieces: [piece], sockets: { [anchor]: frame } } }
    expect((await read('projects', body)).data.clips[0].items[0]).toEqual(head)
    body.id = randomUUID()
    piece.target.file = privateFile
    expect((await post('projects', body)).status).toBe(404)
    piece.target.file = modelFile
    piece.privateFile = modelFile
    expect((await post('projects', body)).status).toBe(404)
    await read('profile', { group: '88', name: 'other' })
    jacket.mount.maps.normal.file = privateFile
    expect((await post('projects?p=88', layers)).status).toBe(404)
    expect((await post('projects?p=88', doc)).status).toBe(404)
    doc.id = randomUUID()
    shot.items[0].modelFile = privateFile
    expect((await post('projects', doc)).status).toBe(404)
    shot.items[0].modelFile = modelFile
    shot.items[0].privateFile = undefined
    expect((await post('projects', doc)).status).toBe(400)
  } finally {
    await server.dispose()
  }
}, 20000)

test('one PKCE grant for the group, exact dependencies only, single refresh and immediate disconnect', async () => {
  let exchanges = 0,
    refreshes = 0,
    revocations = 0,
    challenge = ''
  const traces = []
  const model = `<roblox version="4"><Item class="Accessory"><Properties><string name="Name">Test &amp; hat</string><int64 name="SourceAssetId">5678</int64></Properties>
  <Item class="Part"><Properties><string name="Name">Handle</string></Properties>
  <Item class="SpecialMesh"><Properties><Content name="MeshId"><url>rbxassetid://101</url></Content><Content name="TextureId"><url>rbxassetid://102</url></Content></Properties></Item>
  <Item class="Attachment"><Properties><string name="Name">HatAttachment</string><Vector3 name="Position"><X>0</X><Y>-0.1</Y><Z>0</Z></Vector3></Properties></Item>
  <Item class="Script"><Properties><ProtectedString name="Source"><![CDATA[never-ship-this]]></ProtectedString></Properties></Item>
  </Item></Item></roblox>`
  const layer = `<roblox version="4"><Item class="Accessory"><Properties><string name="Name">Jacket</string></Properties>
  <Item class="MeshPart"><Properties><string name="Name">Handle</string><Content name="MeshId"><url>rbxassetid://101</url></Content></Properties>
  <Item class="Attachment"><Properties><string name="Name">BodyFrontAttachment</string><Vector3 name="Position"><X>0</X><Y>1</Y><Z>0</Z></Vector3></Properties></Item>
  <Item class="SurfaceAppearance"><Properties><Content name="ColorMap"><url>rbxassetid://102</url></Content><Content name="NormalMap"><url>rbxassetid://104</url></Content></Properties></Item>
  <Item class="WrapLayer"><Properties><Content name="ReferenceMeshId"><url>rbxassetid://105</url></Content><Content name="CageMeshId"><url>rbxassetid://106</url></Content></Properties></Item>
  </Item></Item></roblox>`
  const head = `<roblox version="4"><Item class="Folder"><Properties><string name="Name">R15ArtistIntent</string></Properties>
  <Item class="MeshPart"><Properties><string name="Name">Head</string><Content name="MeshId"><url>rbxassetid://101</url></Content><Content name="TextureID"><url>rbxassetid://102</url></Content></Properties>
  <Item class="Attachment"><Properties><string name="Name">NeckRigAttachment</string><Vector3 name="Position"><X>0</X><Y>-0.5</Y><Z>0</Z></Vector3></Properties></Item>
  <Item class="WrapTarget"><Properties><Content name="CageMeshId"><url>rbxassetid://106</url></Content></Properties></Item>
  </Item></Item><Item class="Folder"><Properties><string name="Name">R15Fixed</string></Properties>
  <Item class="MeshPart"><Properties><string name="Name">Head</string><Content name="MeshId"><url>rbxassetid://105</url></Content></Properties></Item></Item></roblox>`
  const server = await testServer(async (req) => {
    const url = new URL(req.url)
    const auth = req.headers.get('authorization')
    traces.push({ url: url.href, auth, cookie: req.headers.get('cookie'), key: req.headers.get('x-api-key') })
    if (url.host === 'economy.roblox.com' && url.pathname.endsWith('/777/details'))
      return Reply.json({ Name: 'Jacket', AssetId: 777, AssetTypeId: 67 })
    if (url.host === 'economy.roblox.com' && url.pathname.endsWith('/888/details'))
      return Reply.json({ Name: 'Head', AssetId: 888, AssetTypeId: 79 })
    if (url.host === 'apis.roblox.com' && url.pathname.startsWith('/oauth/v1/')) {
      const form = new URLSearchParams(await req.text())
      if (
        req.method !== 'POST' ||
        form.get('client_id') !== '9876543210987654321' ||
        form.get('client_secret') !== 'test-secret-server-only'
      )
        return new Reply('', { status: 400 })
      if (url.pathname.endsWith('/revoke')) {
        if (form.get('token') === 'rotate-2') revocations++
        return new Reply(null, { status: 200 })
      }
      if (form.get('grant_type') === 'authorization_code') {
        if (
          form.get('code') !== 'fake-code' ||
          form.get('redirect_uri') !== 'https://studio.rayro.moe/video/authorize' ||
          createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== challenge
        )
          return new Reply('', { status: 400 })
        exchanges++
      } else if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'rotate-1') {
        refreshes++
        await new Promise((resolve) => setTimeout(resolve, 80))
      } else return new Reply('', { status: 400 })
      return Reply.json({
        token_type: 'Bearer',
        scope: 'legacy-asset:manage',
        expires_in: 900,
        access_token: 'authorized-' + (refreshes + 1),
        refresh_token: 'rotate-' + (refreshes + 1),
      })
    }
    if (url.host === 'apis.roblox.com' && url.pathname.startsWith('/asset-delivery-api/v1/assetId/')) {
      const id = url.pathname.split('/').pop()
      if (id !== '333' && auth === 'Bearer authorized-1') return new Reply('', { status: 401 })
      if (auth !== 'Bearer authorized-2' && auth !== 'Bearer authorized-1')
        return new Reply('', { status: 403 })
      return Reply.json({
        assetId: id === '446' ? '333' : id,
        assetTypeId: id === '447' || id === '333' ? 8 : undefined,
        location:
          id === '444' ? 'https://unrelated.example/test' : 'https://contentdelivery.roblox.com/' + id,
      })
    }
    if (url.host === 'contentdelivery.roblox.com') {
      if (url.pathname === '/102') return new Reply(tiny)
      const location =
        url.pathname === '/445'
          ? 'https://contentdelivery.roblox.com.unrelated.example/abc'
          : 'https://t.rbxcdn.com' + url.pathname
      return new Reply(null, { status: 302, headers: { Location: location } })
    }
    if (url.host === 't.rbxcdn.com') {
      if (url.pathname === '/333') return new Reply(model)
      if (url.pathname === '/777') return new Reply(layer)
      if (url.pathname === '/888') return new Reply(head)
      if (url.pathname === '/104') return new Reply(tiny)
      if (['/105', '/106'].includes(url.pathname)) return new Reply('version 2.00\ncage')
      if (url.pathname === '/101') return new Reply('version 7.00\nmeshdata')
      if (url.pathname === '/102') return new Reply(tiny)
    }
    return fake(req)
  })
  try {
    const cookie = readCookie(await send('login', { code: owner }, {}, '', server))
    const { code } = await json('pair', {}, {}, cookie, server)
    const mobile = readCookie(await send('login', { code }, {}, '', server))
    const other = readCookie(await send('login', { code: owner }, {}, '', server))
    const connect = (data, session = cookie, extra = {}) => send('video-login', data, extra, session, server)
    const read = (id = '333', type = 'rbxm', session = mobile, item = '333') =>
      send('video-original', { item, id, type }, {}, session, server)
    expect((await read()).status).toBe(403)
    expect((await connect({ action: 'begin' }, mobile)).status).toBe(403)
    expect((await connect({ action: 'begin', ownerCode: 'not-valid' }, mobile)).status).toBe(403)
    const confirmed = await (await connect({ action: 'begin', ownerCode: owner }, mobile)).json()
    expect(confirmed.url).not.toContain(owner)
    const approvedState = new URL(confirmed.url).searchParams.get('state')
    const cancel = { action: 'finish', state: approvedState, code: null }
    expect((await connect(cancel, cookie)).status).toBe(403)
    expect(await (await connect(cancel, mobile)).json()).toEqual({ connected: false })
    expect((await connect({ action: 'begin' }, mobile)).status).toBe(403)
    expect((await connect({ action: 'disconnect', ownerCode: 'not-valid' }, mobile)).status).toBe(403)
    expect((await connect({ action: 'begin' }, cookie, { origin: 'https://other.example' })).status).toBe(403)
    expect((await connect({ action: 'begin' }, '')).status).toBe(401)
    const begin = async () => {
      const u = new URL((await (await connect({ action: 'begin' })).json()).url)
      expect(u.origin + u.pathname).toBe('https://apis.roblox.com/oauth/v1/authorize')
      expect(u.searchParams.get('scope')).toBe('legacy-asset:manage')
      expect(u.searchParams.get('code_challenge_method')).toBe('S256')
      expect(u.searchParams.get('client_id')).toBe('9876543210987654321')
      expect(u.searchParams.has('client_secret')).toBe(false)
      expect(u.href).not.toContain('test-secret-server-only')
      challenge = u.searchParams.get('code_challenge')
      expect(challenge).toMatch(/^[a-zA-Z0-9_-]{43}$/)
      return { action: 'finish', state: u.searchParams.get('state'), code: 'fake-code' }
    }
    const denied = await begin()
    expect(await (await connect({ ...denied, code: null })).json()).toEqual({ connected: false })
    expect((await connect(denied)).status).toBe(403)
    const older = await begin()
    const finish = await begin()
    expect((await connect(older)).status).toBe(403)
    expect((await connect(finish, other)).status).toBe(403)
    expect(exchanges).toBe(0)
    expect(await (await connect(finish)).json()).toEqual({ connected: true })
    expect((await connect(finish)).status).toBe(403)
    expect(exchanges).toBe(1)
    const connected = async () =>
      (await (await send('session', undefined, {}, mobile, server)).json()).profiles[0].videoConnected
    expect(await connected()).toBe(true)
    expect(await (await connect(undefined, mobile)).json()).toEqual({
      enabled: true,
      connected: true,
      canManage: false,
    })
    expect((await read('333', 'rbxm', '')).status).toBe(401)
    expect((await read('101', 'rbxm')).status).toBe(400)
    expect((await read('123', 'script')).status).toBe(400)
    const hat = await read()
    expect(hat.headers.get('cache-control')).toContain('no-store')
    const result = await hat.json()
    expect(result).toMatchObject({
      id: '333',
      kind: 8,
      mount: { anchor: 'HatAttachment', mesh: '101', texture: '102' },
    })
    expect(JSON.stringify(result)).not.toMatch(
      /never-ship-this|authorized-|rotate-|location|test-secret-server-only/,
    )
    const count = traces.length
    expect((await read('101', 'png')).status).toBe(403)
    expect((await read('103', 'mesh')).status).toBe(403)
    expect((await read('5678', 'mesh')).status).toBe(403)
    expect(traces.length).toBe(count)
    const [mesh, img] = await Promise.all([read('101', 'mesh'), read('102', 'png')])
    expect(await mesh.text()).toContain('version 7.00')
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(new Uint8Array(tiny))
    expect(refreshes).toBe(1)
    expect((await read('777', 'rbxm', mobile, '777')).status).toBe(422)
    const layered = await json(
      'video-original',
      { item: '777', id: '777', type: 'rbxm', wrap: 1 },
      {},
      mobile,
      server,
    )
    expect(layered).toMatchObject({
      kind: 67,
      mount: {
        mesh: '101',
        texture: '102',
        wrap: { inner: '105', outer: '106' },
        maps: { normal: { id: '104' } },
      },
    })
    expect((await read('105', 'mesh', mobile, '777')).status).toBe(200)
    expect((await read('106', 'mesh', mobile, '777')).status).toBe(200)
    expect((await read('104', 'png', mobile, '777')).status).toBe(200)
    expect((await read('888', 'rbxm', mobile, '888')).status).toBe(422)
    const body = await json(
      'video-original',
      { item: '888', id: '888', type: 'rbxm', segments: 1 },
      {},
      mobile,
      server,
    )
    expect(body).toMatchObject({
      kind: 79,
      part: { assembly: { pieces: [{ mesh: '101', texture: '102', target: { mesh: '106' } }] } },
    })
    expect((await read('106', 'mesh', mobile, '888')).status).toBe(200)
    expect((await read('102', 'png', mobile, '888')).status).toBe(200)
    const before = traces.length
    expect((await read('105', 'mesh', mobile, '888')).status).toBe(403)
    expect((await read('106', 'png', mobile, '888')).status).toBe(403)
    expect((await read('104', 'mesh', mobile, '777')).status).toBe(403)
    expect((await read('105', 'png', mobile, '777')).status).toBe(403)
    expect((await read('107', 'mesh', mobile, '777')).status).toBe(403)
    expect((await read('106', 'mesh', mobile, '333')).status).toBe(403)
    expect(traces.length).toBe(before)
    expect((await read('444', 'rbxm', mobile, '444')).ok).toBe(false)
    expect((await read('445', 'rbxm', mobile, '445')).ok).toBe(false)
    for (const id of ['446', '447']) {
      expect((await read(id, 'rbxm', mobile, id)).status).toBe(422)
      expect(traces.some((t) => t.url === 'https://contentdelivery.roblox.com/' + id)).toBe(false)
    }
    expect(traces.some((t) => t.url.includes('unrelated.example'))).toBe(false)
    expect(traces.filter((t) => t.url.endsWith('/assetId/333'))).toHaveLength(1)
    for (const t of traces) {
      expect(t.cookie).toBe(null)
      expect(t.key).toBe(null)
      if (!t.url.startsWith('https://apis.roblox.com/asset-delivery-api/')) expect(t.auth).toBe(null)
    }
    expect((await connect({ action: 'disconnect' }, mobile)).status).toBe(403)
    expect(await (await connect({ action: 'disconnect' })).json()).toEqual({ revoked: true })
    expect(revocations).toBe(1)
    expect(await connected()).toBeUndefined()
    expect((await read('101', 'mesh')).status).toBe(403)
    expect((await read()).status).toBe(403)
  } finally {
    await server.dispose()
  }
}, 20000)
