import { JAPAN, PLACE, UNIVERSE, type Job } from '../shared/model'
import { check, Fault } from './roblox'
import type { Vault } from './vault'

// Studio is already installed. No booking or install queue. The provider
// also enforces a hard limit on the isolated session itself.
export const maxStudioMinutes = 24
export const preparationLimit = 55_000
export const budget = 264
export const windowMs = 30 * 86400_000
export type Usage = number | { at: number; minutes: number }
export function allowance(history: Usage[] = [], now: number, finished?: number, allocatedAt?: number) {
  const entries = history
    .map((entry) => (typeof entry === 'number' ? { at: entry, minutes: 12 } : entry))
    .filter((entry) => entry.at + windowMs > now)
    .map((entry) =>
      entry.at === finished
        ? {
            ...entry,
            minutes: Math.min(
              entry.minutes,
              Math.max(1, Math.ceil((now - billingStart(entry.at, now, allocatedAt)) / 60000)),
            ),
          }
        : entry,
    )
  const remaining = Math.max(0, budget - entries.reduce((sum, e) => sum + e.minutes, 0))
  const next = !remaining && entries.length ? entries[0].at + windowMs : undefined
  return { entries, remaining, limit: budget, next, minutes: Math.min(maxStudioMinutes, remaining) }
}
export function billingStart(requested: number, now: number, allocatedAt?: number) {
  if (
    allocatedAt === undefined ||
    !Number.isSafeInteger(allocatedAt) ||
    allocatedAt > now + 5_000 ||
    allocatedAt > requested + 395_000 // includes earlier sessions from before preinstallation
  )
    return requested
  return Math.min(now, Math.max(requested, allocatedAt))
}

// Check the public build while the phone is away. This never launches the
// application or provides a personal file, user ID, code or transfer token.
// Allow time for two installation attempts, then verify once close to the job.
export function releaseCheckAt(jobs: Job[], last = 0) {
  let next = Infinity
  for (const j of jobs) {
    if (
      j.step !== 'scheduled' ||
      j.profile !== JAPAN ||
      j.group !== JAPAN ||
      j.place !== PLACE ||
      j.universe !== UNIVERSE ||
      !Number.isSafeInteger(j.due)
    )
      continue
    for (const lead of [12, 1]) {
      const target = j.due - lead * 60_000
      // Closely spaced masks and a manual check can share a single lookup.
      if (target > last + 65_000) next = Math.min(next, target)
    }
  }
  return Number.isFinite(next) ? next : undefined
}

export type Desk = {
  plan?: import('./studioPlans').StudioPlan
  progressHash?: string
  id: string
  session: string
  profile: string
  item: string
  items?: string[]
  started: number
  allocatedAt?: number
  minutes?: number
  heartbeat?: number
  until: number
  phase: 'preparing' | 'open' | 'closing'
  step?: 'waiting' | 'launch'
  poll?: number
  retry?: number
  sealed?: string
}
type Link = { url: string; token: string; expires: number }
export type RemoteResult = (
  | (Link & { phase: 'ready' })
  | { phase: 'closed' | 'failed' | 'stopped' | 'active' | 'available' | 'updating' }
  | { phase: 'waiting' | 'launch'; expires: number }
) & { allocatedAt?: number; unassigned?: boolean; receipt?: string }
type Start = { access: string; minutes: number }
const unavailable = 'Remote Studio is unavailable. Scheduled preparations remain active.'
const encode = (s: string) => new TextEncoder().encode(s)
function installReceipt(value: unknown) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{80,638}={0,2}$/.test(value) ? value : undefined
}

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

// The control service only needs a session ID and short-lived transfer capability.
// Model files, names and descriptions stay out of queued function parameters.
export async function control(
  config: string | undefined,
  id: string,
  start?: Start | 'status' | 'check' | 'alive',
  installation?: string,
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
    receipt: typeof start === 'object' || start === 'check' ? installReceipt(installation) : undefined,
    action: typeof start === 'string' ? start : start ? 'start' : 'stop',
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
  if (result?.phase === 'closed' || result?.phase === 'failed' || result?.phase === 'updating')
    return { phase: result.phase }
  if (start === 'check' || start === 'alive') {
    check(result?.phase === (start === 'check' ? 'available' : 'active'), unavailable, 503)
    return { phase: result.phase, receipt: start === 'check' ? installReceipt(result?.receipt) : undefined }
  }
  if (['waiting', 'launch'].includes(result?.phase) && Number.isSafeInteger(result.expires))
    return {
      phase: result.phase,
      expires: result.expires,
      allocatedAt,
      receipt: typeof start === 'object' ? installReceipt(result?.receipt) : undefined,
    }
  validLink(result)
  return { phase: 'ready', url: result.url, token: result.token, expires: result.expires, allocatedAt }
}

export const sealLabel = (row: Desk) => 'studio:' + row.id + ':' + row.session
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
    'Origin refused.',
    403,
  )
  check(
    row?.session === session &&
      row.profile === profile &&
      row.phase === 'open' &&
      row.sealed &&
      row.until > Date.now(),
    'Remote session closed or used on another device.',
    403,
  )
  const link: Link = JSON.parse(await vault.unseal(row.sealed, sealLabel(row)))
  validLink(link)
  check(link.expires * 1000 > Date.now(), 'Remote session expired.', 410)
  // Forward just the upgrade over authenticated TLS. Do not copy cookies,
  // query strings, origin headers or the provider's handshake headers.
  const result = await fetch(link.url + '/studio', {
    headers: { Upgrade: 'websocket', Authorization: 'Bearer ' + link.token },
    redirect: 'manual',
  })
  check(result.status === 101 && result.webSocket, unavailable, 503)
  return new Response(null, { status: 101, webSocket: result.webSocket })
}
