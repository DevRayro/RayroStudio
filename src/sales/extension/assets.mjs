// Fixed Roblox endpoints shared by the extension and the Pages worker.
// Credentials are only ever used on the first Roblox request. CDN downloads
// must come from the signed location returned by Roblox, never the caller.
const MAX_ASSET = 16 * 1024 * 1024
const R6_TYPES = new Set([2, 8, 11, 12, 17, 18, 27, 28, 29, 30, 31, 41, 42, 43, 44, 45, 46, 47])
const CONTENT_TYPES = new Set([1, 4, 13, ...R6_TYPES])
const fail = (status, message, retry = 0) => {
  throw Object.assign(new Error(message), { status, retry })
}

function validId(id) {
  return typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n
}
function cdn(value) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        /^(?:[a-z0-9-]+\.)+rbxcdn\.com$/.test(url.hostname)) return url.href
  } catch {}
  return null
}

async function get(url, { key, signedIn, binary, timeout = 12000 } = {}) {
  let res
  try {
    res = await fetch(url, {
      method: 'GET', redirect: 'manual', credentials: signedIn ? 'include' : 'omit',
      headers: key ? { 'x-api-key': key } : {},
      signal: AbortSignal.timeout(timeout)
    })
  } catch {
    fail(502, 'Roblox ne répond pas. Vérifie ta connexion puis réessaie.')
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {})
    if (res.status === 401 || res.status === 403) {
      if (key) fail(res.status, 'Accès refusé par Roblox. Vérifie les droits de la clé de lecture ou active l’extension Chrome.')
      if (signedIn) fail(res.status, 'Vérifie ta session sur roblox.com dans Chrome et tes droits sur cet objet.')
      fail(res.status, 'Roblox exige une autorisation. Active l’extension Chrome ou connecte-toi au studio configuré avec une clé de lecture.')
    }
    if (res.status === 400 || res.status === 404) fail(404, 'Introuvable sur Roblox. Vérifie le lien ou l’identifiant.')
    if (res.status === 429) fail(429, 'Roblox limite les demandes. Réessaie dans un instant.', Math.min(3600, Number(res.headers.get('retry-after')) || 30))
    fail(502, 'Service Roblox indisponible. Réessaie dans un instant.')
  }
  if (binary) return res
  try { return await res.json() } catch { fail(502, 'Réponse de Roblox illisible.') }
}

async function bytes(res) {
  if (!res.body) fail(502, 'Fichier Roblox vide.')
  if (+res.headers.get('content-length') > MAX_ASSET) {
    await res.body.cancel()
    fail(413, 'Objet trop lourd pour le montage (16 Mo maximum).')
  }
  const reader = res.body.getReader(), chunks = []
  let length = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > MAX_ASSET) {
      await reader.cancel()
      fail(413, 'Objet trop lourd pour le montage (16 Mo maximum).')
    }
    chunks.push(value)
  }
  if (!length) fail(502, 'Fichier Roblox vide.')
  const output = new Uint8Array(length)
  let index = 0
  for (const chunk of chunks) {
    output.set(chunk, index)
    index += chunk.byteLength
  }
  return output
}

async function asset(id, { key, signedIn }) {
  // Keyless calls only succeed for IDs Roblox explicitly allows anonymously.
  const base = key ? 'https://apis.roblox.com/asset-delivery-api' : 'https://assetdelivery.roblox.com'
  const response = await get(base + '/v1/assetId/' + id, { key, signedIn })
  if (response.isArchived) fail(404, 'Cet objet a été archivé.')
  const endpoint = cdn(response.location)
  if (!endpoint) {
    if (response.errors?.length) fail(403, 'Roblox a refusé la lecture de cet objet.')
    fail(502, 'Roblox n’a pas fourni de fichier valide.')
  }
  if (!CONTENT_TYPES.has(Number(response.assetTypeId))) fail(422, 'Ce type d’objet est incompatible avec le rig R6.')
  const data = await bytes(await get(endpoint, { binary: true, timeout: 20000 }))
  // Fetch normally handles Content-Encoding. Some older meshes have an extra
  // gzip wrapper on the bytes themselves, without a corresponding HTTP header.
  if (data[0] === 31 && data[1] === 139) {
    return bytes(new Response(new Response(data).body.pipeThrough(new DecompressionStream('gzip'))))
  }
  return data
}

async function item(id) {
  const [detail, thumb] = await Promise.all([
    get('https://catalog.roblox.com/v1/catalog/items/' + id + '/details?itemType=Asset'),
    get('https://thumbnails.roblox.com/v1/assets?assetIds=' + id + '&size=150x150&format=Png&isCircular=false',
      { timeout: 3500 }).catch(() => null)
  ])
  const typeId = Number(detail.assetType?.id ?? detail.assetType ?? detail.assetTypeId)
  if (String(detail.id) !== id || !Number.isInteger(typeId) || typeId < 1) {
    fail(404, 'Objet absent du catalogue. Vérifie son identifiant Roblox.')
  }
  const image = thumb?.data?.find(x => String(x.targetId) === id && x.state === 'Completed')
  const price = detail.price ?? detail.lowestPrice
  return {
    id,
    name: String(detail.name || 'Objet ' + id).slice(0, 160),
    typeId,
    price: Number.isSafeInteger(price) && price >= 0 ? price : null,
    thumbnail: cdn(image?.imageUrl)
  }
}

function hex(value) {
  if (typeof value === 'string' && /^#?[a-f0-9]{6}$/i.test(value)) return '#' + value.slice(-6)
  return null
}

function outfit(result, id) {
  const definition = result.avatarModel || result.outfitModel
  const colors = definition?.bodyColors || {}
  const skin = hex(colors.headColor) || hex(colors.torsoColor)
  const items = definition?.assets
  if (!Array.isArray(items)) fail(502, 'Roblox n’a pas fourni les objets de cette tenue.')
  let torso = 'classic', skipped = 0
  const ids = new Set()
  for (const part of items) {
    const assetId = String(part?.id ?? part?.assetId ?? part)
    if (assetId === '48474356') { torso = 'girl'; continue }
    if (assetId === '86499666') { torso = 'woman'; continue }
    const typeId = Number(part?.assetType?.id ?? part?.assetTypeId ?? part?.assetType)
    if (!validId(assetId) || (typeId && !R6_TYPES.has(typeId)) || ids.size >= 24) { skipped++; continue }
    ids.add(assetId)
  }
  return { ids: [...ids], skin, torso, name: String(definition.name || 'Tenue ' + id).slice(0, 100), skipped }
}

export async function getRoblox(kind, id, options = {}) {
  if (!validId(id)) fail(400, 'Identifiant Roblox incorrect.')
  switch (kind) {
    case 'asset': return asset(id, options)
    case 'catalog': return item(id)
    case 'avatar': return outfit(await get('https://avatar.roblox.com/v4/avatar/users/' + id + '?selectionTypes=AvatarModel'), id)
    case 'outfit': return outfit(await get('https://avatar.roblox.com/v4/outfits/' + id + '/details?selectionTypes=OutfitModel'), id)
    default: fail(404, 'Ressource inconnue.')
  }
}

export async function handleAsset({ id, kind = 'asset' } = {}) {
  // Chrome extension messaging uses JSON serialization. Never relay signed
  // locations, headers, session identifiers or arbitrary upstream errors.
  try {
    const result = await getRoblox(kind, id, { signedIn: true })
    if (kind !== 'asset') return result
    let encoded = ''
    for (let i = 0; i < result.length; i += 24576) {
      encoded += btoa(String.fromCharCode(...result.subarray(i, i + 24576)))
    }
    return { encoded }
  } catch (error) {
    if (error?.status) throw error
    throw new Error('Impossible de lire la réponse Roblox.')
  }
}
