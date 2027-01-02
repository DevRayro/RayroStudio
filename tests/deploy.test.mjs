import { test, expect } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { releases, inspect } from '../scripts/releases.mjs'
const origin = 'https://test.rayro.workers.dev'
function fixture() {
  const parent = join(process.cwd(), '.wrangler')
  mkdirSync(parent, { recursive: true })
  const base = mkdtempSync(join(parent, 'deploy-test-'))
  const dir = join(base, 'public'),
    files = join(dir, 'assets'),
    cache = join(base, 'cache')
  const root = join(dir, 'index.html')
  const status = () => ({ origin, version: randomUUID() })
  const name = (n) => 'index-' + String(n).padStart(8, '0') + '.js'
  function build(n) {
    rmSync(dir, { force: true, recursive: true })
    mkdirSync(files, { recursive: true })
    mkdirSync(join(dir, 'reception'))
    for (const file of [
      'app.webmanifest',
      'video-access.html',
      'reception/relay.js',
      'mark.svg',
      'rayro-180.png',
      'rayro-192.png',
      'rayro-512.png',
      'rayro-maskable.png',
    ])
      writeFileSync(join(dir, file), file)
    writeFileSync(root, '<script type="module" src="/assets/' + name(n) + '"></script>')
    writeFileSync(join(files, name(n)), String(n))
    writeFileSync(join(files, 'shared-12345678.css'), 'css')
    return releases(dir, cache)
  }
  const clean = () => rmSync(base, { recursive: true, force: true })
  const view = () => ({ index: readFileSync(root, 'utf8'), files: readdirSync(files) })
  return { dir, files, cache, clean, view, status, build, name }
}

test('overlapping versions can serve both pages including delayed imports, and retries do not promote a failed stage', async () => {
  const f = fixture()
  try {
    const first = f.build(1)
    expect(first.stage).toBe(false)
    first.record(f.status())
    const b = f.build(2),
      events = []
    const send = (label) => {
      events.push([label, f.view()])
      return f.status()
    }
    await expect(
      b.run(send, () => {
        throw Error('Missing file')
      }),
    ).rejects.toThrow('Missing file')
    expect(events).toHaveLength(1)
    expect(events[0][1].index).toBe(first.html)
    expect(events[0][1].files).toContain(f.name(1))
    expect(events[0][1].files).toContain(f.name(2))
    expect(f.view().index).toBe(b.html)
    expect(f.build(2).last.html).toBe(first.html)
    events.length = 0
    await b.run(send, (_status, index) => expect(f.view().index).toBe(index))
    expect(events.map((x) => x[0])).toEqual(['préparation', 'publication'])
    expect(events[0][1].files).toEqual(events[1][1].files)
    const same = f.build(2)
    expect(same.stage).toBe(false)
    expect(same.last.html).toBe(b.html)
    for (let n = 3; n <= 8; n++)
      await f.build(n).run(
        () => f.status(),
        () => {},
      )
    const manifest = f.build(9)
    expect(f.view().files).toHaveLength(7)
    expect(f.view().files).toContain(f.name(4))
    expect(f.view().files).not.toContain(f.name(3))
    expect(manifest.targets.length).toBe(15)
    expect(existsSync(join(f.cache, 'assets', f.name(2)))).toBe(false)
  } finally {
    f.clean()
  }
})
test('untracked files and changed content under an old hashed filename are rejected', () => {
  const f = fixture()
  try {
    f.build(1).record(f.status())
    f.build(2)
    writeFileSync(join(f.files, f.name(1)), 'other')
    expect(() => releases(f.dir, f.cache)).toThrow('même nom')
    f.build(2)
    writeFileSync(join(f.files, 'photo.png'), 'invalid')
    expect(() => releases(f.dir, f.cache)).toThrow('inattendu')
  } finally {
    f.clean()
  }
})
test('an absent chunk, a public API, changed static bytes and a broad service worker scope block promotion', async () => {
  const f = fixture()
  try {
    const plan = f.build(1),
      status = f.status()
    const serve = (bad) => async (url) => {
      const path = url.slice(origin.length + 1)
      const file = path === 'video-access' ? 'video-access.html' : path
      if (file === 'api/session')
        return new Response(null, {
          status: bad === 'session' ? 200 : 401,
          headers: {
            'Cache-Control': 'private, no-store',
            'x-rayro-version': status.version,
          },
        })
      if (bad === 'missing' && file.endsWith('.js')) return new Response(null, { status: 404 })
      const content =
        bad === 'hash' && file.endsWith('.css') ? 'other' : readFileSync(join(f.dir, file || 'index.html'))
      return new Response(content, {
        headers: {
          'Cache-Control': 'private, no-store',
          'Service-Worker-Allowed': bad === 'scope' ? '/' : '/reception/',
        },
      })
    }
    await inspect(status, plan.html, plan.targets, serve())
    for (const fault of ['session', 'missing', 'hash', 'scope'])
      await expect(inspect(status, plan.html, plan.targets, serve(fault))).rejects.toThrow()
  } finally {
    f.clean()
  }
})
