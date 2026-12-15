import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { DEFAULT_GROUP, packageJob, parseJob, pngInfo, localTime, timeValue, scheduleLabel, fileBase, calendarEvent } from './model.mjs'
import { uploadTexture, receiveTransfer } from './cloud.js'
const tiny = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const groupId = DEFAULT_GROUP
const date = new Date('2026-12-24T11:23:00Z').valueOf()
const job = { id:crypto.randomUUID(), name:'Masque Étoile', description:'Ligne 1\nLigne 2', createdAt:date-1000, scheduledAt:date, groupId, width:1, height:1, price:85, textureId:'', png:'data:image/png;base64,'+tiny }
const pixels = new Uint8ClampedArray([10,0,254,127])

test('UGC • entête UTF-8 et RGBA brut, ID Image sans pixels', async () => {
  const blob = packageJob(job,pixels)
  const buf = Buffer.from(await blob.arrayBuffer())
  const n = buf.indexOf(10,7)
  assert.equal(buf.subarray(0,7).toString(),'RAYRO1\n')
  const meta = JSON.parse(buf.subarray(7,n))
  const {png,...expected} = job
  assert.deepEqual(meta,expected)
  assert.deepEqual([...buf.subarray(n+1)],[...pixels])
  const ready = await packageJob({...job,textureId:'987654321'}).text()
  assert.equal(ready.split('\n').length,3)
  assert.equal(JSON.parse(ready.split('\n')[1]).textureId,'987654321')
  assert.throws(() => packageJob(job,new Uint8Array(2)))
})
test('UGC • limite avant décodage, champs bornés et nettoyage', () => {
  const bytes = Buffer.from(tiny,'base64')
  assert.deepEqual(pngInfo(bytes),{width:1,height:1})
  bytes.writeUInt32BE(1025,16)
  assert.throws(() => pngInfo(bytes))
  assert.throws(() => pngInfo(new Uint8Array(64)))
  assert.deepEqual(parseJob({...job,secret:'ignored'}),job)
  for (const bad of [{name:''},{groupId:'0'},{textureId:'1.htm'},{id:'../test'},{width:2048},{price:-1},{scheduledAt:'soon'},{png:''},{png:'javascript:foo'},{description:'a'.repeat(1001)}]) {
    assert.throws(() => parseJob({...job,...bad}))
  }
  assert.equal(fileBase({name:'../../Étoile ⭐ 7'}),'Étoile-7')
})
test('UGC • conversion locale et rappel conforme avec accents', () => {
  assert.equal(timeValue(localTime(date)),date)
  assert.equal(timeValue(''),0)
  assert.throws(() => timeValue('pas une date'))
  assert.equal(scheduleLabel(job,date-1),'Prévu')
  assert.equal(scheduleLabel(job,date),'Prêt')
  const ics = calendarEvent({...job,name:'É'.repeat(46)+',X'},date)
  assert.match(ics,/DTSTART:20261224T112300Z/)
  assert.match(ics,/TRIGGER:-PT15M/)
  assert.ok(ics.includes('\\,X'))
  assert.ok(ics.split('\r\n').every(line => Buffer.byteLength(line) <= 75))
})
const origin = 'https://studio.example'
const endpoint = origin + '/api/ugc/texture'
const env = {ROBLOX_ASSETS_KEY:'mock-key'}
async function post({creator=groupId,site=origin,bytes=Buffer.from(tiny,'base64')}={}) {
  const body = new FormData()
  body.append('name',job.name)
  body.append('groupId',creator)
  body.append('file',new Blob([bytes],{type:'image/png'}),'preview.png')
  const r = new Request(endpoint,{method:'POST',headers:{origin:site},body})
  r.headers.set('content-length',String((await r.clone().arrayBuffer()).byteLength))
  return r
}
test('UGC • aucun appel à Roblox si origine, groupe ou PNG invalide', async t => {
  const spy = t.mock.method(globalThis,'fetch',async () => { throw Error('Aucun réseau autorisé') })
  assert.equal((await uploadTexture(await post(),{})).status,503)
  assert.equal((await uploadTexture(await post({creator:'123'}),env)).status,403)
  assert.equal((await uploadTexture(await post({site:'https://example.org'}),env)).status,403)
  assert.equal((await uploadTexture(await post({bytes:Buffer.from('abc')}),env)).status,400)
  assert.equal((await uploadTexture(new Request(endpoint+'/bad%2Froute'),env)).status,400)
  assert.equal(spy.mock.callCount(),0)
})
test('UGC • création Open Cloud simulée, suivi et filtrage du résultat', async t => {
  const spy = t.mock.method(globalThis,'fetch',async (uri,opts) => {
    assert.equal(opts.headers['x-api-key'],env.ROBLOX_ASSETS_KEY)
    if (opts.method === 'POST') {
      assert.equal(uri,'https://apis.roblox.com/assets/v1/assets')
      const data = JSON.parse(opts.body.get('request'))
      assert.equal(data.assetType,'Image')
      assert.equal(data.creationContext.creator.groupId,groupId)
      assert.equal(opts.body.get('fileContent').type,'image/png')
      return Response.json({path:'operations/bar_123-abc'})
    }
    assert.equal(uri,'https://apis.roblox.com/assets/v1/operations/bar_123-abc')
    return Response.json({done:true,response:{assetId:'1234',assetType:'Image',creationContext:{creator:{groupId}},moderationResult:{moderationState:'Approved'},secret:'hidden'}})
  })
  const created = await uploadTexture(await post(),env)
  assert.equal(created.status,202)
  const {operation} = await created.json()
  assert.equal(operation,'bar_123-abc')
  const result = await uploadTexture(new Request(endpoint+'/'+operation),env)
  assert.deepEqual(await result.json(),{textureId:'1234',moderation:'Approved'})
  assert.equal(spy.mock.callCount(),2)
})
test('UGC • le proxy ne retransmet pas les erreurs sensibles', async t => {
  t.mock.method(globalThis,'fetch',async () => new Response('private',{status:429}))
  const result = await uploadTexture(new Request(endpoint+'/abc'),env)
  assert.equal(result.status,429)
  assert.doesNotMatch(await result.text(),/private|mock-key/)
})
const luajit = spawnSync('luajit',['-v'])
test('UGC • exécution simulée du plugin Lua, modèles, onglet OLD et miniature', {skip:luajit.status !== 0}, async () => {
  const code = readFileSync(new URL('./RayroUGC.lua',import.meta.url),'utf8')
  const buf = Buffer.from(await packageJob(job,pixels).arrayBuffer())
  const luaString = [...buf].map(n=>'\\'+String(n).padStart(3,'0')).join('')
  const lua = `
local plugin = true
local game, service = {}, {}
function game:GetService(_) return service end
local Vector2 = {new=function(x,y) return x+y end,zero=0}
local Vector3 = {new=function(x,y,z) return x end}
local buffer = {fromstring=function(s) return s end}
local Enum = {FinishRecordingOperation={Commit="commit",Cancel="cancel"}, AssetCreatorType={Group=1}, AssetType={Image=1}, CreateAssetResult={Success=true}}
function service:JSONDecode(raw)
    assert(raw:find("Masque Étoile"))
    return {name="Test",description="ABC",scheduledAt=0,groupId="138785748",width=1,height=1,textureId=""}
end
function service:CreateEditableImage() return self end
function service:WritePixelsBuffer(_,_,raw) assert(#raw==4 and raw:byte(3)==254) end
function service:CreateAssetAsync(_,_,opts) assert(opts.CreatorId==138785748); return true,1234567 end
function service:IsEdit() return true end
function service:TryBeginRecording() return "rec" end
function service:FinishRecording(rec,op) assert(rec=="rec" and op=="commit") end
function service:Set(subject) self.selected = subject[1] end
local workspace = {}
local function make(name,x,parent)
    local obj = {Name=name,Parent=parent,Archivable=true}
    local h = {Name="Handle",Position={X=x},Size={X=1},CFrame=x,Archivable=true,TextureID="untouched"}
    function h:IsA(kind) return kind=="BasePart" or kind=="MeshPart" end
    function h:FindFirstChildOfClass() return nil end
    obj.Handle=h
    obj.ThumbnailConfiguration={ThumbnailCameraValue=777,ThumbnailCameraTarget=888,FindFirstChild=function(self,k) return self[k] end}
    function obj:IsA(kind) return kind=="Accessory" end
    function obj:IsDescendantOf(_) return true end
    function obj:FindFirstChild(n) return self[n] end
    function obj:GetDescendants() return {h} end
    function obj:Clone() return make(name,x,nil) end
    return obj
end
local oldest=make("OLD mask",90,{Name="OLD"})
local first=make("old",1,workspace)
local newest=make("latest",4,workspace)
function workspace:GetDescendants() return {oldest,newest,first} end
${code.slice(0,code.indexOf('local toolbar ='))}
local responses = 0
function service:RequestAsync(opts)
    responses = responses + 1
    local expected = responses == 1 and "https://studio.rayro.moe" or "http://127.0.0.1:4173"
    assert(opts.Url == expected .. "/api/ugc/receive" and opts.Method == "GET")
    assert(opts.Headers["X-Rayro-Code"] == string.rep("a",32))
    return {Success=true,StatusCode=200,Body="${luaString}"}
end
assert(not pcall(receiveJob,"https://other.invalid"))
local raw = receiveJob("R-AAAAAAAA-AAAAAAAA-AAAAAAAA-AAAAAAAA")
assert(receiveJob("L-" .. string.rep("a",32)) == raw)
local meta,image=unpackJob(raw)
assert(rightmost()==newest)
assert(not pcall(checkTemplate,oldest))
local result=createCopy(newest,meta,image,function() end)
assert(result.Name=="Test" and result.Handle.TextureID=="rbxassetid://1234567")
assert(result.Handle.CFrame==7 and newest.Handle.TextureID=="untouched")
assert(result.ThumbnailConfiguration.ThumbnailCameraValue==777)
assert(service.selected==result)
newest.ThumbnailConfiguration=nil
assert(not pcall(checkTemplate,newest))
`
  const sim = spawnSync('luajit',['-'],{input:lua,encoding:'utf8'})
  assert.equal(sim.status,0,sim.stderr)
  const syntax = spawnSync('luajit',['-e','assert(loadstring(io.read("*a")))'],{input:code,encoding:'utf8'})
  assert.equal(syntax.status,0,syntax.stderr)
})

test('UGC • code à durée limitée, isolé de la file et du domaine', async () => {
  const values = new Map()
  const configuration = { JOBS:{
    put:async(k,v,options) => values.set(k,{v,...options}),
    getWithMetadata:async(k,type) => {
      assert.equal(type,'stream')
      const row = values.get(k)
      return row ? {metadata:row.metadata,value:new Blob([row.v]).stream()} : {value:null}
    }
  }}
  const create = async blob => uploadTexture(new Request(origin+'/api/ugc/transfer',{
    method:'POST',headers:{origin,'content-length':String(blob.size)},body:blob
  }),configuration)
  const read = (code, host=origin) => receiveTransfer(new Request(host+'/api/ugc/receive',{
    headers:{'X-Rayro-Code':code}
  }),configuration)
  const binary = packageJob(job,pixels)
  const corrupt = new Blob([binary,'oops'],{type:binary.type})
  assert.equal((await create(corrupt)).status,400)
  const response = await create(binary)
  const {code,expires} = await response.json()
  assert.equal(response.status,201)
  assert.ok(expires>Date.now()+590000 && expires<=Date.now()+600000)
  assert.match(code,/^[a-f0-9]{32}$/)
  assert.equal(values.size,1)
  const [[key,row]] = values
  assert.ok(!key.includes(code) && !key.includes(job.id))
  assert.equal(row.expirationTtl,600)
  const retrieved = await read(code)
  assert.equal(retrieved.status,200)
  assert.ok(retrieved.headers.get('cache-control').includes('no-store'))
  assert.deepEqual(await retrieved.arrayBuffer(),await binary.arrayBuffer())
  assert.equal((await read('invalid')).status,404)
  assert.equal((await read(code,'https://different.example')).status,404)
  row.metadata.expires = Date.now()-1
  assert.equal((await read(code)).status,404)
  const packedID = packageJob({...job,textureId:'987654321'})
  const result = await create(packedID)
  assert.equal(result.status,201)
  const next = await result.json()
  assert.notEqual(code,next.code)
  assert.deepEqual(await (await read(next.code)).arrayBuffer(),await packedID.arrayBuffer())
})

test('UGC • limite de rafale par IP sans lecture de données', async () => {
  const req = new Request(origin+'/api/ugc/receive',{headers:{'CF-Connecting-IP':'test-ip'}})
  const conf = {JOBS:{}}
  for (let i=0;i<30;++i) assert.equal((await receiveTransfer(req,conf)).status,404)
  assert.equal((await receiveTransfer(req,conf)).status,429)
})
