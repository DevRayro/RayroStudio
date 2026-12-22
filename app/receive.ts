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
  'Partage non reconnu. Choisis jusqu’à 12 images ou 12 relevés (48 Mo au total), ou un lien direct du catalogue.'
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
  if (!media) throw Error('Ce partage a expiré. Utilise à nouveau Partager sur ton appareil.')
  if (media.reports?.length) return { files: [], input: '', reports: media.reports }
  if (media.files?.length) return { files: media.files, input: '' }
  const input = commonLink(media.text)
  if (!input)
    throw Error(
      'Aucun ID lisible. Dans Roblox, ouvre la fiche puis copie son adresse qui contient /catalog/ ou /users/.',
    )
  return { files: [], input }
}
