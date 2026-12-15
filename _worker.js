import { studioPublicKey } from './access.js'
import { catalog } from './src/catalog.js'
import { uploadTexture, receiveTransfer } from './src/ugc/cloud.js'
import { parseJob, validUUID, pngInfo } from './src/ugc/model.mjs'

const ROOT = 'rayro-v2:'
const QUEUE = ROOT + 'job:'
const SALES = ROOT + 'sales'
const TTL = 14 * 86400
const MAX_JOBS = 40
const MiB = 1024 * 1024
const utf8 = new TextEncoder()
const decode = new TextDecoder()
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin'
}
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { ...privateHeaders, ...headers } })
const fail = (status, error) => json({error}, status)
const wrongMethod = () => fail(405, 'Méthode non autorisée.')
const unavailable = () => fail(503, 'Active le stockage privé du studio.')
const hex = raw => Array.from(new Uint8Array(raw), b => b.toString(16).padStart(2, '0')).join('')
const digest = async value => hex(await crypto.subtle.digest('SHA-256', utf8.encode(value)))
const randomKey = () => hex(crypto.getRandomValues(new Uint8Array(32)))
const hasType = (req, type) => req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === type

class BadRequest extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// Check streamed requests too. A missing Content-Length cannot bypass a cap.
async function bytes(req, max) {
  const tooLarge = () => new BadRequest(413, 'Envoi trop volumineux.')
  if (Number(req.headers.get('content-length')) > max) throw tooLarge()
  const reader = req.body?.getReader()
  if (!reader) throw new BadRequest(400, 'Envoi vide.')
  const parts = []
  let total = 0
  for (;;) {
    const {value, done} = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    parts.push(value)
  }
  if (!total) throw new BadRequest(400, 'Envoi vide.')
  const data = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    data.set(part, offset)
    offset += part.byteLength
  }
  return data
}

async function readJson(req, max) {
  if (!hasType(req, 'application/json')) throw new BadRequest(415, 'Format JSON requis.')
  const data = await bytes(req, max)
  try { return JSON.parse(decode.decode(data)) }
  catch { throw new BadRequest(400, 'JSON invalide.') }
}

function equalHex(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// Bind sessions to the exact host and the current owner credential. The
// public bootstrap digest only verifies the login, it never signs a cookie.
async function signature(key, message) {
  const hmac = await crypto.subtle.importKey('raw', utf8.encode(key), {name:'HMAC', hash:'SHA-256'}, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', hmac, utf8.encode(message)))
}

const failures = new Map()
async function session(req, env, db, url) {
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
  const name = local ? 'rayro_local' : '__Host-rayro'
  const cookie = (value, age) => ({'Set-Cookie': name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (local ? '' : '; Secure')})
  const password = env.STUDIO_PASSWORD
  const expected = password ? await digest(password) : studioPublicKey
  const configured = /^[0-9a-f]{64}$/.test(expected || '')
  const status = authenticated => ({authenticated, configured, uploads: !!env.ROBLOX_ASSETS_KEY, queue: !!db})
  const route = url.pathname === '/api/session'
  const claims = value => [ROOT, url.origin, expected, value].join('|')
  const now = Math.floor(Date.now() / 1000)
  if (route && req.method === 'POST') {
    if (!configured || (!password && !db)) return unavailable()
    const ip = req.headers.get('CF-Connecting-IP') || 'local'
    const previous = failures.get(ip)
    const attempts = previous && previous.reset > now ? previous : {count:0, reset:now + 60}
    if (attempts.count >= 8) return fail(429, 'Trop de tentatives. Réessaie dans une minute.')
    const data = await readJson(req, 4096)
    if (!data?.password || typeof data.password !== 'string' || !equalHex(await digest(data.password), expected)) {
      attempts.count++
      if (failures.size >= 512) failures.delete(failures.keys().next().value)
      failures.set(ip, attempts)
      return fail(401, 'Clé du studio incorrecte.')
    }
    failures.delete(ip)
    const id = crypto.randomUUID().replaceAll('-', '')
    const value = (now + TTL) + '.' + id
    const key = db ? randomKey() : password
    const mac = await signature(key, claims(value))
    if (db) await db.put(ROOT + 'session:' + id, key, {expirationTtl: TTL})
    return json(status(true), 200, cookie(value + '.' + mac, TTL))
  }
  const field = (req.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))
  const match = field?.slice(name.length + 1).match(/^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/)
  let authenticated = false
  if (configured && match && Number(match[1]) > now && Number(match[1]) <= now + TTL + 60) {
    const [, expires, id, mac] = match
    const key = db ? await db.get(ROOT + 'session:' + id) : password
    authenticated = !!key && equalHex(mac, await signature(key, claims(expires + '.' + id)))
    if (route && req.method === 'DELETE' && authenticated && db) await db.delete(ROOT + 'session:' + id)
  }
  if (!route) return authenticated
  if (req.method === 'DELETE') return json(status(false), 200, cookie('', 0))
  if (req.method === 'GET') return json(status(authenticated))
  return wrongMethod()
}

async function queue(req, db, path) {
  if (path !== '/api/queue') {
    const id = path.slice('/api/queue/'.length)
    if (!validUUID(id)) return fail(400, 'Identifiant invalide.')
    if (req.method !== 'DELETE') return wrongMethod()
    await db.delete(QUEUE + id)
    return json({ok:true})
  }
  if (!['GET', 'POST'].includes(req.method)) return wrongMethod()
  const list = await db.list({prefix:QUEUE, limit:MAX_JOBS + 1})
  if (req.method === 'POST') {
    const body = await readJson(req, 8 * MiB)
    if (!body || typeof body !== 'object') return fail(400, 'Brouillon invalide.')
    let job
    try { job = parseJob(body) }
    catch (error) { return fail(400, error.message) }
    if (job.png) {
      try {
        const header = atob(job.png.slice('data:image/png;base64,'.length).slice(0, 60))
        const {width, height} = pngInfo(Uint8Array.from(header, c => c.charCodeAt(0)))
        if (width !== job.width || height !== job.height) return fail(400, 'Dimensions incompatibles.')
      } catch { return fail(400, 'En-tête PNG incorrect.') }
    }
    const key = QUEUE + job.id
    if (list.keys.length >= MAX_JOBS && !list.keys.some(k => k.name === key)) return fail(409, 'La file privée contient déjà 40 brouillons.')
    await db.put(key, JSON.stringify(job))
    return json({ok:true})
  }
  // Stream a single JSON record at a time even for large PNGs.
  let index = 0, comma = ''
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(utf8.encode('{"jobs":[')) },
    async pull(controller) {
      while (index < list.keys.length) {
        const job = await db.get(list.keys[index++].name)
        if (!job) continue
        controller.enqueue(utf8.encode(comma + job))
        comma = ','
        return
      }
      controller.enqueue(utf8.encode(']}'))
      controller.close()
    }
  })
  return new Response(stream, {headers:{...privateHeaders, 'Content-Type':'application/json; charset=utf-8'}})
}

async function sales(req, db) {
  if (req.method === 'GET') {
    const {value, metadata} = await db.getWithMetadata(SALES, 'stream')
    if (!value) return fail(404, 'Coffre absent.')
    return new Response(value, {headers:{...privateHeaders, 'Content-Type':'application/octet-stream', ETag:metadata.tag}})
  }
  if (req.method !== 'PUT') return wrongMethod()
  if (!hasType(req, 'application/octet-stream')) return fail(415, 'Coffre binaire requis.')
  const match = req.headers.get('If-Match')
  const create = req.headers.get('If-None-Match') === '*'
  if (create === !!match) return fail(428, 'Version du coffre requise.')
  const data = await bytes(req, 18 * MiB)
  // KV is eventually consistent. This rejects stale versions visible to
  // this replica, but cannot serialize simultaneous writes across regions.
  const current = await db.getWithMetadata(SALES, 'stream')
  if (current.value) await current.value.cancel()
  if (current.value ? create || current.metadata.tag !== match : !create) return fail(412, 'Le coffre a changé.')
  const tag = '"' + crypto.randomUUID() + '"'
  await db.put(SALES, data.buffer, {metadata:{tag}})
  return json({ok:true}, 200, {ETag:tag})
}

async function route(req, env) {
  const url = new URL(req.url)
  const path = url.pathname
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(req)
  const origin = req.headers.get('origin')
  if ((origin || req.method !== 'GET') && origin !== url.origin) return fail(403, 'Origine non autorisée.')
  if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) return fail(403, 'Connexion HTTPS requise.')
  // Studio gets access to one staged package via a short-lived header.
  // Creating transfers and every other UGC endpoint require the owner cookie.
  if (path === '/api/ugc/receive' && req.method === 'GET') return receiveTransfer(req, env)
  const db = env.JOBS || env.SYNC
  const auth = await session(req, env, db, url)
  if (auth instanceof Response) return auth
  if (/^\/api\/(asset|catalog|avatar|outfit)\/\d+$/.test(path)) {
    if (req.method !== 'GET') return wrongMethod()
    return catalog(req, auth ? env : {})
  }
  if (!auth) return fail(401, 'Connexion au studio requise.')
  if (path.startsWith('/api/ugc/')) return uploadTexture(req, env)
  if (path === '/api/queue' || path.startsWith('/api/queue/')) return db ? queue(req, db, path) : unavailable()
  if (path === '/api/sales') return db ? sales(req, db) : unavailable()
  return fail(404, 'Route inconnue.')
}

export default {
  async fetch(req, env) {
    try { return await route(req, env) }
    catch (error) {
      if (error instanceof BadRequest) return fail(error.status, error.message)
      return fail(503, 'Service indisponible. Réessaie dans un instant.')
    }
  }
}
