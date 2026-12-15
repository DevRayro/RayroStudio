import { getRoblox } from './sales/extension/assets.mjs'

// The router only passes ROBLOX_READ_KEY for authenticated studio sessions.
// No response containing a signed asset or an authentication error is cached.
const headers = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff'
}
const failure = (status, error, extra = {}) => Response.json({ error }, { status, headers: { ...headers, ...extra } })

export async function catalog(request, env = {}) {
  if (request.method !== 'GET') return failure(405, 'Utilise une requête GET.', { Allow: 'GET' })
  const route = /^\/api\/(catalog|asset|avatar|outfit)\/(\d+)$/.exec(new URL(request.url).pathname)
  if (!route) return failure(400, 'Lien Roblox incorrect.')
  const [, kind, id] = route
  try {
    const data = await getRoblox(kind, id, { key: env.ROBLOX_READ_KEY })
    if (kind === 'asset') return new Response(data, { headers: {
      ...headers, 'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + id + '.bin"',
      'Content-Security-Policy': "default-src 'none'; sandbox"
    } })
    return Response.json(data, { headers: {
      ...headers, 'Cache-Control': kind === 'catalog' ? 'public, max-age=120' : 'private, max-age=15'
    } })
  } catch (e) {
    if (e?.status) return failure(e.status, e.message, e.retry ? { 'Retry-After': String(e.retry) } : {})
    return failure(502, 'Impossible de lire la réponse Roblox.')
  }
}
