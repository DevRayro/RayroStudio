// Bootstrap or back up private assets. No credentials in arguments, URLs or terminal output.
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync, lstatSync } from 'node:fs'
import { resolve, join, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
const [action, host, folder, flag] = process.argv.slice(2)
if (!['backup', 'verify', 'install', 'install-cage'].includes(action) || !folder || process.stdin.isTTY)
  throw Error(
    'node scripts/library.mjs backup|verify|install|install-cage <origin> <private directory outside the repo> [--replace] < /path/to/owner.code',
  )
const worker = new URL(host)
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(worker.hostname)
if (
  host !== worker.origin ||
  (!local &&
    (worker.protocol !== 'https:' || !/^rayro-atelier\.[a-z0-9-]+\.workers\.dev$/.test(worker.hostname)))
)
  throw Error('Use the exact Workers origin without a trailing slash or a local Wrangler URL.')
const repo = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const folderPath = resolve(folder)
function privatePath(p) {
  const rel = relative(repo, realpathSync(p))
  if (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
    throw Error('Choose a private location outside the repository.')
}
if (action === 'backup') {
  privatePath(resolve(folderPath, '..'))
  mkdirSync(folderPath, { mode: 0o700 })
}
privatePath(folderPath)
if (lstatSync(folderPath).isSymbolicLink()) throw Error('Use a regular folder.')
const code = readFileSync(0, 'utf8').trim()
if (!/^[a-zA-Z0-9_-]{20,180}$/.test(code) || code.startsWith('pair-'))
  throw Error('Provide the private owner code via stdin.')
let cookie = ''
async function request(path, body, replace = false) {
  const binary = Buffer.isBuffer(body)
  const headers = {
    Origin: host,
    'X-Rayro': 'studio',
    'Content-Type': binary ? 'application/octet-stream' : 'application/json',
  }
  if (cookie) headers.Cookie = cookie
  if (replace) headers['X-Rayro-Owner'] = code
  const result = await fetch(host + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: binary ? body : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  if (path === 'login' && result.ok) cookie = result.headers.get('set-cookie').split(';')[0]
  if (path.startsWith('file/') && result.status === 404 && body === undefined) return null
  if (!result.ok) throw Error('Request refused · ' + path.split('/')[0] + ' HTTP ' + result.status)
  if (body === undefined && path.startsWith('file/')) return Buffer.from(await result.arrayBuffer())
  return result.json()
}
const hash = (data) => createHash('sha256').update(data).digest('hex')
const valid = (id) => typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))
function files(library) {
  assert(
    valid(library.template) && Array.isArray(library.masks) && library.masks.length <= 300,
    'Invalid manifest',
  )
  for (const entry of library.masks)
    assert(
      (!entry.id || valid(entry.id)) &&
        valid(entry.texture) &&
        typeof entry.name === 'string' &&
        entry.name.length <= 100,
      'Invalid mask',
    )
  const ids = new Set([library.template, ...library.masks.map((x) => x.texture)])
  return [
    { id: 'r6-studio', kind: 'rig', name: 'rig.r6.gz' },
    { id: 'template-mesh', kind: 'mesh', name: 'store/mesh.bin' },
    ...Array.from(ids, (id) => ({ id: 'texture-' + id, kind: 'image', name: 'store/' + id + '.png' })),
  ]
}
function checkFile(kind, buf) {
  assert(buf?.length > 20 && buf.length <= 6_000_000, 'Invalid media')
  if (kind === 'image') assert(buf.readUInt32BE(0) === 0x89504e47, 'Not PNG')
  if (kind === 'mesh') assert(buf.length % 96 === 0 && buf.length <= 384000, 'Not a mask')
  if (kind === 'atlas') {
    const count = buf.readUInt32LE(4) + buf.readUInt32LE(8) + buf.readUInt32LE(12)
    assert(
      buf.readUInt32LE(0) === 0x56353152 && buf.length === 16 + 4 * count && buf.length <= 150000,
      'Invalid clothing maps',
    )
  }
  if (kind === 'cage') {
    assert(buf.length % 24 === 0 && buf.length >= 1200 * 24 && buf.length <= 2600 * 24, 'Invalid cage size')
    const slots = new Set()
    for (let i = 0; i < buf.length; i += 24) {
      for (let j = 0; j < 20; j += 4)
        assert(Math.abs(buf.readFloatLE(i + j)) <= 12, 'Invalid cage coordinate')
      const part = buf.readFloatLE(i + 20)
      assert(Number.isInteger(part) && part >= 0 && part < 6, 'Invalid body slot')
      slots.add(part)
    }
    assert(slots.size === 6, 'Missing body slots')
  }
  if (kind === 'rig') {
    const raw = gunzipSync(buf, { maxOutputLength: 600000 })
    const meta = JSON.parse(raw.subarray(0, raw.indexOf(10)).toString())
    for (const id of [
      'rig',
      'head',
      'face',
      'torso',
      'leftleg',
      'rightleg',
      'leftarm',
      'rightarm',
      'woman',
      'womanLeft',
      'womanRight',
      'girl',
      'girlBody',
      'girlLeft',
      'girlRight',
      'shirt',
      'pants',
      'graphic',
    ])
      assert(Number.isInteger(meta[id]) && meta[id] > 0, 'Missing R6 part')
    assert(
      Object.values(meta).reduce((a, b) => a + b, 0) === raw.length - raw.indexOf(10) - 1,
      'Incomplete rig',
    )
  }
}
function write(name, bytes) {
  writeFileSync(join(folderPath, name), bytes, { mode: 0o600, flag: 'wx' })
}
function read(name) {
  const file = join(folderPath, name)
  if (
    !lstatSync(file).isFile() ||
    relative(realpathSync(folderPath), realpathSync(file)) !== name.replaceAll('/', sep)
  )
    throw Error('Invalid library file.')
  return readFileSync(file)
}
async function each(entries, fn) {
  const next = entries.slice()
  const run = async () => {
    while (next.length) await fn(next.shift())
  }
  const workers = await Promise.allSettled([run(), run(), run()])
  for (const r of workers) if (r.status === 'rejected') throw r.reason
}
try {
  const { masks, template } = await request('login', { code })
  const cageOnly = action === 'install-cage'
  const install = action === 'install' || cageOnly
  const data = action === 'backup' || cageOnly ? { masks, template } : JSON.parse(read('library.json'))
  const media = cageOnly ? [] : files(data)
  const maps = [
    { id: 'r6-cage', kind: 'cage', name: 'target.r6' },
    { id: 'r15-atlas', kind: 'atlas', name: 'atlas.r15' },
  ]
  const existing = new Map()
  for (const entry of maps) {
    if (action === 'backup') {
      const bytes = await request('file/' + entry.id)
      if (!bytes) continue
      existing.set(entry.id, bytes)
    } else if (!existsSync(join(folderPath, entry.name))) continue
    media.push(entry)
  }
  if (cageOnly && !media.length) throw Error('Missing target.r6 or atlas.r15')
  const hashes = {}
  if (action === 'backup') {
    mkdirSync(join(folderPath, 'store'), { mode: 0o700 })
    await each(media, async (f) => {
      const bytes = existing.get(f.id) ?? (await request('file/' + f.id))
      checkFile(f.kind, bytes)
      hashes[f.name] = hash(bytes)
      write(f.name, bytes)
    })
    write('library.json', JSON.stringify(data))
    write('checksums.json', JSON.stringify(hashes, null, 2))
  } else {
    const expected =
      !cageOnly && existsSync(join(folderPath, 'checksums.json')) ? JSON.parse(read('checksums.json')) : null
    for (const f of media) {
      const bytes = read(f.name)
      checkFile(f.kind, bytes)
      hashes[f.name] = hash(bytes)
      if (expected) assert(hashes[f.name] === expected[f.name], 'Private backup integrity check failed.')
    }
    const same = JSON.stringify({ masks, template }) === JSON.stringify(data)
    if (!same && (action === 'verify' || ((masks.length || template) && flag !== '--replace')))
      throw Error('Library differs. Back it up before using --replace.')
    const changes = []
    await each(media, async (f) => {
      const buf = await request('file/' + f.id)
      if (buf && hash(buf) === hashes[f.name]) return
      if (!install || (buf && flag !== '--replace'))
        throw Error('Media differs. Existing media will not be overwritten without --replace.')
      changes.push(f)
    })
    if (install) {
      await each(changes, async (f) => {
        await request('file/' + f.id + '?type=' + (maps.includes(f) ? 'rig' : f.kind), read(f.name), true)
        const uploaded = await request('file/' + f.id)
        assert(uploaded && hash(uploaded) === hashes[f.name], 'Remote integrity check failed.')
      })
      if (!same) await request('library', data, true)
    }
  }
  console.log(action + ' OK · ' + media.length + ' private files · ' + data.masks.length + ' masks')
} finally {
  if (cookie) await request('logout', {})
}
