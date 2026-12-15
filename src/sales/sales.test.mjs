import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import {group,day,date,analyze,parseSales,sale,Ledger,csvReport} from './core.mjs'
import {backup,restore,readSales} from './files.mjs'
import {exchange} from './sync.mjs'
import {normalizeTransaction,page,backoff,api} from './extension/transactions.mjs'

const header = 'Id,Buyer User Id,Date and Time,Location,Location Id,Universe Id,Universe,Asset Id,Asset Name,Asset Type,Hold Status,Revenue,Price'
const source = [header,
  'a,17,2026-01-01T22:00:00.010Z,Game,7041939546,Null,Null,123,"Mask, ""été""",FaceAccessory,Held,27.0,90.0',
  'b,17,2026-01-02T00:00:00.000Z,Website,Null,Null,Null,123,"Mask, ""été""",FaceAccessory,Held,30.0,100.0',
  'c,18,2026-01-02T23:59:59.999Z,Game,880,Null,Null,456,"Blue\nShirt",Shirt,Held,5.0,7.0'
].join('\r\n')
const {rows} = parseSales(source)
function ledger(data=rows) {
  const state=new Ledger()
  state.commit(state.stage(data))
  return state
}
function zip(name,text) {
  // Minimal synthetic one-file ZIP with DEFLATE, like a Roblox sales export.
  const source = Buffer.from(text), compressed = deflateRawSync(source)
  let crc=-1
  for (const byte of source) {
    crc ^= byte
    for (let bit = 0;bit < 8;bit++) crc = (crc>>>1)^((crc&1)?0xedb88320:0)
  }
  const header = Buffer.alloc(30), directory = Buffer.alloc(46), end = Buffer.alloc(22)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(name.length,26)
  directory.writeUInt32LE(0x02014b50)
  directory.writeUInt16LE(8,10)
  directory.writeUInt32LE((~crc)>>>0,16)
  directory.writeUInt32LE(compressed.length,20)
  directory.writeUInt32LE(source.length,24)
  directory.writeUInt16LE(name.length,28)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(1,10)
  end.writeUInt32LE(30+name.length+compressed.length,16)
  return Buffer.concat([header,Buffer.from(name),compressed,directory,Buffer.from(name),end])
}

test('official column order, BOM, quoted fields and invalid lines',()=>{
  const parsed = parseSales('\uFEFF'+source+'\nmalformed,row')
  assert.equal(parsed.invalid,1)
  assert.equal(parsed.rows.length,3)
  assert.equal(parsed.rows[0].name,'Mask, "été"')
  assert.equal(parsed.rows[2].name,'Blue\nShirt')
  assert.equal(parsed.rows[0].place,'Catalog Avatar Creator')
  assert.equal(parsed.rows[2].place,'Lieu #880')
  assert.equal(parsed.rows[1].price,100)
  assert.throws(()=>parseSales('<!doctype html>'),/HTML/)
  assert.throws(()=>parseSales('Item,Revenue\nx,20'),/Relevé de ventes/)
  assert.throws(()=>parseSales(source+'\n"unclosed'),/Guillemet/)
})
test('CSV accepts semicolon decimal commas and refuses invisible missing revenue',()=>{
  const parsed=parseSales('ID;Date;Asset Id;Revenue\n1;2026-01-01;44;33,0\n2;2026-01-01;44;')
  assert.equal(parsed.rows[0].net,33)
  assert.equal(parsed.invalid,1)
})
test('ZIP integrity and group check',async()=>{
  const file=bytes=>new File([bytes],'export.zip')
  const good=zip('Sales_Group'+group+'_2026-01.csv',source)
  assert.deepEqual((await readSales(file(good))).rows,rows)
  const bad = Buffer.from(good)
  bad[bad.length-22-'Sales_Group138785748_2026-01.csv'.length-46+16]^=255
  await assert.rejects(readSales(file(bad)),/endommagé/)
  await assert.rejects(readSales(file(zip('Sales_Group1_2026-01.csv',source))),/japannn/)
})
test('overlapping monthly exports and API enrichment without double-counting',()=>{
  const state = ledger([rows[0]])
  const batch = state.stage([...rows,...rows])
  assert.equal(state.rows.size,1)
  assert.equal(batch.added,2)
  assert.equal(batch.duplicates,4)
  state.commit(batch)
  assert.equal(state.rows.size,3)
  const apiRow = sale({...rows[0],source:'api',id:'hash',type:'',price:null})
  const live = ledger([apiRow])
  const replacement = live.stage(rows)
  assert.equal(replacement.updated,1)
  live.commit(replacement)
  assert.equal(live.rows.size,3)
  assert.equal(live.rows.get('hash').price,90)
  assert.equal(live.stage([apiRow]).added,0)
  assert.equal(live.stage(rows).duplicates,3)
  assert.equal(ledger([...live.rows.values()]).stage(rows).added,0)
  assert.equal(live.stage([{...rows[0],id:'genuine-repeat'}]).added,1)
})
test('aggregates unique buyers, location, daily boundaries and incomplete coverage',()=>{
  const l = ledger()
  const a = analyze(l,{from:'2026-01-02',to:'2026-01-02'})
  assert.equal(a.total.sales,2)
  assert.equal(a.total.buyers,2)
  assert.equal(a.total.net,35)
  assert.equal(a.previous.net,27)
  assert.equal(a.hours[4][23],1)
  assert.equal(a.hours[4][0],1)
  const b = analyze(l,{from:'2026-01-01',to:'2026-01-03'})
  assert.equal(b.total.sales,3)
  assert.equal(b.total.buyers,2)
  assert.equal(b.total.gross,197)
  assert.equal(b.previous,null)
  assert.equal(b.series.length,3)
  assert.equal(b.series[2].covered,false)
  assert.equal(b.places.length,3)
  assert.equal(b.products[0].sales,2)
  const c = analyze(l,{from:'2026-01-01',to:'2026-01-02',channel:'Game',query:'ete'})
  assert.equal(c.total.sales,1)
  assert.equal(c.products.length,1)
})
test('CSV reports omit buyers, safely escape formulas and quotes',()=>{
  const report=csvReport([{...rows[0],name:'=1+1',buyer:'private-buyer',id:'private-id'}],'recent')
  assert.ok(report.includes("'=1+1"))
  assert.ok(!report.includes('private-'))
  assert.ok(csvReport(rows,'recent').includes('""été""'))
})
test('encrypted transfer round-trips and rejects modified/wrong secrets',async()=>{
  const password='sample transfer secret'
  const bytes=new Uint8Array(await (await backup(rows,password)).arrayBuffer())
  assert.deepEqual((await restore(bytes,password)).rows,rows)
  assert.equal(new TextDecoder().decode(bytes).includes('FaceAccessory'),false)
  await assert.rejects(restore(bytes,'invalid password'),/incorrecte/)
  bytes[bytes.length-1]^=1
  await assert.rejects(restore(bytes,password),/endommagée/)
})
test('cloud sends only opaque bytes and uses version preconditions',async()=>{
  let put, tag, body
  const http = async (url,opt) => {
    if(url.endsWith('session')) return Response.json({authenticated:true,queue:true})
    if(opt.method==='PUT') {
      put=opt
      body=opt.body
      tag='"v1"'
      return Response.json({ok:true})
    }
    return body ? new Response(body,{headers:{ETag:tag}}) : new Response(null,{status:404})
  }
  const local = (state) => async (type,input) => {
    if(type==='meta') return state.metadata()
    if(type==='backup') return backup([...state.rows.values()],input.password)
    const decoded=await readSales(input.files[0],input.password)
    const report=state.stage(decoded.rows)
    state.commit(report)
    return {stats:state.metadata(),report:{...report,errors:[]}}
  }
  const password='sample transfer secret'
  await exchange(local(ledger(rows.slice(0,2))),password,http)
  assert.equal(put.headers['If-None-Match'],'*')
  assert.ok(put.body instanceof Blob)
  const second=ledger(rows.slice(2))
  const merged=await exchange(local(second),password,http)
  assert.equal(merged.added,2)
  assert.equal(merged.uploaded,true)
  assert.equal(put.headers['If-Match'],'"v1"')
  assert.equal(second.rows.size,3)
  put=null
  assert.equal((await exchange(local(ledger([])),password,http)).uploaded,false)
  assert.equal(put,null)
  await assert.rejects(exchange(local(ledger([])),'wrong secret phrase',http),/incorrecte/)
  assert.equal(put,null)
})
test('cloud does not write on failed session, missing version or stale ETag',async()=>{
  const password='sample transfer secret'
  const req=async type=>type==='import'?{report:{errors:[],added:2,updated:1,duplicates:0},stats:{count:3}}:new Blob(['abc'])
  const session=()=>Response.json({authenticated:true,queue:true})
  const ok=(_,o)=>o.method==='PUT'?new Response(null,{status:412}):new Response('data',{headers:{etag:'"old"'}})
  await assert.rejects(exchange(req,password,async()=>Response.json({authenticated:false})),/Connecte/)
  await assert.rejects(exchange(req,password,async u=>u.endsWith('session')?session():new Response('data')),/Version/)
  await assert.rejects(exchange(req,password,async(u,o)=>u.endsWith('session')?session():ok(u,o)),/changé/)
})
test('extension minimizes fields and respects server Retry-After',async t=>{
  const tx={created:'2026-01-01T12:00:00Z',idHash:'tx',agent:{id:123,name:'private'},details:{id:137,name:'Mask',type:'Asset'},currency:{amount:26},purchaseToken:'private'}
  const row=normalizeTransaction(tx)
  assert.equal(sale(row).net,26)
  assert.ok(!JSON.stringify(row).includes('private'))
  assert.equal(backoff('120',1),120000)
  assert.equal(backoff(null,3),120000)
  const store={}
  const old=globalThis.chrome
  t.after(()=>{globalThis.chrome=old})
  globalThis.chrome={storage:{session:{get:async()=>store,set:async s=>Object.assign(store,s)}}}
  const mock=t.mock.method(globalThis,'fetch',async(url,opt)=>{
    assert.equal(opt.credentials,'include')
    assert.ok(url.href.startsWith(api+'?'))
    assert.equal(url.searchParams.get('transactionType'),'Sale')
    return new Response(null,{status:429,headers:{'Retry-After':'60'}})
  })
  assert.equal((await page()).wait,60000)
  assert.ok((await page()).wait>55000)
  assert.equal(mock.mock.callCount(),1)
})
test('large repeated imports keep unique rows and sum every day',()=>{
  const start = Date.UTC(2026,1,1)
  const sample=Array.from({length:50000},(_,i)=>({...rows[i%3],id:String(i),time:start+i*60000}))
  const l=ledger(sample)
  assert.equal(l.stage(sample).duplicates,sample.length)
  const a=analyze(l,{from:date(start),to:date(start+89*day)})
  assert.equal(a.total.sales,50000)
  assert.equal(a.series.reduce((t,v)=>t+v.sales,0),50000)
})
test('worker integration with an asynchronous IndexedDB test double, import/reload/export/reset', async t=>{
  const original = Object.fromEntries(['self','indexedDB','postMessage'].map(k=>[k,globalThis[k]]))
  t.after(()=>Object.assign(globalThis,original))
  globalThis.self = globalThis
  const records = new Map()
  globalThis.indexedDB = {open() {
    const req={result:{
      transaction(){
        const tx={objectStore(){
          return {
            transaction:tx,
            getAll(){const q={result:[...records.values()]};queueMicrotask(()=>q.onsuccess());return q},
            put(row){records.set(row.id,structuredClone(row))},
            clear(){records.clear()}
          }
        }}
        setImmediate(()=>tx.oncomplete())
        return tx
      }
    }}
    queueMicrotask(()=>req.onsuccess())
    return req
  }}
  await import('./worker.mjs')
  let id = 0
  const call = (type,input)=>new Promise((resolve,reject)=>{
    globalThis.postMessage=({value,error,progress})=>{
      if (!progress) error ? reject(Error(error)) : resolve(value)
    }
    self.onmessage({data:{id:++id,type,input}})
  })
  assert.equal((await call('load')).count,0)
  const files=[new File([source],'Sales_Group'+group+'_2026-01.csv')]
  assert.equal((await call('import',{files})).report.added,3)
  assert.equal((await call('import',{files})).report.duplicates,3)
  assert.equal(records.size,3)
  assert.deepEqual((await call('meta')).months,['2026-01'])
  const q = await call('query',{from:'2026-01-01',to:'2026-01-02',query:'#123'})
  assert.equal(q.total.sales,2)
  const request = {order:'time',desc:true,kind:'recent',page:0}
  const out = await call('list',request)
  assert.equal(out.total,2)
  assert.equal(out.rows[0].net,30)
  assert.equal(out.rows[0].buyer,undefined)
  assert.ok((await (await call('csv',request)).text()).includes('Mask'))
  await call('reset')
  assert.equal(records.size,0)
  assert.equal((await call('meta')).count,0)
})
