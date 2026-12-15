import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'

const root = fileURLToPath(new URL('.', import.meta.url))
const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.webm':'video/webm', '.mp4':'video/mp4', '.ico':'image/x-icon', '.zip':'application/zip',
  '.wasm':'application/wasm', '.json':'application/json; charset=utf-8', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8'
}

// Only serve the built public directory. Never expose the bundled worker,
// deployment metadata, developer files or the private local KV directory.
export async function assets(directory) {
  const dist = await realpath(directory)
  return {
    async fetch(req) {
      if (!['GET','HEAD'].includes(req.method)) return new Response(null, {status:405})
      try {
        const path = decodeURIComponent(new URL(req.url).pathname).slice(1) || 'index.html'
        if (path.split('/').some(s => !s || s.startsWith('.') || s.startsWith('_') || s.toLowerCase() === 'access.js')) throw Error()
        const file = await realpath(join(dist, path))
        if (!file.startsWith(dist + sep) || file.slice(dist.length + 1).split(sep).some(s => /^[._]/.test(s))) throw Error()
        const info = await stat(file)
        if (!info.isFile()) throw Error()
        return new Response(req.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file)), {
          headers:{
            'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': String(info.size), 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY',
            'Referrer-Policy':'no-referrer', 'Cache-Control':'no-cache'
          }
        })
      } catch { return new Response('Introuvable', {status:404}) }
    }
  }
}

// Minimal file-backed KV for loopback use. A metadata line and the raw bytes
// live together so a rename atomically commits the version and its content.
export async function localKV(directory) {
  await mkdir(directory, {recursive:true, mode:0o700})
  const file = name => join(directory, Buffer.from(name).toString('base64url') + '.kv')
  const empty = {value:null, metadata:null}
  async function getWithMetadata(name, type = 'text') {
    let data
    try { data = await readFile(file(name)) }
    catch (error) {
      if (error.code === 'ENOENT') return empty
      throw error
    }
    const end = data.indexOf(10)
    const {metadata, expires} = JSON.parse(data.subarray(0, end).toString())
    if (expires && expires <= Date.now()) {
      await rm(file(name), {force:true})
      return empty
    }
    const bytes = data.subarray(end + 1)
    return {metadata, value:type === 'stream' ? new Blob([bytes]).stream() : bytes.toString()}
  }
  return {
    getWithMetadata,
    async get(name, type) { return (await getWithMetadata(name, type)).value },
    async put(name, value, {metadata = null, expirationTtl} = {}) {
      const expires = expirationTtl ? Date.now() + expirationTtl * 1000 : 0
      const header = Buffer.from(JSON.stringify({metadata, expires}) + '\n')
      const tmp = file(name) + '.' + randomUUID()
      try {
        await writeFile(tmp, Buffer.concat([header, Buffer.from(value)]), {flag:'wx', mode:0o600})
        await rename(tmp, file(name))
      } finally { await rm(tmp, {force:true}) }
    },
    async delete(name) { await rm(file(name), {force:true}) },
    async list({prefix, limit}) {
      const names = (await readdir(directory)).filter(s => s.endsWith('.kv'))
        .map(s => Buffer.from(s.slice(0, -3),'base64url').toString()).filter(s => s.startsWith(prefix)).sort()
      return {keys:names.slice(0, limit).map(name => ({name})), list_complete:names.length <= limit}
    }
  }
}

export async function start() {
  const {default:worker} = await import('./dist/_worker.js')
  const {STUDIO_PASSWORD, ROBLOX_ASSETS_KEY, ROBLOX_GROUP_ID, ROBLOX_READ_KEY} = process.env
  const env = {
    STUDIO_PASSWORD, ROBLOX_ASSETS_KEY, ROBLOX_GROUP_ID, ROBLOX_READ_KEY,
    ASSETS:await assets(join(root, 'dist')), JOBS:await localKV(join(root, 'private/local-kv'))
  }
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host
      if (!['127.0.0.1:4173', 'localhost:4173'].includes(host) || !req.url.startsWith('/')) {
        res.writeHead(400).end()
        return
      }
      const url = new URL('http://' + host + req.url)
      const opts = {method:req.method, headers:req.headers}
      if (!['GET','HEAD'].includes(req.method)) {
        opts.body = Readable.toWeb(req)
        opts.duplex = 'half'
      }
      const response = await worker.fetch(new Request(url, opts), env)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body) await pipeline(Readable.fromWeb(response.body), res)
      else res.end()
    } catch {
      if (!res.headersSent) res.writeHead(500).end()
      else res.destroy()
    }
  })
  server.listen(4173, '127.0.0.1', () => console.log('RayroStudio · http://127.0.0.1:4173'))
  return server
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await start()
