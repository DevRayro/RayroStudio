// The transaction hash is deliberately kept as a string (it is not a numeric ID).
export const group = '138785748'
export const day = 86400000
export const date = ms => new Date(ms).toISOString().slice(0, 10)
const clean = v => v == null || /^null$/i.test(v) ? '' : String(v).trim()
const numeric = v => clean(v) === '' ? null : Number(String(v).replace(',', '.'))
const validId = v => /^\d{1,20}$/.test(v)
const fold = v => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export function sale(raw) {
  const id = clean(raw.id), asset = clean(raw.asset), buyer = clean(raw.buyer)
  const time = typeof raw.time === 'number' ? raw.time : Date.parse(clean(raw.time))
  const net = numeric(raw.net), price = numeric(raw.price)
  if (!id || id.length > 200 || !validId(asset) || !Number.isFinite(time) || time < Date.UTC(2005, 0) || time > Date.UTC(2100, 0) ||
      !Number.isSafeInteger(net) || (price != null && !Number.isSafeInteger(price))) return null
  return {id, alternate:clean(raw.alternate).slice(0,200), asset, time, net, price, buyer: validId(buyer) ? buyer : '',
    name: clean(raw.name).slice(0, 350) || asset, type: clean(raw.type).slice(0, 90),
    channel: clean(raw.channel).slice(0, 80), place: clean(raw.location)==='7041939546' ? 'Catalog Avatar Creator' : clean(raw.place).slice(0,350) || (validId(clean(raw.location)) ? 'Lieu #'+raw.location : ''),
    source: raw.source === 'api' ? 'api' : 'csv'}
}

export function* records(csv, sep) {
  let quoted = false, v = '', row = []
  for (let i = 0; i < csv.length; ++i) {
    const c = csv[i]
    if (c === '"') {
      if (quoted && csv[i+1] === '"') { v += '"'; i++ }
      else if (quoted || v === '') quoted = !quoted
      else v += c
    } else if (!quoted && (c === sep || c === '\r' || c === '\n')) {
      row.push(v)
      v = ''
      if (c !== sep) {
        if (row.length > 1 || row[0].trim()) yield row
        row = []
        if (c === '\r' && csv[i+1] === '\n') ++i
      }
    } else v += c
  }
  if (quoted) throw Error('Guillemet non fermé dans le CSV.')
  if (row.length || v.trim()) yield [...row,v]
}

export function parseSales(text) {
  const csv = text.replace(/^\uFEFF/, '').trimStart()
  if (/^</.test(csv)) throw Error('Fichier HTML. Télécharge à nouveau le relevé depuis Roblox.')
  const sep = csv.split(/[\r\n]/, 1)[0].match(/[,;\t]/)?.[0] ?? ','
  const it = records(csv, sep)
  const header = (it.next().value || []).map(fold)
  const col = (...keys) => header.findIndex(h => keys.includes(h))
  const id = col('id', 'transaction id', 'idhash'), asset = col('asset id', 'item id'),
    time = col('date and time', 'date', 'created'), net = col('revenue', 'net revenue'),
    name = col('asset name', 'item name'), type = col('asset type', 'item type'),
    channel = col('location'), buyer = col('buyer user id', 'buyer id'),
    location = col('location id'), place = col('universe', 'universe name'), price = col('price')
  if ([id, asset, time, net].includes(-1)) throw Error('Relevé de ventes attendu avec Id, Date and Time, Asset Id et Revenue.')
  const rows = []
  let invalid = 0
  for (const r of it) {
    const item = r.length === header.length && sale({id:r[id], asset:r[asset], time:r[time], net:r[net],
      name:r[name], type:r[type], channel:r[channel], buyer:r[buyer], location:r[location], place:r[place], price:r[price]})
    if (item) rows.push(item)
    else invalid++
  }
  if (!rows.length) throw Error('Le relevé ne contient aucune vente valide.')
  return {rows, invalid}
}

// Different Roblox interfaces occasionally encode a transaction hash differently.
// Never coalesce two different hashes from the same feed based only on amount.
const signature = r => r.buyer ? [r.asset, r.time, r.buyer, r.net].join(':') : ''
export class Ledger {
  rows = new Map()
  signatures = new Map()
  aliases = new Map()
  index(r) {
    this.rows.set(r.id, r)
    if (r.alternate) this.aliases.set(r.alternate, r.id)
    const s = signature(r)
    if (s) this.signatures.set(s, r.id)
  }
  stage(incoming) {
    const put = new Map(), sigs = new Map(), aliases = new Map()
    let added = 0, updated = 0
    for (let r of incoming) {
      const lookup = hash => {
        const key = aliases.get(hash) ?? this.aliases.get(hash) ?? hash
        return put.get(key) ?? this.rows.get(key)
      }
      let prior = lookup(r.id) ?? (r.alternate ? lookup(r.alternate) : null)
      const s = signature(r)
      if (!prior && s) {
        const match = sigs.get(s) ?? this.signatures.get(s)
        const candidate = put.get(match) ?? this.rows.get(match)
        if (candidate && candidate.source !== r.source) prior = candidate
      }
      if (prior) {
        // CSV is authoritative for sale price and location. The live feed may omit both.
        const [main, extra] = prior.source === 'csv' && r.source !== 'csv' ? [prior,r] : [r,prior]
        r = {...main, id:prior.id, alternate:prior.id===r.id ? prior.alternate||r.alternate : r.id, price:main.price ?? extra.price, buyer:main.buyer || extra.buyer,
          type:main.type || extra.type, channel:main.channel || extra.channel, place:main.place || extra.place}
        if (Object.keys(r).every(k => r[k] === prior[k])) continue
        if (!put.has(r.id)) updated++
      } else added++
      put.set(r.id, r)
      if (r.alternate) aliases.set(r.alternate, r.id)
      if (s) sigs.set(s, r.id)
    }
    return {added, updated, duplicates:incoming.length - added - updated, put}
  }
  commit({put}) {
    for (const r of put.values()) {
      const old = this.rows.get(r.id)
      if (old) {
        this.signatures.delete(signature(old))
        if (old.alternate) this.aliases.delete(old.alternate)
      }
      this.index(r)
    }
  }
  metadata() {
    let first = Infinity, last = -Infinity, api = 0
    const types = new Set(), channels = new Set(), months = new Set()
    for (const r of this.rows.values()) {
      first = Math.min(first, r.time)
      last = Math.max(last, r.time)
      months.add(Math.floor(r.time / day))
      if (r.source === 'api') ++api
      if (r.type) types.add(r.type)
      if (r.channel) channels.add(r.channel)
    }
    const monthList = new Set([...months].map(d=>date(d*day).slice(0,7)))
    return {count:this.rows.size, first, last, api, months:[...monthList].sort().reverse(), types:[...types].sort(), channels:[...channels].sort()}
  }
}

const bucket = () => ({sales:0, net:0, buyers:new Set(), gross:0, priced:0, known:0})
function add(total, row) {
  total.sales++
  total.net += row.net
  if (row.buyer) { total.buyers.add(row.buyer); total.known++ }
  if (row.price != null) { total.gross += row.price; total.priced++ }
}
const finish = b => ({...b, buyers:b.buyers.size, average:b.sales ? b.net/b.sales : 0})
const matches = (r, f, q) => (!f.type || r.type === f.type) && (!f.channel || r.channel === f.channel) &&
  (!q || (/^#\d+$/.test(q) ? r.asset===q.slice(1) : r.asset.includes(q) || fold(r.name).includes(q) || fold(r.place).includes(q)))
const startOfDay = ms => Math.floor(ms/day)*day

export function analyze(ledger, f) {
  const start = Date.parse(f.from), end = Date.parse(f.to)+day
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end-start>day*36525) throw Error('Vérifie les dates de la période.')
  const priorStart = 2*start-end, q = fold(f.query || '')
  const total = bucket(), previous = bucket(), products = new Map(), places = new Map(), rows = []
  const days = (end-start)/day, stride = days <= 60 ? 1 : days <= 370 ? 7 : Math.ceil(days/60)
  const series = Array.from({length:Math.ceil(days/stride)}, (_,i) => ({
    from:start+i*day*stride, to:Math.min(start+(i+1)*day*stride,end)-day, sales:0, net:0, covered:false}))
  const hours = Array.from({length:7},()=>Array(24).fill(0))
  const observed = new Set()
  for (const r of ledger.rows.values()) {
    if (r.time < priorStart || r.time >= end) continue
    observed.add(startOfDay(r.time))
    const pt = r.time >= start ? series[Math.floor((r.time-start)/day/stride)] : undefined
    if (pt) pt.covered = true
    if (!matches(r, f, q)) continue
    if (!pt) { add(previous,r); continue }
    rows.push(r)
    add(total,r)
    pt.sales++
    pt.net += r.net
    const d = new Date(r.time)
    hours[(d.getUTCDay()+6)%7][d.getUTCHours()]++
    if (!products.has(r.asset)) products.set(r.asset, {...bucket(), asset:r.asset, time:-Infinity})
    const product = products.get(r.asset)
    if (product.time < r.time) Object.assign(product,{time:r.time, name:r.name, type:r.type || product.type})
    if (!product.type && r.type) product.type = r.type
    add(product,r)
    const source = r.place || ({Game:'Jeu non précisé',Website:'Site Roblox'})[r.channel] || r.channel || 'Non renseigné'
    if (!places.has(source)) places.set(source,{...bucket(), name:source})
    add(places.get(source),r)
  }
  const ranking = items => Array.from(items.values(), finish).sort((a,b) => b.net-a.net || b.sales-a.sales || a.name.localeCompare(b.name))
  const activeDays = [...observed].filter(t=>t>=start).length
  return {total:finish(total), previous:observed.size === days*2 ? finish(previous) : null,
    series, stride, days, activeDays, products:ranking(products), places:ranking(places),
    recent:rows.sort((a,b) => b.time-a.time), hours}
}

export function csvReport(items, kind) {
  const cell = v => {
    const value = String(v ?? '')
    const safe = typeof v === 'string' && /^[\s]*[=+@-]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"','""') + '"'
  }
  const table = kind === 'recent'
    ? [['Date UTC','ID article','Nom','Type','Source','Revenu R$','Prix R$'], ...items.map(r =>
      [new Date(r.time).toISOString(),r.asset,r.name,r.type,r.place||r.channel,r.net,r.price])]
    : [['Nom','ID article','Ventes','Revenus R$','Acheteurs identifiés','R$ par vente'],...items.map(r =>
      [r.name,r.asset,r.sales,r.net,r.buyers,Number(r.average.toFixed(2))])]
  return '\uFEFF' + table.map(r=>r.map(cell).join(';')).join('\r\n')
}
