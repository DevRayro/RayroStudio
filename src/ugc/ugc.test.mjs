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
local Vector3 = {new=function(x,y,z) return setmetatable({X=x,Y=y,Z=z},{__sub=function(a,b) return a.Z-b.Z end}) end}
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
local utf8 = {offset=function(s,n) return n <= #s and n or nil end}
${code.slice(0,code.indexOf('local toolbar ='))}
local function node(kind,name,parent)
    local obj = {Name=name,Parent=parent,Archivable=true}
    function obj:IsA(c) return c==kind or (kind=="Part" and c=="BasePart") or (kind=="Weld" and c=="JointInstance") end
    function obj:IsDescendantOf(ancestor)
        local p=self.Parent
        while p do if p==ancestor then return true end p=p.Parent end
        return false
    end
    function obj:FindFirstChild(n) return self[n] end
    function obj:FindFirstChildOfClass(c) return self[c] end
    return obj
end
local function make(name,z,y,parent,welded)
    local obj = node("Accessory",name,parent)
    local h = node("Part","Handle",obj)
    h.Position=Vector3.new(welded and -0.5 or -8.5,y,z)
    h.CFrame=z
    h.FaceCenterAttachment=node("Attachment","FaceCenterAttachment",h)
    h.SpecialMesh=node("SpecialMesh","Mesh",h)
    h.SpecialMesh.MeshId="rbxassetid://140564478967458"
    h.SpecialMesh.TextureId="untouched"
    if welded then
        h.AccessoryWeld=node("Weld","AccessoryWeld",h)
        function h.AccessoryWeld:Destroy() h.AccessoryWeld=nil end
    end
    function h:GetChildren() return {h.FaceCenterAttachment,h.SpecialMesh,h.AccessoryWeld} end
    obj.Handle=h
    local conf=node("Configuration","ThumbnailConfiguration",obj)
    conf.ThumbnailCameraValue=node("CFrameValue","ThumbnailCameraValue",conf)
    conf.ThumbnailCameraValue.Value={GetComponents=function() return 0,0,17.98680877685547,0.999815702,-0.000372227,0.019193834,0,0.999812007,0.019389393,-0.01919744,-0.01938582,0.99962777 end}
    conf.ThumbnailCameraTarget=node("ObjectValue","ThumbnailCameraTarget",conf)
    obj.ThumbnailConfiguration=conf
    function obj:GetDescendants() return {h,conf,h.AccessoryWeld} end
    function obj:Clone() return make(name,z,y,nil,welded) end
    return obj
end
local oldest=make("Archive",-2,7,node("Folder","old",workspace),false)
local rig=node("Model","RIG",workspace)
local face=make("Jinshi",0,4.5,rig,true)
local hair=make("Hair",0,3.8,rig,true)
hair.Handle.SpecialMesh.MeshId="rbxassetid://71766673956848"
local descendants={oldest,face,hair}
function workspace:GetDescendants() return descendants end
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
assert(rightmost()==face)
assert(not pcall(checkTemplate,oldest) and not pcall(checkTemplate,hair))
local result=createCopy(face,meta,image,function() end)
assert(result.Name=="Test" and result.Handle.SpecialMesh.TextureId=="rbxassetid://1234567")
assert(result.Parent==workspace and result.Handle.CFrame==1 and not result.Handle.AccessoryWeld)
assert(face.Handle.AccessoryWeld and face.Handle.SpecialMesh.TextureId=="untouched")
assert(cameraTarget(result).Value==result.Handle and cameraTarget(face).Value==nil)
assert(service.selected==result)
local newest=make("Test",4.000001,7,workspace,false)
local above=make("Upper",4.00001,8.21,workspace,false)
local earlier=make("Previous",1,7,workspace,false)
descendants={oldest,face,hair,above,newest,earlier}
assert(rightmost()==newest)
local second=createCopy(newest,meta,nil,function() end)
assert(second.Name=="Test (2)" and math.abs(second.Handle.CFrame-7)<0.001)
newest.ThumbnailConfiguration.ThumbnailCameraValue.Value={GetComponents=function() return 0,0,13 end}
assert(not pcall(checkTemplate,newest) and rightmost()==above)
face.ThumbnailConfiguration=nil
descendants={oldest,face,hair}
assert(not pcall(rightmost))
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
