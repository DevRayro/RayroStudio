import { check, Fault } from './roblox'
import type { Vault } from './vault'

export const duration = 12 * 60_000
export const placement = 6 * 60_000
// Allocation, installation and a small transport margin. The VM's own
// absolute deadline is authoritative once Windows has actually started.
export const preparationLimit = placement + 195_000 + 35_000
export const budget = 264
export const windowMs = 30 * 86400_000
export type Usage = number | { at: number; minutes: number }
export function allowance(history: Usage[] = [], now: number, finished?: number, allocatedAt?: number) {
  const minutes = duration / 60000
  const entries = history
    .map((entry) => (typeof entry === 'number' ? { at: entry, minutes } : entry))
    .filter((entry) => entry.at + windowMs > now)
    .map((entry) =>
      entry.at === finished
        ? {
            ...entry,
            minutes: Math.min(
              entry.minutes,
              minutes,
              Math.max(1, Math.ceil((now - billingStart(entry.at, now, allocatedAt)) / 60000)),
            ),
          }
        : entry,
    )
  const remaining = Math.max(0, budget - entries.reduce((sum, e) => sum + e.minutes, 0))
  let next: number | undefined
  let available = remaining
  for (const entry of entries) {
    if (available >= minutes) break
    available += entry.minutes
    next = entry.at + windowMs
  }
  return { entries, remaining, limit: budget, next, minutes }
}
export function billingStart(requested: number, now: number, allocatedAt?: number) {
  if (
    allocatedAt === undefined ||
    !Number.isSafeInteger(allocatedAt) ||
    allocatedAt > now + 5_000 ||
    allocatedAt > requested + placement + 35_000
  )
    return requested
  return Math.min(now, Math.max(requested, allocatedAt))
}

export type Desk = {
  id: string
  session: string
  profile: string
  item: string
  items?: string[]
  started: number
  allocatedAt?: number
  queueUntil?: number
  until: number
  phase: 'preparing' | 'open' | 'closing'
  step?: 'waiting' | 'windows' | 'install' | 'launch'
  poll?: number
  retry?: number
  sealed?: string
}
type Link = { url: string; token: string; expires: number }
export type RemoteResult = (
  | (Link & { phase: 'ready' })
  | { phase: 'closed' | 'failed' | 'stopped' }
  | { phase: 'waiting' | 'windows' | 'install' | 'launch'; expires: number }
) & { allocatedAt?: number; unassigned?: boolean }
type MaskFile = { file: string; mesh: string; image: string; name: string; description: string }
type Start = MaskFile & { prepared?: true; additional?: MaskFile[] }
const unavailable = 'Studio distant est indisponible. Les préparations programmées restent actives.'
const encode = (s: string) => new TextEncoder().encode(s)

function validLink(value: Link) {
  check(
    typeof value?.url === 'string' &&
      /^https:\/\/[a-z0-9-]+\.w\.modal\.host$/.test(value.url) &&
      typeof value.token === 'string' &&
      value.token.length >= 24 &&
      value.token.length <= 8192 &&
      !/[\r\n]/.test(value.token) &&
      Number.isSafeInteger(value.expires),
    unavailable,
    503,
  )
}

// Only server-generated identifiers and previously verified model data may be forwarded.
// No client URL, script, browser token, Open Cloud key or user session is sent to Modal.
export async function control(
  config: string | undefined,
  id: string,
  start?: Start | 'status',
): Promise<RemoteResult> {
  check(config && /^[a-f0-9]{32}$/.test(id), unavailable, 503)
  const { url, secret } = JSON.parse(config)
  check(
    typeof url === 'string' &&
      /^https:\/\/[a-z0-9-]+\.(?:[a-z0-9-]+\.)?modal\.run\/$/.test(url) &&
      typeof secret === 'string' &&
      secret.length >= 40,
    unavailable,
    503,
  )
  const body = JSON.stringify({
    ...(typeof start === 'object' ? start : {}),
    action: start === 'status' ? 'status' : start ? 'start' : 'stop',
    session: id,
  })
  const time = String(Math.floor(Date.now() / 1000))
  const key = await crypto.subtle.importKey('raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const mac = await crypto.subtle.sign('HMAC', key, encode(time + '.' + body))
  const signature = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('')
  let result
  try {
    const res = await fetch(url, {
      method: 'POST',
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(start ? 30000 : 15500),
      headers: { 'Content-Type': 'application/json', 'X-Rayro-Time': time, 'X-Rayro-Signature': signature },
    })
    if (!res.ok) throw Error()
    result = (await res.json()) as any
  } catch {
    throw new Fault(unavailable, 503)
  }
  const allocatedAt =
    Number.isSafeInteger(result?.allocatedAt) && result.allocatedAt > 0
      ? Number(result.allocatedAt) * 1000
      : undefined
  if (!start) {
    check(result?.stopped === true, unavailable, 503)
    return { phase: 'stopped', allocatedAt, unassigned: result.unassigned === true }
  }
  if (result?.phase === 'closed' || result?.phase === 'failed') return { phase: result.phase }
  if (
    ['waiting', 'windows', 'install', 'launch'].includes(result?.phase) &&
    Number.isSafeInteger(result.expires)
  )
    return { phase: result.phase, expires: result.expires, allocatedAt }
  validLink(result)
  return { phase: 'ready', url: result.url, token: result.token, expires: result.expires, allocatedAt }
}

export const sealLabel = (row: Desk) => 'windows:' + row.id + ':' + row.session
export async function forward(
  req: Request,
  row: Desk | undefined,
  session: string,
  profile: string,
  vault: Vault,
) {
  const requestUrl = new URL(req.url)
  check(
    req.method === 'GET' &&
      req.headers.get('Upgrade')?.toLowerCase() === 'websocket' &&
      req.headers.get('Origin') === requestUrl.origin,
    'Origine refusée.',
    403,
  )
  check(
    row?.session === session &&
      row.profile === profile &&
      row.phase === 'open' &&
      row.sealed &&
      row.until > Date.now(),
    'Session distante fermée ou utilisée sur un autre appareil.',
    403,
  )
  const link: Link = JSON.parse(await vault.unseal(row.sealed, sealLabel(row)))
  validLink(link)
  check(link.expires * 1000 > Date.now(), 'Session distante expirée.', 410)
  // Forward just the upgrade over authenticated TLS. Do not copy cookies,
  // query strings, origin headers or the provider's handshake headers.
  const result = await fetch(link.url + '/studio', {
    headers: { Upgrade: 'websocket', Authorization: 'Bearer ' + link.token },
    redirect: 'manual',
  })
  check(result.status === 101 && result.webSocket, unavailable, 503)
  return new Response(null, { status: 101, webSocket: result.webSocket })
}
