import type { Sale } from '../shared/model'
import { check } from './roblox'

const utf = new TextEncoder()
const to64 = (buf: ArrayBuffer) =>
  btoa(Array.from(new Uint8Array(buf), (n) => String.fromCharCode(n)).join(''))
const from64 = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
export const token = () =>
  to64(crypto.getRandomValues(new Uint8Array(32)).buffer)
    .replaceAll('/', '_')
    .replaceAll('+', '-')
    .replace(/=+$/, '')
export const digest = async (text: string) => to64(await crypto.subtle.digest('SHA-256', utf.encode(text)))
// Ephemeral storage on this one device. The bearer cookie, its verifier and
// the keys for Roblox credentials are never sent back to the editor.
export async function scratchKey(session: string, group: string, space: string | null) {
  check(space === 'montage' || space === 'atelier' || space === 'serie', 'Espace de récupération inconnu.')
  const source = await crypto.subtle.importKey('raw', from64(session), 'HKDF', false, ['deriveBits'])
  const material = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf.encode('Rayro Studio, appareil, v1'),
      info: utf.encode(space + '/' + group),
    },
    source,
    384,
  )
  return { scope: to64(material.slice(0, 16)), key: to64(material.slice(16)) }
}
export async function verifyCode(code: string, expected: string) {
  if (typeof code !== 'string' || code.length > 180 || !expected) return false
  const hash = await digest(code)
  let diff = hash.length ^ expected.length
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0
}
export class Vault {
  private key: Promise<CryptoKey>
  private buyers: Promise<CryptoKey>
  constructor(master: string) {
    this.key = crypto.subtle.importKey('raw', from64(master), 'AES-GCM', false, ['encrypt', 'decrypt'])
    this.buyers = crypto.subtle
      .digest('SHA-256', utf.encode('rayro:buyers:v1:' + master))
      .then((k) => crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
  }
  async seal(s: string, tag: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const b = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: utf.encode(tag) },
      await this.key,
      utf.encode(s),
    )
    return to64(iv.buffer) + '.' + to64(b)
  }
  async unseal(s: string, tag: string) {
    const [iv, b] = s.split('.')
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: from64(iv), additionalData: utf.encode(tag) },
      await this.key,
      from64(b),
    )
    return new TextDecoder().decode(plain)
  }
  async anonymous(group: string, input: Sale) {
    const key = await this.buyers
    const hide = async (s: string) =>
      to64(await crypto.subtle.sign('HMAC', key, utf.encode(group + ':' + s))).slice(0, 22)
    const buyer = input.buyer ? await hide('buyer:' + input.buyer) : ''
    const id = await hide(
      'sale:' +
        (buyer
          ? buyer + ':' + input.at + ':' + input.item
          : input.id || input.at + ':' + input.item + ':' + input.net),
    )
    return { ...input, buyer, id }
  }
}
export function mergeSale(previous: Sale, s: Sale): Sale {
  const located = s.source !== 'Autre' && (!previous.location || s.location)
  return {
    ...s,
    price: s.price ?? previous.price,
    kind: s.kind === 'Asset' ? previous.kind : s.kind,
    source: located ? s.source : previous.source,
    location: s.location || previous.location,
    game: s.game || previous.game,
    status:
      previous.status === 'cancelled' || s.status === 'cancelled'
        ? 'cancelled'
        : previous.status === 'released' || s.status === 'released'
          ? 'released'
          : s.status === 'other'
            ? previous.status
            : s.status,
  }
}
export async function smallBody(req: Request, max = 900000) {
  check(Number(req.headers.get('content-length') || 0) <= max, 'Envoi trop volumineux.', 413)
  const data = await req.arrayBuffer()
  check(data.byteLength <= max, 'Envoi trop volumineux.', 413)
  return data
}
export async function jsonBody(req: Request, max = 900000) {
  check(req.headers.get('content-type')?.includes('application/json'), 'Format de requête invalide.', 415)
  const bytes = await smallBody(req, max)
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes))
    if (value && typeof value === 'object') return value
  } catch {}
  check(false, 'JSON invalide.')
}
