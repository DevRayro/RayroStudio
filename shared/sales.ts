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
    game: source === 'Jeu' ? (d.gamename || d.game || d.universe || '').slice(0, 140) : '',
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
export const MAX_REPORT_BYTES = 40_000_000
export function checkReportGroup(filename: string, group: string) {
  const found = [...filename.matchAll(/Sales_Group(\d+)/gi)]
  if (found.some((m) => m[1] !== group)) throw Error('Ce relevé appartient à un autre groupe.')
  return found.length > 0
}
const sensitive = /\.ROBLOSECURITY|DO-NOT-SHARE|WARNING:-|#acces=|[?&](?:access_token|auth|token)=/i
export type ReportFile = { name: string; bytes: Uint8Array; identified: boolean }
export function reportFiles(name: string, bytes: Uint8Array, group: string): ReportFile[] {
  if (bytes.length > MAX_REPORT_BYTES) throw Error('Fichier trop lourd (40 Mo maximum).')
  if (sensitive.test(name))
    throw Error('Fichier refusé. Sélectionne uniquement des relevés de ventes Roblox.')
  const identified = checkReportGroup(name, group)
  if (/\.zip$/i.test(name)) {
    let size = 0
    const sizes = new Map<string, number>()
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (!/\.csv$/i.test(f.name) || /(^|\/)__MACOSX\//.test(f.name)) return false
        checkReportGroup(f.name, group)
        if (sensitive.test(f.name) || sizes.has(f.name))
          throw Error('Le ZIP contient un nom de relevé invalide ou en double.')
        sizes.set(f.name, f.originalSize)
        if (
          !Number.isSafeInteger(f.originalSize) ||
          f.originalSize < 0 ||
          (size += f.originalSize) > MAX_REPORT_BYTES
        )
          throw Error('Archive trop volumineuse.')
        return true
      },
    })
    if (!Object.keys(files).length) throw Error('Aucun relevé CSV dans cette archive.')
    return Object.entries(files).map(([n, v]) => {
      if (sizes.get(n) !== v.byteLength) throw Error('Relevé tronqué dans l’archive.')
      return {
        name: n.split(/[\\/]/).at(-1)!,
        bytes: v,
        identified: identified || checkReportGroup(n, group),
      }
    })
  }
  return [{ name, bytes, identified }]
}
export function parseData(name: string, bytes: Uint8Array, group: string): Sale[] {
  return reportFiles(name, bytes, group).flatMap((file) => parseReport(file, group))
}
export function parseReport({ name, bytes }: ReportFile, group: string): Sale[] {
  const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
  if (sensitive.test(content))
    throw Error('Ce fichier semble contenir un secret. Seuls les relevés de ventes sont acceptés.')
  if (content.startsWith('{') || content.startsWith('[')) {
    let json
    try {
      json = JSON.parse(content)
    } catch {
      throw Error('Le JSON des transactions est illisible.')
    }
    if (json.groupId != null && String(json.groupId) !== group)
      throw Error('Ce relevé appartient à un autre groupe.')
    const data = json.data || json
    if (!Array.isArray(data) || !data.length) throw Error('Le JSON ne contient aucune vente.')
    return data.map((t: any, i: number) => {
      if (t?.groupId != null && String(t.groupId) !== group)
        throw Error('Ce relevé appartient à un autre groupe.')
      try {
        return mapTransaction(t)
      } catch {
        throw Error('Transaction ' + (i + 1) + ' illisible dans le JSON Roblox.')
      }
    })
  }
  const result = Papa.parse(content, {
    header: true,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
  })
  if (result.errors.length || !result.data.length) throw Error('Le CSV est vide ou mal formé.')
  return result.data.map((r, i) => {
    const groupColumn = Object.entries(r as Record<string, unknown>).find(([k]) =>
      ['sellergroupid', 'groupid'].includes(key(k)),
    )
    if (groupColumn && asText(groupColumn[1]) && asText(groupColumn[1]) !== group)
      throw Error('Ce relevé appartient à un autre groupe.')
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
