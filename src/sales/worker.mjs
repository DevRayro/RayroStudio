import {Ledger, analyze, csvReport, group, sale} from './core.mjs'
import {readSales, backup} from './files.mjs'
let ledger = new Ledger(), db, result, stats
const done = tx => new Promise((resolve,reject) => {
  tx.oncomplete = resolve
  tx.onabort = tx.onerror = () => reject(tx.error || Error('Base locale indisponible.'))
})
async function load() {
  db = await new Promise((resolve,reject) => {
    const req = indexedDB.open('rayrostudio-sales-'+group,1)
    req.onupgradeneeded = () => req.result.createObjectStore('transactions',{keyPath:'id'})
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const store = db.transaction('transactions').objectStore('transactions')
  const complete = done(store.transaction)
  function batch(range) {
    const req = store.getAll(range,5000)
    req.onsuccess = () => {
      for (const row of req.result) ledger.index(row)
      if (req.result.length === 5000) batch(IDBKeyRange.lowerBound(req.result.at(-1).id,true))
    }
  }
  batch()
  await complete
  return stats = ledger.metadata()
}
async function ingest(rows) {
  const {added,updated,duplicates,put} = ledger.stage(rows)
  if (put.size) {
    const tx = db.transaction('transactions','readwrite')
    const complete = done(tx)
    const store = tx.objectStore('transactions')
    for (const row of put.values()) store.put(row)
    await complete
    ledger.commit({put})
    stats = ledger.metadata()
  }
  return {added,updated,duplicates}
}

function listing({kind,order,desc,page}) {
  if (!['products','places','recent'].includes(kind)) throw Error('Table inconnue.')
  const rows = result[kind].slice()
  if (order) rows.sort((a,b) => (desc?-1:1)*(order==='name' ? a.name.localeCompare(b.name) : a[order]-b[order]))
  const total = rows.length
  if (page == null) return new Blob([csvReport(rows,kind)],{type:'text/csv;charset=utf-8'})
  return {total,rows:rows.slice(page*12,page*12+12).map(({id,buyer,...r}) => r)}
}
async function run({type,input,id}) {
  if (type === 'load') return load()
  if (type === 'meta') return stats
  if (type === 'reset') {
    const tx = db.transaction('transactions','readwrite')
    const complete = done(tx)
    tx.objectStore('transactions').clear()
    await complete
    ledger = new Ledger()
    result = null
    return stats = ledger.metadata()
  }
  if (type === 'import') {
    const report = {added:0, updated:0, duplicates:0, invalid:0, errors:[]}
    for (const [i,file] of input.files.entries()) {
      postMessage({id,progress:'Lecture de '+file.name+' · '+(i+1)+' / '+input.files.length})
      try {
        const {rows,invalid} = await readSales(file,input.password)
        const changes = await ingest(rows)
        if (input.cloud) {
          // A local CSV can contain a price/location omitted by an older API snapshot.
          report.needsUpload = rows.some(row=>{
            const merged = ledger.rows.get(row.id)
            return !merged || Object.keys(row).some(key=>merged[key]!==row[key])
          })
        }
        report.invalid += invalid
        for (const key of ['added','updated','duplicates']) report[key] += changes[key]
      } catch (e) { report.errors.push(file.name+' — '+e.message) }
    }
    return {stats,report}
  }
  if (type === 'api') {
    const rows = input.map(r=>sale({...r, source:'api'}))
    if (rows.some(r=>r===null)) throw Error('Format Roblox inattendu. Importe le relevé de ventes.')
    const report = await ingest(rows)
    return {stats,report}
  }
  if (type === 'backup') return backup([...ledger.rows.values()],input.password)
  if (type === 'query') {
    result = analyze(ledger,input)
    const {products, places, recent,...summary} = result
    return {...summary,productCount:products.length, leaders:places.slice().sort((a,b)=>b.sales-a.sales).slice(0,4)}
  }
  if (type === 'list') return listing(input)
  if (type === 'csv') return listing({...input,page:null})
  throw Error('Opération de ventes inconnue.')
}
let queue = Promise.resolve()
self.onmessage = ({data}) => {
  queue = queue.then(async () => {
    try { postMessage({id:data.id,value:await run(data)}) }
    catch (e) { postMessage({id:data.id,error:e.message}) }
  })
}
