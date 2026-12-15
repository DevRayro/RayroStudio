// The caller enforces owner authentication before uploadTexture. The sole
// exception is receiveTransfer, a separate read capability for a single job.
// Only Images for the configured group can be created. Never expose the key
// or forward arbitrary URLs, files, operation paths or Roblox response bodies.
import { DEFAULT_GROUP, MAX_PNG, validId, pngInfo, parseTransfer } from './model.mjs'

const api = 'https://apis.roblox.com/assets/v1/'
const reply = (data, status=200) => Response.json(data, { status, headers: { 'cache-control':'private, no-store' } })
const fail = (error,status) => reply({error},status)
const opId = /^[a-zA-Z0-9_-]{1,128}$/

export async function uploadTexture(request, env) {
  const url = new URL(request.url)
  if (request.method === 'POST' && url.pathname === '/api/ugc/transfer') return createTransfer(request,env)
  const groupId = env.ROBLOX_GROUP_ID || DEFAULT_GROUP
  if (!env.ROBLOX_ASSETS_KEY || !validId(groupId)) return fail('Envoi Open Cloud non configuré.',503)
  const key = { 'x-api-key':env.ROBLOX_ASSETS_KEY }
  let operation, endpoint, body
  if (request.method === 'POST' && url.pathname === '/api/ugc/texture') {
    if (request.headers.get('Origin') !== url.origin) return fail('Origine non autorisée.',403)
    if (!/^multipart\/form-data;/.test(request.headers.get('content-type') || '')) return fail('Format attendu : formulaire PNG.',415)
    const length = Number(request.headers.get('content-length'))
    if (!(length > 0) || length > MAX_PNG + 16384) return fail('Formulaire trop long ou vide.',413)
    let form
    try { form = await request.formData() } catch { return fail('Formulaire incorrect.',400) }
    if (form.get('groupId') !== groupId) return fail('Ce groupe ne correspond pas au groupe configuré sur le serveur.',403)
    const name = form.get('name'), file = form.get('file')
    if (typeof name !== 'string' || !name.trim() || name.length > 50 || /[\x00-\x1f]/.test(name)) return fail('Nom invalide.',400)
    if (!(file instanceof Blob) || file.type !== 'image/png' || file.size > MAX_PNG) return fail('PNG requis, 5 Mo au maximum.',400)
    try { pngInfo(new Uint8Array(await file.arrayBuffer())) } catch(error) { return fail(error.message,400) }
    body = new FormData()
    body.append('request', JSON.stringify({
      assetType:'Image', displayName:name.trim(), description:'Texture',
      creationContext:{ creator:{ groupId } }
    }))
    body.append('fileContent', file, 'texture.png')
    endpoint = 'assets'
  } else if (request.method === 'GET' && url.pathname.startsWith('/api/ugc/texture/')) {
    operation = url.pathname.slice('/api/ugc/texture/'.length)
    if (!opId.test(operation)) return fail('Identifiant d’opération invalide.',400)
    endpoint = 'operations/' + operation
  } else return fail('Route inconnue.',404)
  let result
  try {
    const res = await fetch(api + endpoint, { method:request.method, headers:key, body, redirect:'manual', signal:AbortSignal.timeout(25000) })
    if (!res.ok) {
      if (res.status === 429) return fail('Limite Roblox atteinte. Réessaie dans une minute.',429)
      if ([401,403].includes(res.status)) return fail('Vérifie les permissions Open Cloud du groupe.',403)
      if (res.status === 400) return fail('Roblox a refusé la texture ou son nom.',400)
      if (res.status === 404) return fail('Opération introuvable. Vérifie ton inventaire avant un nouvel envoi.',404)
      return fail('Roblox indisponible. Vérifie ton inventaire avant un nouvel envoi.',502)
    }
    result = await res.json()
  } catch { return fail('Réponse Roblox incertaine. Vérifie ton inventaire avant un nouvel envoi.',502) }
  const op = result?.path?.match?.(/^operations\/([a-zA-Z0-9_-]{1,128})$/)?.[1] || operation
  if (result?.error) return fail('La création de cette image a échoué chez Roblox.',422)
  if (!result?.done && op) return reply({ operation:op },202)
  const asset = result?.response
  if (!validId(String(asset?.assetId)) || (asset.assetType && asset.assetType !== 'Image') ||
      String(asset.creationContext?.creator?.groupId) !== groupId) return fail('Image et groupe non confirmés. Vérifie ton inventaire.',502)
  return reply({textureId:String(asset.assetId),moderation:asset.moderationResult?.moderationState || 'Unknown'})
}

// Short-lived transfers live outside the queue namespace. Only the digest of
// the 128-bit capability is used for lookup. No credentials in the URL or logs.
const transferTTL = 600
const hex = arr => Array.from(arr,b => b.toString(16).padStart(2,'0')).join('')
const limits = new Map()
function tooMany(request, bucket, limit) {
  // Burst limit per Worker isolate. Token entropy is independent of this limit.
  const key = bucket + (request.headers.get('CF-Connecting-IP') || 'local')
  let window = limits.get(key)
  const now = Date.now()
  if (!window || window.until <= now) {
    if (limits.size >= 1024) limits.delete(limits.keys().next().value)
    window = {count:0,until:now+60000}
    limits.set(key,window)
  }
  return ++window.count > limit
}
async function transferKey(url, code) {
  const host = ['127.0.0.1','localhost'].includes(url.hostname) ? 'local' : url.host
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(host + ':' + code))
  return 'rayro:transfer:v1:' + hex(new Uint8Array(hash))
}
async function createTransfer(request, env) {
  const url = new URL(request.url)
  const db = env.JOBS || env.SYNC
  if (url.origin !== request.headers.get('origin')) return fail('Origine non autorisée.',403)
  if (!db) return fail('Stockage privé indisponible.',503)
  if (tooMany(request,'send:',12)) return fail('Attends une minute avant un autre transfert.',429)
  if (request.headers.get('content-type') !== 'application/octet-stream') return fail('Un fichier RayroStudio est requis.',415)
  const size = Number(request.headers.get('content-length'))
  if (!(size > 8) || size > 4210688) return fail('Taille de transfert incorrecte.',413)
  const raw = await request.arrayBuffer()
  if (raw.byteLength !== size) return fail('Transfert incomplet.',400)
  const bytes = new Uint8Array(raw)
  const end = bytes.indexOf(10,7)
  const decoder = new TextDecoder('utf-8',{fatal:true})
  try {
    if (end < 8 || end >= 16384 || decoder.decode(bytes.subarray(0,7)) !== 'RAYRO1\n') throw Error()
    const meta = JSON.parse(decoder.decode(bytes.subarray(7,end)))
    const valid = parseTransfer(meta)
    if (bytes.length !== end + 1 + valid.width * valid.height * 4) throw Error()
    if (JSON.stringify(valid) !== JSON.stringify(meta)) throw Error()
  } catch { return fail('Fichier RayroStudio invalide.',400) }
  const code = hex(crypto.getRandomValues(new Uint8Array(16)))
  const expires = Date.now()+transferTTL*1000
  await db.put(await transferKey(url,code),raw,{expirationTtl:transferTTL,metadata:{expires}})
  return reply({code,expires},201)
}

export async function receiveTransfer(request, env) {
  const url = new URL(request.url)
  const db = env.JOBS || env.SYNC
  const missing = () => fail('Code indisponible ou expiré.',404)
  if (!db || request.method !== 'GET' || url.pathname !== '/api/ugc/receive' || url.search) return missing()
  if (tooMany(request,'get:',30)) return fail('Réessaie dans une minute.',429)
  const code = request.headers.get('X-Rayro-Code')
  if (!/^[a-f0-9]{32}$/.test(code || '')) return missing()
  const key = await transferKey(url,code)
  const {metadata,value} = await db.getWithMetadata(key,'stream')
  if (!value) return missing()
  if (!Number.isSafeInteger(metadata?.expires) || metadata.expires <= Date.now()) {
    await value.cancel()
    return missing()
  }
  return new Response(value,{headers:{
    'Cache-Control':'private, no-store', 'Content-Type':'application/octet-stream',
    'X-Content-Type-Options':'nosniff', 'Content-Disposition':'attachment; filename="mask.rayro"'
  }})
}
