import { sources } from './imports'

const scope = '/reception/'

// Scope only covers Android share navigations. Every normal page, private
// asset, API endpoint and Studio screen bypasses this service worker.
export async function registerSharing() {
  if (!('serviceWorker' in navigator) || !isSecureContext) return
  return navigator.serviceWorker.register(scope + 'relay.js', { scope, updateViaCache: 'none' })
}

export type Shared = { files: File[]; input: string; reports?: File[] }
export function commonLink(text: string): string {
  if (
    !text ||
    text.length > 4096 ||
    /ROBLOSECURITY|WARNING:-DO|#acces=|[?&](?:access_token|auth|token)=/i.test(text)
  )
    return ''
  const cleaned = text.trim()
  const normalize = (entry: string) =>
    sources(entry)
      .map((p) => (p.type === 'item' ? p.id : p.type === 'username' ? '@' + p.id : p.type + ':' + p.id))
      .join(' ')
  try {
    return normalize(cleaned)
  } catch {}
  // Incoming share messages may have a title and tracking codes. Keep only
  // explicit Roblox links in that case, never standalone numbers in a caption.
  const urls = Array.from(
    cleaned.matchAll(/(?:^|[\s([{«"'])(https:\/\/[^\s<>"'«»]+|rbxassetid:\/\/[0-9]+)/giu),
    (x) => x[1].replace(/[}\]),;.!?]+$/g, ''),
  )
  if (!urls.length) return ''
  try {
    return normalize(urls.join(' '))
  } catch {
    return ''
  }
}

const incompatible =
  'Unrecognized sharing. Choose up to 12 images or 12 readings (48 MB in total), or a direct link to the catalogue.'
export async function receive(key: string): Promise<Shared> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(key) || !('serviceWorker' in navigator))
    throw Error(incompatible)
  const worker = (await navigator.serviceWorker.getRegistration(scope))?.active
  if (!worker || new URL(worker.scriptURL).pathname !== scope + 'relay.js') throw Error(incompatible)
  const channel = new MessageChannel()
  const media = await new Promise<{ files: File[]; reports?: File[]; text: string } | null>((resolve) => {
    const timeout = setTimeout(() => resolve(null), 5000)
    channel.port1.onmessage = (evt) => {
      clearTimeout(timeout)
      resolve(evt.data)
    }
    channel.port1.onmessageerror = () => {
      clearTimeout(timeout)
      resolve(null)
    }
    worker.postMessage({ action: 'receive', key }, [channel.port2])
  }).finally(() => channel.port1.close())
  if (!media) throw Error('This sharing has expired. Use Share again on your device.')
  if (media.reports?.length) return { files: [], input: '', reports: media.reports }
  if (media.files?.length) return { files: media.files, input: '' }
  const input = commonLink(media.text)
  if (!input)
    throw Error(
      'No readable ID. In Roblox, open the form and then copy its address which contains /catalog/ or /users/.',
    )
  return { files: [], input }
}
