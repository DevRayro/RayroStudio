// Public, content-hashed Vite files only. A deployment never packs the
// workspace, the offline player, a private library or any credentials.
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const valid = /^[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{8}\.(?:css|js|woff2|wasm)$/
const hash = (data) => createHash('sha256').update(data).digest('hex')
const fileHash = (path) => hash(readFileSync(path))
const history = 5
const publicFiles = [
  'app.webmanifest',
  'video-access.html',
  'reception/relay.js',
  'mark.svg',
  'rayro-180.png',
  'rayro-192.png',
  'rayro-512.png',
  'rayro-maskable.png',
]

function readFiles(dir) {
  const values = {}
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !valid.test(entry.name)) throw Error('Fichier inattendu dans la compilation.')
    values[entry.name] = fileHash(join(dir, entry.name))
  }
  return values
}
function checked(set) {
  if (
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(set.origin) ||
    !/^[0-9a-f-]{36}$/i.test(set.version) ||
    hash(set.html) !== set.fingerprint ||
    !Object.keys(set.files).length ||
    Object.keys(set.files).some((name) => !valid.test(name)) ||
    !set.html.includes('/assets/') ||
    !set.html.includes('type="module"')
  )
    throw Error('Historique public de déploiement invalide.')
  return set
}
function extend(from, to, list) {
  mkdirSync(to, { recursive: true })
  for (const [name, sum] of Object.entries(list)) {
    if (!valid.test(name)) throw Error('Nom de fichier de version invalide.')
    const dst = join(to, name)
    const src = join(from, name)
    if (!existsSync(dst)) {
      if (fileHash(src) !== sum) throw Error('Fichier de version non conforme · ' + name)
      copyFileSync(src, dst)
    } else if (fileHash(dst) !== sum) throw Error('Deux fichiers différents portent le même nom · ' + name)
  }
}
export function releases(out, archive, initialFiles) {
  const index = join(out, 'index.html'),
    dir = join(out, 'assets')
  const inventory = join(archive, 'versions.json'),
    cache = join(archive, 'assets')
  const html = readFileSync(index, 'utf8'),
    fingerprint = hash(html)
  const files = readFiles(initialFiles || dir)
  const past = existsSync(inventory) ? JSON.parse(readFileSync(inventory, 'utf8')).map(checked) : []
  const last = past[0]
  const available = {}
  // Start with the files already exposed by previous pages. Verify both
  // directions of a filename conflict before modifying the HTML.
  for (const entry of past) {
    extend(cache, dir, entry.files)
    Object.assign(available, entry.files)
  }
  const stage = !!last && last.fingerprint !== fingerprint && Object.keys(files).some((n) => !available[n])
  const assets = { ...available, ...files }
  const targets = [
    ...Object.entries(assets).map(([name, sum]) => ['assets/' + name, sum]),
    ...publicFiles.map((name) => [name, fileHash(join(out, name))]),
  ]
  function record({ origin, version }) {
    const current = checked({ origin, version, html, fingerprint, files })
    if (last && last.origin !== origin) throw Error('Le domaine de destination a changé.')
    extend(dir, cache, files)
    const next = [current, ...past.filter((p) => p.fingerprint !== fingerprint)].slice(0, history)
    writeFileSync(inventory + '.next', JSON.stringify(next))
    renameSync(inventory + '.next', inventory)
    const keep = new Set(next.flatMap((v) => Object.keys(v.files)))
    for (const entry of readdirSync(cache, { withFileTypes: true })) {
      if (entry.isFile() && valid.test(entry.name) && !keep.has(entry.name))
        unlinkSync(join(cache, entry.name))
    }
  }
  return {
    stage,
    html,
    last,
    targets,
    record,
    async run(send, verify) {
      // The first pass leaves the old entry point in place. During the
      // second pass, either version can therefore serve both sets of files.
      if (stage) {
        try {
          writeFileSync(index, last.html)
          const status = await send('préparation')
          if (status.origin !== last.origin) throw Error('Le domaine de destination a changé.')
          await verify(status, last.html, targets)
        } finally {
          writeFileSync(index, html)
        }
      }
      const result = await send('publication')
      await verify(result, html, targets)
      record(result)
      return result
    },
  }
}
export async function inspect({ origin, version }, html, targets, get = fetch) {
  const read = (path, ms = 12000) =>
    get(origin + path, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(ms),
    })
  const api = await read('/api/session')
  if (
    api.status !== 401 ||
    api.headers.get('x-rayro-version') !== version ||
    !api.headers.get('cache-control')?.includes('no-store')
  )
    throw Error('Propagation du serveur privé en cours.')
  const r = await read('/')
  if (!r.ok || !r.headers.get('cache-control')?.includes('no-store') || (await r.text()) !== html)
    throw Error('Propagation de la page en cours.')
  const errors = []
  for (let i = 0; i < targets.length; i += 5) {
    await Promise.all(
      targets.slice(i, i + 5).map(async ([name, sum]) => {
        try {
          // Workers Static Assets serves file.html at the canonical /file URL.
          const response = await read('/' + name.replace(/\.html$/, ''))
          if (!response.ok || hash(Buffer.from(await response.arrayBuffer())) !== sum) errors.push(name)
          if (
            name === 'reception/relay.js' &&
            response.headers.get('Service-Worker-Allowed') !== '/reception/'
          )
            errors.push(name)
        } catch {
          errors.push(name)
        }
      }),
    )
  }
  if (errors.length) throw Error('Fichiers en attente · ' + errors.slice(0, 4).join(', '))
}
