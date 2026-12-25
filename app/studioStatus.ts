import { auth } from './state'
export type Status = {
  supported: boolean
  template: boolean
  launchBefore?: number
  launchAlerts?: boolean
  phase: 'off' | 'open' | 'occupied' | 'closing' | 'preparing'
  until?: number
  ticket?: string
  item?: string
  items?: string[]
  remaining: number
  limit: number
  minutes: number
  next?: number
  started?: number
  serverTime?: number
  allocatedAt?: number
  updating?: boolean
  failed?: boolean
  stage?: 'waiting' | 'launch'
}

type Action =
  | { action: 'cancelPlan'; item: string }
  | { action: 'stop'; ticket: string }
  | { action: 'start'; confirm: true; item: string; additional: string[] }
// A failed POST may have reached the server. Callers reconcile by reading
// the status, never by replaying the launch or a command from the viewer.
export async function desktop(profile: string, action?: Action) {
  const control = new AbortController()
  const time = window.setTimeout(() => control.abort(), action ? 28000 : 13000)
  try {
    const response = await fetch('/api/desktop?p=' + encodeURIComponent(profile), {
      method: action ? 'POST' : 'GET',
      headers: { 'X-Rayro': 'studio', 'Content-Type': 'application/json' },
      body: action ? JSON.stringify(action) : undefined,
      signal: control.signal,
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    })
    if (response.status === 401) auth.value = false
    const raw = await response.json().catch(() => undefined)
    const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<Status> & { error?: string }
    if (!response.ok)
      throw Object.assign(Error(data.error || 'Studio isn’t answering.'), { status: response.status })
    if (
      !data.phase ||
      !['open', 'occupied', 'preparing', 'closing', 'off'].includes(data.phase) ||
      (['open', 'preparing', 'closing'].includes(data.phase) &&
        (!data.ticket || !Number.isSafeInteger(data.until)))
    )
      throw Error('Incomplete session status.')
    return data as Status
  } catch (e) {
    if (control.signal.aborted) throw Error('Studio takes too long to answer.')
    throw e
  } finally {
    clearTimeout(time)
  }
}
