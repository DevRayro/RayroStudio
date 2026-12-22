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
