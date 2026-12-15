import { requestExtension } from './sales/bridge.mjs'

const failure = (error, status = 502) => Response.json({ error }, { status })
async function load(kind, value) {
  const id = String(value)
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
    return failure('Identifiant Roblox incorrect.', 400)
  }
  let upstream
  try {
    upstream = await fetch('/api/' + kind + '/' + id, { signal: AbortSignal.timeout(35000) })
    const type = upstream.headers.get('content-type') || ''
    if (upstream.ok && type.startsWith(kind === 'asset' ? 'application/octet-stream' : 'application/json')) {
      return upstream
    }
    if (!upstream.ok && type.startsWith('application/json')) {
      if (![401, 403, 500, 502, 503, 504].includes(upstream.status)) return upstream
    } else upstream = null // static hosts may silently return index.html
  } catch { /* local API unavailable, try the optional extension */ }

  try {
    const reply = await requestExtension('asset', { kind, id })
    if (kind !== 'asset') return Response.json(reply)
    if (!reply?.encoded) return failure('Fichier Roblox vide.')
    const raw = atob(reply.encoded)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i)
    return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
  } catch (e) {
    if (upstream && e.message.includes('Extension RayroStudio absente')) return upstream
    return failure(e.message || 'Impossible de joindre Roblox.')
  }
}

export const fetchAsset = id => load('asset', id)
export const fetchCatalog = id => load('catalog', id)
export async function fetchOutfit(kind, id) {
  if (!['avatar', 'outfit'].includes(kind)) throw Error('Sélectionne un profil ou une tenue Roblox.')
  const res = await load(kind, id)
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Impossible de charger cette tenue.')
  return data
}
