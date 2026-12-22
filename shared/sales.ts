import { isId, type Sale, type Origin } from './model'
import Papa from 'papaparse'
import { unzipSync } from 'fflate'
const asText = (v: unknown) =>
  v == null || /^(null|undefined|n\/a)$/i.test(String(v)) ? '' : String(v).trim()
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
function channel(s: string): Origin {
  if (/marketplace|catalog/i.test(s)) return 'Marketplace'
  if (/game|experience|place/i.test(s)) return 'Jeu'
  if (/web|^site$/i.test(s)) return 'Site Roblox'
  return 'Autre'
}
export function normalize(raw: any): Sale {
  const d = Object.fromEntries(Object.entries(raw).map(([k, v]) => [key(k), asText(v)]))
  const item = d.assetid || d.item,
    buyer = d.buyeruserid || d.buyer || ''
  const at = d.at ? Number(d.at) : Date.parse(d.dateandtime || d.saledateandtime || d.created || '')
  const net = Number(d.revenue || d.net || 'invalid'),
    price = d.price ? Number(d.price) : null
  const name = (d.assetname || d.name || '').slice(0, 180)
  const status = d.holdstatus || d.status || ''
  if (
    !isId(item) ||
    !name ||
    !Number.isSafeInteger(at) ||
    at < 1104537600000 ||
    at > Date.now() + 86400000 ||
    !Number.isFinite(net) ||
    Math.abs(net) > 1e12 ||
    (price !== null && (!Number.isFinite(price) || price < 0 || price > 1e12)) ||
    (buyer && !isId(buyer))
  )
    throw Error('Vente invalide. Vérifie la date, le montant et les identifiants.')
  const source =
    d.source && ['Jeu', 'Site Roblox', 'Marketplace', 'Autre'].includes(d.source)
      ? (d.source as Origin)
      : channel(d.location || d.salelocation || '')
  const location = d.locationid || d.salelocationid || d.placeid || (d.source ? d.location : '')
  return {
    id: (d.id || d.transactionid || '').slice(0, 90),
    at,
    item,
    buyer,
    name,
    kind: (d.assettype || d.kind || 'Asset').slice(0, 60),
    source,
    location: source === 'Jeu' && isId(location) ? location : '',
    game: source === 'Jeu' ? (d.gamename || d.game || '').slice(0, 140) : '',
    status: /cancel|refund/i.test(status)
      ? 'cancelled'
      : /held|pending/i.test(status)
        ? 'held'
        : /released/i.test(status)
          ? 'released'
          : 'other',
    net,
    price,
  }
}
export function mapTransaction(t: any) {
  const detail = t.details || {},
    loc = t.saleLocation || t.location || detail.saleLocation || {},
    place = loc.place || detail.place || {}
  return normalize({
    id: t.idHash || t.id,
    created: t.created,
    buyer: t.agent?.id,
    item: detail.id || detail.assetId,
    name: detail.name,
    kind: detail.type,
    location:
      loc.type ||
      loc.saleLocationType ||
      t.saleLocationType ||
      (typeof loc === 'string' ? loc : loc.placeId || place.id ? 'Place' : ''),
    locationId: loc.placeId || place.id || loc.id || t.saleLocationId,
    game: loc.placeName || place.name || loc.name,
    net: t.currency?.amount,
    price: detail.price,
    status: typeof t.isPending === 'boolean' ? (t.isPending ? 'Held' : 'Released') : 'Other',
  })
}
export function parseData(name: string, bytes: Uint8Array, group: string): Sale[] {
  if (bytes.length > 40_000_000) throw Error('Fichier trop lourd (40 Mo maximum).')
  const check = (filename: string) => {
    const match = filename.match(/Sales_Group(\d+)/i)
    if (match && match[1] !== group) throw Error('Ce relevé appartient à un autre groupe.')
  }
  check(name)
  if (/\.zip$/i.test(name)) {
    let size = 0
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (!/\.csv$/i.test(f.name) || f.name.startsWith('__MACOSX')) return false
        check(f.name)
        if ((size += f.originalSize) > 40_000_000) throw Error('Archive trop volumineuse.')
        return true
      },
    })
    if (!Object.keys(files).length) throw Error('Aucun relevé CSV dans cette archive.')
    return Object.entries(files).flatMap(([n, v]) => parseData(n, v, group))
  }
  const content = new TextDecoder().decode(bytes).trim()
  if (content.startsWith('{') || content.startsWith('[')) {
    const json = JSON.parse(content)
    return (json.data || json).map(mapTransaction)
  }
  const result = Papa.parse(content, {
    header: true,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
  })
  if (result.errors.length || !result.data.length) throw Error('Le CSV est vide ou mal formé.')
  return result.data.map((r, i) => {
    try {
      return normalize(r)
    } catch {
      throw Error('Ligne ' + (i + 2) + ' illisible dans ' + name + '.')
    }
  })
}
export function escapeCsv(v: any) {
  return (
    '"' +
    String(v ?? '')
      .replace(/^(?=[\s]*[=@+\-])/, "'")
      .replaceAll('"', '""') +
    '"'
  )
}
export const day = (at: number) => new Date(at).toISOString().slice(0, 10)
export function summarize(rows: Sale[]) {
  let net = 0,
    gross = 0,
    held = 0,
    count = 0,
    known = 0,
    released = 0
  const buyers = new Map<string, number>(),
    days = new Set<string>()
  for (const s of rows) {
    if (s.status === 'cancelled') continue
    count++
    net += s.net
    if (s.status === 'held') held += s.net
    if (s.status === 'released') released += s.net
    if (s.price !== null) {
      known++
      gross += s.price
    }
    if (s.buyer) buyers.set(s.buyer, (buyers.get(s.buyer) || 0) + 1)
    days.add(day(s.at))
  }
  return {
    net,
    gross,
    held,
    count,
    known,
    released,
    days: days.size,
    buyers: buyers.size,
    repeat: [...buyers.values()].filter((n) => n > 1).length,
    average: count ? net / count : 0,
  }
}
export function by<T>(list: T[], fn: (v: T) => string) {
  const result = new Map<string, T[]>()
  for (const item of list) {
    const k = fn(item)
    if (!result.has(k)) result.set(k, [])
    result.get(k)!.push(item)
  }
  return result
}
