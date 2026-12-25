// Read-only browser checks. Save requests are intercepted in an isolated browser context.
import { checkUGC } from './ugc-smoke.mjs'
import { chromium, webkit } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const host = process.argv[2] || 'http://127.0.0.1:8787'
const domain = new URL(host)
if (
  host !== domain.origin ||
  !(
    ['127.0.0.1', 'localhost'].includes(domain.hostname) ||
    (domain.protocol === 'https:' && /^rayro-atelier\.[a-z0-9-]+\.workers\.dev$/.test(domain.hostname))
  )
)
  throw Error('Use an exact Rayro origin.')
if (process.stdin.isTTY) throw Error('Pass the owner code via stdin.')
const code = readFileSync(0, 'utf-8').trim()
for (const engine of [chromium, webkit]) {
  const phone = engine === webkit
  const browser = await engine.launch(phone ? {} : { args: ['--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 940 },
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(20000)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const canvas = page.locator('.stage canvas')
  const pixels = () => canvas.evaluate((c) => c.toDataURL())
  const image = async () => {
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.stage .warn').count(), 0)
    return pixels()
  }
  const headers = { Origin: host, 'X-Rayro': 'studio' }
  let docs = [],
    delayed = 0,
    introImage = ''
  try {
    const response = await page.request.post(host + '/api/login', {
      headers,
      data: { code },
      maxRedirects: 0,
    })
    assert.equal(response.status(), 200)
    const { template } = await response.json()
    assert(/^\d+$/.test(template), 'Install the private library first')
    await page.route(host + '/api/**', async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname
      if (path === '/api/projects') {
        if (req.method() === 'GET') return route.fulfill({ json: docs })
        const saved = { ...req.postDataJSON(), modified: Date.now() }
        saved.version++
        docs = [saved, ...docs.filter((x) => x.id !== saved.id)]
        return route.fulfill({ json: saved })
      }
      if (req.method() === 'POST' && /^\/api\/file\/[a-f0-9-]{36}$/.test(path)) {
        introImage = path
        return route.fulfill({ json: { id: path.slice(10) } })
      }
      if (req.method() === 'POST' && path === '/api/media-match') return route.fulfill({ json: { id: null } })
      if (req.method() !== 'GET') return route.abort()
      if (path === introImage)
        return route.fulfill({ contentType: 'image/png', body: readFileSync('public/rayro-512.png') })
      if (path === '/api/file/template-mesh') {
        delayed++
        await delay(1450)
      }
      return route.continue()
    })
    await page.goto(host + '/#video')
    await canvas.waitFor()
    await page.waitForFunction(() => document.querySelector('.stage canvas')?.toDataURL().length > 22000)
    if (phone) await button('Avatar').click()
    const normal = await image()
    assert.deepEqual(await page.locator('.torso .tabs button').allTextContents(), ['Normal', 'Girl', 'Woman'])
    await button('Woman').click()
    const woman = await image()
    await button('Girl').click()
    const girl = await image()
    assert.equal(new Set([normal, woman, girl]).size, 3)
    await page.getByTitle('Enlarge preview').click()
    await page.locator('dialog[open] .stage canvas').waitFor()
    assert.equal(await canvas.getAttribute('width'), '900')
    await delay(240)
    assert((await canvas.boundingBox()).height > (phone ? 530 : 740))
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'detached' })
    assert(girl === (await image()), 'Resized preview changed the outfit')
    await button('Normal').click()
    assert(normal === (await image()), 'Reset did not restore Normal')
    await button('Motion').click()
    const turn = page.getByRole('checkbox', { name: 'Turn 360°' })
    assert(await turn.isChecked())
    await button('Still').click()
    assert(await turn.isChecked())
    await button('R6 idle').click()
    await button('Scene').click()
    assert(await page.getByLabel('Backdrop hex').isVisible())
    assert.equal(await page.locator('.swatches').count(), 0)
    await button('Text').click()
    await page.getByPlaceholder('e.g. BE1AED').fill('BE1AED')
    const withCode = await image()
    assert(withCode !== normal)
    await button('Add video intro').click()
    await page.getByLabel('Intro logo', { exact: true }).setInputFiles('public/rayro-512.png')
    await page.locator('.logo-input img').waitFor()
    const frameAt = async (t) => {
      await page.getByLabel('Playback position').evaluate((slider, value) => {
        slider.value = String(value)
        slider.dispatchEvent(new Event('input', { bubbles: true }))
      }, t)
      return image()
    }
    const start = await frameAt(0)
    const rise = await frameAt(0.55)
    const title = await frameAt(1.25)
    assert.equal(new Set([start, rise, title, withCode]).size, 4)
    assert(title === (await frameAt(2.05)), 'Intro should hold its last frame')
    assert(withCode === (await frameAt(2.1)), 'Intro must reveal the same outfit')
    await page.locator('.strip button[draggable]').first().click()
    await button('Remove intro').click()
    assert.equal(await page.locator('.strip button[draggable]').count(), 1)
    await page.getByTitle('Duplicate outfit').click()
    await page.getByTitle('Delete outfit').click()
    assert.equal(await page.locator('.strip button[draggable]').count(), 1)
    await page.getByTitle('Undo', { exact: true }).click()
    assert.equal(await page.locator('.strip button[draggable]').count(), 2)
    await button('Save').click()
    await page.locator('.projectTitle .positive').waitFor()
    const doc = structuredClone(docs[0])
    doc.id = crypto.randomUUID()
    doc.name = 'Vérification de la lecture'
    doc.data.clips.forEach((c) => {
      c.duration = 0.8
    })
    doc.data.clips[1].items = [
      {
        id: 'sample',
        name: 'Aperçu',
        kind: 42,
        mode: 'mask',
        image: '',
        texture: template,
        slot: 'Visage',
        y: 0,
        z: 0,
        scale: 1,
        angle: 0,
      },
    ]
    docs.unshift(doc)
    await button('Projects').click()
    await page.locator('dialog .doc .grow').getByText(doc.name, { exact: false }).first().click()
    await page.locator('dialog').waitFor({ state: 'detached' })
    await page.getByTitle('Play', { exact: true }).click()
    await page.locator('.loadingFrame').waitFor()
    const seek = page.getByLabel('Playback position')
    const frozen = await seek.inputValue()
    await delay(450)
    assert.equal(await seek.inputValue(), frozen)
    await page.locator('.loadingFrame').waitFor({ state: 'detached' })
    assert.equal(delayed, 1)
    assert(Number(await seek.inputValue()) < 1.4)
    await page.getByTitle('Play', { exact: true }).waitFor()
    assert.equal(Number(await seek.inputValue()), 1.6)
    assert.equal(await page.locator('.stage .warn').count(), 0)
    await checkUGC(page, host)
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      '· 3 R6, rotation, intro, code, agrandissement, suppression, annulation et lecture ralentie vérifiés. Préparation et vente UGC simulées.',
    )
  } finally {
    await page.request.post(host + '/api/logout', { headers, data: {}, maxRedirects: 0 }).catch(() => {})
    await browser.close()
  }
}
