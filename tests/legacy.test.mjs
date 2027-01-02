import { test, expect } from 'vitest'
import redirect from '../scripts/legacy-pages/_worker.js'
const host = 'https://studio.rayro.moe'
const target = 'https://rayro-atelier.rayanchikh91.workers.dev/'
test('the previous Pages site sends only safe navigations to a fixed address and can be rolled back', async () => {
  for (const [path, route] of [
    ['/?ignored=something', ''],
    ['/RayroVideo.html', '#video'],
    ['/ugc', '#ugc'],
    ['/sales', '#analytics'],
    ['//example.net/test?next=https://example.net', ''],
  ]) {
    for (const method of ['GET', 'HEAD']) {
      const r = await redirect.fetch(new Request(host + path, { method, headers: { Cookie: 'ignored=old' } }))
      expect(r.status).toBe(302)
      expect(r.headers.get('Location')).toBe(target + route)
      expect(r.headers.get('Cache-Control')).toContain('no-store')
      expect(r.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(r.headers.has('Set-Cookie')).toBe(false)
    }
  }
  for (const [path, method] of [
    ['/api/session', 'GET'],
    ['/api/queue', 'POST'],
    ['/src/main.js', 'GET'],
    ['/extension.zip', 'GET'],
    ['/', 'POST'],
  ]) {
    const r = await redirect.fetch(new Request(host + path, { method }))
    expect(r.status).toBe(410)
    expect(r.headers.has('Location')).toBe(false)
  }
})

test('only the production OAuth callback relays code and state as an ephemeral fragment', async () => {
  const state = 't'.repeat(43)
  const callback = host + '/video/authorize?state=' + state
  const get = (url, method = 'GET') =>
    redirect.fetch(new Request(url, { method, headers: { Cookie: 'ignored=old' } }))
  const ok = await get(callback + '&code=test%2B%2F%3D&next=https://example.com/&private=ignored')
  expect(ok.status).toBe(303)
  expect(ok.headers.get('Location')).toBe(target + '#video-auth=state=' + state + '&code=test%2B%2F%3D')
  expect(ok.headers.get('Cache-Control')).toContain('no-store')
  expect(ok.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(ok.headers.has('Set-Cookie')).toBe(false)
  const deny = await get(callback + '&error=access_denied&error_description=ignored&code=ignored')
  expect(deny.headers.get('Location')).toBe(target + '#video-auth=state=' + state)
  for (const s of [
    '',
    '&code=',
    '&code=a&code=b',
    '&code=x&state=y',
    '&code=a%0Ab',
    '&code=' + 'x'.repeat(2049),
  ]) {
    expect((await get(callback + s)).status).toBe(400)
  }
  expect((await get(callback + '&code=a', 'HEAD')).status).toBe(400)
  expect((await get(callback.replace(host, 'https://dev.pages.dev') + '&code=a')).status).toBe(400)
  expect((await get(host + '/video-access.html?ignored')).headers.get('Location')).toBe(
    target + 'video-access.html',
  )
})
