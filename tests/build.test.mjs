import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from '../build.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const files = path => execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).trim().split('\n')

test('Build Pages autonome, archive Chrome et séparation du rig et de la clé', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'rayro-build-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const root = join(temp, 'project'), dist = join(root, 'dist')
  const pages = join(temp, 'RayroStudio-Pages.zip')
  await mkdir(root)
  for (const file of ['index.html', 'RayroVideo.html', 'mark.svg', '_worker.js', 'setup.mjs', 'package.json']) {
    await copyFile(join(source, file), join(root, file))
  }
  await cp(join(source, 'src'), join(root, 'src'), {
    recursive: true, filter: path => !path.endsWith('/rig/assets')
  })
  await mkdir(join(root, 'src/rig/assets'), { recursive: true })
  await writeFile(join(root, 'src/rig/assets/Rayro-R6.json'), '{"test":true}')
  await writeFile(join(root, 'app.css'), 'body { color: white; }')
  await writeFile(join(root, 'src/sales/extension/.DS_Store'), 'test')
  await writeFile(join(root, 'src/sales/extension/fixtures.test.mjs'), 'test')
  await writeFile(join(root, 'src/sales/notes.csv'), 'private')
  await symlink(join(root, 'private/RayroStudio.key'), join(root, 'src/exposed.js'))

  await build({ root })
  const archive = files(pages), extension = files(join(dist, 'RayroChrome.zip'))
  for (const file of ['index.html', 'RayroVideo.html', 'mark.svg', 'app.css', '_worker.js', '_headers', '_routes.json',
    'src/sales/worker.mjs', 'src/ugc/RayroUGC.lua', 'src/rig/vendor/draco_decoder.wasm', 'RayroChrome.zip']) {
    assert.ok(archive.includes(file), file)
  }
  for (const file of ['manifest.json', 'background.mjs', 'content.js', 'assets.mjs', 'transactions.mjs']) {
    assert.ok(extension.includes(file), file)
  }
  for (const file of [...archive, ...extension]) assert.doesNotMatch(file,
    /access\.js|private|exposed|node_modules|\.DS_Store|\.key|\.csv|test.*\.mjs|import\.mjs|src\/sales\/extension|src\/rig\/assets|src\/catalog\.js|src\/ugc\/cloud\.js/)
  const key = await readFile(join(root, 'private/RayroStudio.key'))
  assert.ok(key.length > 32)
  assert.ok(!execFileSync('unzip', ['-p', pages], { maxBuffer: 32 * 1024 * 1024 }).includes(key))
  const { default: worker } = await import(pathToFileURL(join(dist, '_worker.js')))
  const response = await worker.fetch(new Request('https://studio.rayro.moe/api/session'), {})
  assert.equal(response.status, 200)
  assert.equal((await response.json()).authenticated, false)
  assert.deepEqual(JSON.parse(await readFile(join(dist, '_routes.json'))), { version: 1, include: ['/api/*'], exclude: [] })
  const headers = await readFile(join(dist, '_headers'), 'utf8')
  assert.match(headers, /script-src 'self' 'wasm-unsafe-eval'/)
  assert.match(headers, /Content-Type: application\/wasm/)
  assert.match(headers, /\/\*\.lua\n  Content-Type: text\/plain.*\n  Content-Disposition: attachment/)
  const originalZip = await readFile(pages)
  await build({ root, local: true })
  assert.equal(await readFile(join(dist, 'src/rig/assets/Rayro-R6.json'), 'utf8'), '{"test":true}')
  assert.ok((await readFile(pages)).equals(originalZip))
  assert.ok((await readFile(join(root, 'private/RayroStudio.key'))).equals(key))

  // A stale local generation must not contaminate the next public archive.
  await rm(join(root, 'src/sales/style.css'))
  await build({ root })
  assert.ok(!files(pages).includes('src/sales/style.css'))
  await assert.rejects(readFile(join(dist, 'src/rig/assets/Rayro-R6.json')), { code: 'ENOENT' })
})
