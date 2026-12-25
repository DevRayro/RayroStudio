// Static build with local fixtures. Never contacts Roblox, Cloudflare or Modal.
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { chromium, webkit } from '@playwright/test'

const origin = 'http://127.0.0.1:9797'
const group = '138785748'
const profile = {
  id: group,
  group,
  name: 'Test',
  groupName: 'Test',
  icon: '',
  place: '78403332501124',
  universe: '9824053529',
  members: 1,
  keys: { place: true, assets: true },
}
const created = Date.now()
const job = {
  id: randomUUID(),
  group,
  profile: group,
  place: profile.place,
  universe: profile.universe,
  created,
  due: created,
  name: 'Essai',
  step: 'ready',
  description: '',
  verifiedVersion: '17',
  image: '1021',
  inspection: { bytes: 6300 },
}
const pixel = readFileSync('public/rayro-192.png')
const empty = { format: 1, version: 0, products: [], origins: [], lines: [], review: [] }
for (const engine of [webkit, chromium]) {
  const phone = engine === webkit
  const browser = await engine.launch(phone ? {} : { args: ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: phone ? { width: 320, height: 645 } : { width: 1400, height: 940 },
    isMobile: phone,
    hasTouch: phone,
  })
  const failures = []
  page.on('pageerror', (err) => failures.push(err.message))
  page.setDefaultTimeout(11000)
  let session = '',
    starts = 0,
    stops = 0,
    views = 0,
    dropRead = false,
    disconnect = false,
    paused = false
  let endFault = 'before'
  let unblock
  const beforeCommit = new Promise((resolve) => (unblock = resolve))
  const btn = (name, root = page) =>
    root.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const viewer = page.locator('.screen img')
  const strip = page.getByRole('complementary', { name: 'Minimized Studio session' })
  const bounds = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.resume,.remote')].every((e) => e.clientWidth >= e.scrollWidth),
    )
  const reply = (route) =>
    route.fulfill({
      json: {
        supported: true,
        template: true,
        phase: session ? 'open' : 'off',
        limit: 264,
        remaining: 230,
        minutes: 12,
        until: created + 705000,
        serverTime: Date.now(),
        ticket: session,
        item: session ? job.id : undefined,
      },
    })
  await page.route('**/*', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      p = url.pathname
    if (url.origin !== origin) return r.abort()
    if (p === '/api/desktop') {
      const data = req.postDataJSON()
      if (data?.action === 'start') {
        starts++
        if (data.item !== job.id || session) failures.push('unexpected start')
        if (paused) await beforeCommit
        session = randomUUID()
        if (starts === 1) {
          dropRead = true
          return r.abort()
        }
      } else if (data?.action === 'stop') {
        stops++
        if (data.ticket !== session || !session) failures.push('stale stop')
        if (endFault === 'before') {
          endFault = 'after'
          return r.abort()
        }
        session = ''
        if (endFault === 'after') return r.abort()
      } else if (req.method() !== 'GET') failures.push('unknown command')
      else if (dropRead) {
        dropRead = false
        return r.abort()
      }
      return reply(r)
    }
    if (req.method() !== 'GET') {
      failures.push('unexpected write ' + p)
      return r.abort()
    }
    if (p === '/api/session')
      return r.fulfill({
        json: {
          profiles: [profile],
          masks: [],
          template: job.image,
          returnToStudio: session ? group : undefined,
        },
      })
    if (p === '/api/jobs') return r.fulfill({ json: [job] })
    if (p === '/api/desktop/check') return r.fulfill({ json: { updating: false } })
    if (p === '/api/sales/view') return r.fulfill({ json: empty })
    if (p === '/api/catalog') return r.fulfill({ json: [] })
    if (p === '/api/file/texture-' + job.image) return r.fulfill({ body: pixel, contentType: 'image/png' })
    if (p === '/') return r.fulfill({ path: 'dist/index.html' })
    if (/^\/assets\/[a-zA-Z0-9._-]+\.(js|css|woff2|wasm)$/.test(p) || p === '/mark.svg')
      return r.fulfill({ path: 'dist' + p })
    return r.fulfill({ status: 404, json: { error: 'No fixture' } })
  })
  await page.routeWebSocket('**/*', (ws) => {
    views++
    let first = true
    ws.onMessage((m) => {
      if (m !== 'view') failures.push('a control command was replayed')
      if (disconnect) {
        disconnect = false
        ws.close()
        return
      }
      ws.send(JSON.stringify({ state: 'visible', context: 1, image: first }))
      if (first) ws.send(pixel)
      first = false
    })
  })
  try {
    await page.goto(origin + '/#ugc')
    await btn(/Upload queue/).click()
    await btn('Open submission in Studio').click()
    await page.locator('.remote .warn').waitFor()
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await viewer.waitFor()
    assert.equal(starts, 1)
    const original = session
    disconnect = true
    await viewer.waitFor({ state: 'detached' })
    await viewer.waitFor()
    assert.equal(views, 2)
    await page.context().setOffline(true)
    await viewer.waitFor({ state: 'detached' })
    await page.context().setOffline(false)
    await viewer.waitFor()
    await btn('Minimize session').click()
    await strip.locator('.time').waitFor()
    assert.equal(await btn('Open submission in Studio').count(), 0)
    const sockets = views
    await btn('Analytics').click()
    await page.locator('.dash h1').waitFor()
    await page.reload()
    await strip.locator('.time').waitFor()
    assert(await bounds())
    assert.equal(views, sockets)
    await btn(/Resume Studio/, strip).click()
    await viewer.waitFor()
    assert.equal(session, original)
    assert.equal(starts, 1)
    await btn('End session').click()
    await page.getByText('The session is still open.', { exact: false }).waitFor()
    await viewer.waitFor()
    assert.equal(stops, 1)
    await btn('End session').click()
    await page.locator('.remote').waitFor({ state: 'detached' })
    assert.equal(stops, 2)
    assert.equal(session, '')
    await strip.waitFor({ state: 'detached' })
    if (await btn(/Upload queue/).isVisible()) await btn(/Upload queue/).click()
    paused = true
    await btn('Open submission in Studio').click()
    await page.locator('.remote .steps').waitFor()
    await btn('Close', page.locator('.remote')).click()
    await strip.waitFor({ state: 'detached' })
    unblock()
    await strip.locator('.time').waitFor()
    await strip.getByTitle('Close Remote Studio').click()
    await btn('Back', strip).click()
    assert.equal(stops, 2)
    await strip.getByTitle('Close Remote Studio').click()
    assert(await bounds())
    await btn('End session', strip).click()
    await strip.waitFor({ state: 'detached' })
    assert.equal(starts, 2)
    assert.equal(stops, 3)
    assert.equal(session, '')
    assert.deepEqual(failures, [])
    console.log(engine.name(), '· Démarrage, coupure, reprise et fermeture vérifiés sans service distant.')
  } finally {
    unblock()
    await browser.close()
  }
}
