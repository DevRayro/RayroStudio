import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Reuse the read-only, signed-in browser from smoke.mjs. Only static assets,
// the private preview and the session snapshot come from the deployment.
// No credentials, uploads, desktop launches or payments leave this test.
export async function checkUGC(page, host) {
  const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  const file = readFileSync('public/rayro-512.png')
  const jobs = []
  const starts = []
  const desk = { phase: 'off', supported: true, remaining: 70, minutes: 24, limit: 264 }
  let rule = null,
    ready = false,
    profile,
    configure = 0,
    previews = 0
  await page.route(host + '/api/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.slice(5)
    const get = req.method() === 'GET'
    const reply = (json) => route.fulfill({ json })
    if (path === 'session' && get) {
      const current = await route.fetch()
      const data = await current.json()
      profile = data.profiles.find((p) => p.group === '138785748')
      Object.assign(profile.keys, { assets: true, place: true, market: false })
      return reply({ ...data, returnToStudio: undefined })
    }
    if (path === 'catalog' || path === 'known-textures') return reply([])
    if (path === 'desktop/check') return reply({ updating: false })
    if (path === 'desktop') {
      if (get) return reply(desk)
      const action = req.postDataJSON()
      if (action.action === 'stop') return reply(desk)
      starts.push(action)
      return reply({
        ...desk,
        phase: 'preparing',
        item: action.item,
        ticket: 'mock',
        until: Date.now() + 45000,
      })
    }
    if (path === 'auto-sale') {
      if (get) return reply({ rule })
      const b = req.postDataJSON()
      if (b.action === 'preview') {
        previews++
        return reply({ fee: 120 })
      }
      if (b.action !== 'enable') return route.abort()
      configure++
      rule = {
        id: 'mock-sale',
        price: b.price,
        maxFee: b.maxFee,
        count: b.count,
        remaining: b.count,
        payer: b.payer,
        regional: b.regional,
        username: 'Test',
        until: Date.now() + 86400000,
      }
      return reply({ rule, profile: { ...profile, keys: { ...profile.keys, market: true } } })
    }
    if (path === 'media-match' && !get) return reply({ id: null })
    if (path.startsWith('file/') && !get) return reply({ id: path.slice(5) })
    if (path === 'jobs') {
      if (get)
        return reply(
          jobs.map((x) =>
            ready
              ? {
                  ...x,
                  studio: 'preparing',
                  step: 'ready',
                  verifiedVersion: '3',
                  image: '73',
                  inspection: { bytes: 150 },
                }
              : { ...x, studio: x.openStudio ? 'queued' : undefined },
          ),
        )
      const b = req.postDataJSON()
      const job = {
        ...b,
        profile: profile.id,
        group: profile.group,
        created: Date.now(),
        due: Date.now(),
        step: 'checking',
      }
      jobs.push(job)
      return reply(job)
    }
    if (get && jobs.some((j) => 'file/' + j.texture === path))
      return route.fulfill({ contentType: 'image/png', body: file })
    if (get && (path.startsWith('file/') || path === 'recovery-key')) return route.continue()
    return route.abort()
  })
  // A full navigation ensures the isolated profile is active before the first render.
  await page.goto(host + '/?smoke=ugc#ugc')
  await button('Prepare & open Studio').waitFor()
  await page.locator('form .quick-drop input[type=file]').setInputFiles({
    name: 'Dawn.png',
    mimeType: 'image/png',
    buffer: file,
  })
  await page.getByPlaceholder('Name displayed on Roblox').waitFor()
  await button('Set up').click()
  const key = page.getByLabel('Marketplace key')
  await key.fill('_|WARNING:-DO-NOT-SHARE-fake-key')
  assert(await button('Use current fee').isDisabled())
  await key.fill('example-only-1234567')
  await page.getByLabel('Paying Roblox user ID').fill('123')
  await page.getByLabel('Price (R$)').fill('95')
  await page.locator('dialog input[max="30"]').fill('4')
  await button('Use current fee').click()
  await page.waitForFunction(() => document.querySelector('dialog input[min="0"]')?.value === '120')
  const consent = page.getByLabel(/I authorize 4 masks/)
  await consent.check()
  await page.getByLabel('Price (R$)').fill('96')
  assert(!(await consent.isChecked()))
  await consent.check()
  await page.getByLabel('Rayro owner code').fill('test-data-only')
  await button('Enable auto-sale').click()
  await page.getByLabel('Sell this mask after approval').waitFor()
  assert.equal(configure, 1)
  assert.equal(previews, 1)
  assert.equal(rule.price, 96)
  assert.equal(await page.locator('input[type=datetime-local]:visible').count(), 0)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await button('Prepare & open Studio').click()
  await button('Keep in queue').waitFor()
  assert.equal(starts.length, 0)
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].name, 'Dawn')
  assert.deepEqual(jobs[0].autoSale, { id: rule.id, start: null })
  assert(!jobs[0].sale && !jobs[0].ownerCode && !jobs[0].marketKey)
  assert.equal(jobs[0].openStudio, true)
  ready = true
  Object.assign(desk, {
    phase: 'preparing',
    item: jobs[0].id,
    items: [jobs[0].id],
    ticket: 'mock',
    until: Date.now() + 45000,
  })
  await page.getByTitle('Refresh', { exact: true }).first().click()
  await button('Stop session').waitFor()
  assert.equal(starts.length, 0, 'the tab must attach without starting another session')
}
