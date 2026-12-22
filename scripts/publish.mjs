// Called after a clean Vite build. Keep the last release's hashed chunks for tabs that are still open.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
const out = 'dist/assets',
  previous = '.wrangler/rayro-live',
  next = '.wrangler/rayro-next'
const valid = /^[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{8}\.(?:css|js|woff2|wasm)$/
function copy(from, to, filtered = false) {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (!entry.isFile() || !valid.test(entry.name)) throw Error('Fichier inattendu dans la compilation.')
    const dst = join(to, entry.name)
    if (!filtered || !existsSync(dst)) copyFileSync(join(from, entry.name), dst)
  }
}
rmSync(next, { force: true, recursive: true })
copy(out, next)
if (existsSync(previous)) copy(previous, out, true)
const cmd = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy'], {
  stdio: ['inherit', 'pipe', 'inherit'],
  encoding: 'utf8',
})
process.stdout.write(cmd.stdout || '')
if (cmd.status !== 0) process.exit(cmd.status ?? 1)
const url = (cmd.stdout || '').match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i)?.[0]
if (!url) throw Error('Aucun domaine workers.dev trouvé. Vérifie le déploiement.')
const version = cmd.stdout?.match(/Current Version ID:\s*([0-9a-f-]{36})/i)?.[1]
if (!version) throw Error('Version Cloudflare introuvable.')
const expected = readFileSync('dist/index.html', 'utf8')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
for (let attempt = 0; attempt < 36; attempt++) {
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) })
    if (!r.ok || (await r.text()) !== expected) throw Error('Propagation en cours')
    const files = readdirSync(next)
    for (const file of ['app.webmanifest', 'reception/relay.js']) {
      const live = await fetch(url + '/' + file, {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      })
      if (!live.ok || hash(Buffer.from(await live.arrayBuffer())) !== hash(readFileSync(join('dist', file))))
        throw Error('Mise à jour des fichiers mobiles en cours.')
      if (file.endsWith('.js') && live.headers.get('Service-Worker-Allowed') !== '/reception/')
        throw Error('Contrôle du chemin de réception mobile indisponible.')
    }
    for (let i = 0; i < files.length; i += 5) {
      await Promise.all(
        files.slice(i, i + 5).map(async (file) => {
          const r = await fetch(url + '/assets/' + file, {
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          })
          if (!r.ok || hash(Buffer.from(await r.arrayBuffer())) !== hash(readFileSync(join(next, file))))
            throw Error('Chargement du fichier ' + file)
        }),
      )
    }
    const s = await fetch(url + '/api/session', { redirect: 'error', signal: AbortSignal.timeout(6000) })
    if (s.status !== 401) throw Error('Page privée indisponible')
    if (s.headers.get('x-rayro-version') !== version) throw Error('Propagation du serveur en cours.')
    rmSync(previous, { recursive: true, force: true })
    renameSync(next, previous)
    console.log('Version vérifiée en ligne · ' + files.length + ' fichiers, serveur et contrôle de session.')
    process.exit(0)
  } catch (e) {
    if (attempt === 35) throw e
    await wait(3000)
  }
}
