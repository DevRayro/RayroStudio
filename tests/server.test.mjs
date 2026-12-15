import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { assets, localKV } from '../serve.mjs'
import { packageJob } from '../src/ugc/model.mjs'

// Bundle the production entry with a disposable test identity. No credentials
// or access.js from the actual workspace are needed to run these tests.
const owner = randomBytes(32).toString('base64url')
const publicKey = createHash('sha256').update(owner).digest('hex')
const bundle = await build({
  entryPoints:[fileURLToPath(new URL('../_worker.js', import.meta.url))],
  bundle:true, write:false, format:'esm', target:'es2022', platform:'browser',
  plugins:[{name:'identity', setup(build) {
    build.onResolve({filter:/^\.\/access\.js$/}, () => ({path:'access.js', namespace:'mock'}))
    build.onLoad({filter:/.*/, namespace:'mock'}, () => ({contents:"export const studioPublicKey = '" + publicKey + "'"}))
  }}]
})
const {default:worker} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const origin = 'https://studio.rayro.moe'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'rayro-server-'))
  t.after(() => rm(dir, {recursive:true, force:true}))
  const env = {SYNC:await localKV(join(dir, 'private'))}
  const call = (path, method = 'GET', cookie = '', data, headers = {}) => {
    const binary = data instanceof Uint8Array
    const body = binary ? data : JSON.stringify(data)
    return worker.fetch(new Request(origin + path, {
      method, body, headers:{
        Cookie:cookie, ...(method !== 'GET' && {Origin:origin}),
        'Content-Type':binary ? 'application/octet-stream' : 'application/json', ...headers
      }
    }), env)
  }
  const login = async (password = owner) => {
    const res = await call('/api/session','POST','',{password})
    assert.equal(res.status, 200)
    assert.equal((await res.json()).authenticated, true)
    const cookie = res.headers.get('Set-Cookie')
    assert.match(cookie,/^__Host-rayro=.*HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/)
    assert.ok(!cookie.includes(password))
    return cookie.split(';')[0]
  }
  return {call, login, dir, env}
}

test('Session propriétaire liée à l’origine et révocation du cookie', async t => {
  const {call, login, env} = await fixture(t)
  assert.deepEqual(await (await call('/api/session')).json(), {
    authenticated:false, configured:true, queue:true, uploads:false
  })
  for (const path of ['/api/queue','/api/ugc/texture','/api/sales']) assert.equal((await call(path)).status,401)
  for (const Origin of ['','null','https://other.invalid']) {
    assert.equal((await call('/api/session','POST','',{password:owner},{Origin})).status,403)
  }
  assert.equal((await call('/api/session','POST','',{password:publicKey})).status,401)
  const cookie = await login()
  const changed = cookie.slice(0,-1) + (cookie.endsWith('0') ? '1' : '0')
  assert.equal((await call('/api/queue','GET',changed)).status,401)
  assert.equal((await call('/api/session','DELETE',cookie,undefined,{Origin:'https://other.invalid'})).status,403)
  assert.equal((await call('/api/queue','GET',cookie)).status,200)
  assert.equal((await call('/api/ugc/texture','POST',cookie,{})).status,503)
  assert.match((await call('/api/session','DELETE',cookie)).headers.get('Set-Cookie'), /Max-Age=0/)
  assert.equal((await call('/api/queue','GET',cookie)).status,401)
  delete env.SYNC
  assert.equal((await call('/api/session','POST','',{password:owner})).status,503)
  env.STUDIO_PASSWORD = randomBytes(24).toString('hex')
  assert.equal((await call('/api/session','POST','',{password:owner})).status,401)
  const stateless = await login(env.STUDIO_PASSWORD)
  assert.equal((await call('/api/queue','GET',stateless)).status,503)
  env.STUDIO_PASSWORD = 'changed'
  assert.equal((await call('/api/queue','GET',stateless)).status,401)
})

test('File UGC privée, validation, mise à jour et suppression', async t => {
  const {call, login} = await fixture(t)
  const cookie = await login()
  const path = '/api/queue'
  const read = async () => (await (await call(path,'GET',cookie)).json()).jobs
  const job = {
    id:crypto.randomUUID(), name:'Masque', description:'Été', createdAt:Date.now(), scheduledAt:0,
    price:90, groupId:'138785748', textureId:'555', png:'', width:0, height:0
  }
  assert.deepEqual(await read(),[])
  assert.equal((await call(path,'POST',cookie,{...job,id:'../'})).status,400)
  assert.equal((await call(path,'POST',cookie,{...job,description:'x'.repeat(1001)})).status,400)
  assert.equal((await call(path,'POST',cookie,job,{'Content-Length':String(8 * 1024 * 1024 + 1)})).status,413)
  assert.equal((await call(path,'POST',cookie,job)).status,200)
  assert.deepEqual(await read(),[job])
  const edit = {...job,name:'Motif',textureId:'',width:1,height:1,
    png:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP+5RFLuQAAAABJRU5ErkJggg=='}
  assert.equal((await call(path,'POST',cookie,{...edit,width:2})).status,400)
  assert.equal((await call(path,'POST',cookie,edit)).status,200)
  assert.deepEqual(await read(),[edit])
  assert.equal((await call(path + '/' + job.id,'DELETE',cookie)).status,200)
  assert.deepEqual(await read(),[])
})

test('Coffre opaque, lecture exacte et rejet d’une version obsolète', async t => {
  const {call, login} = await fixture(t)
  const cookie = await login()
  const path = '/api/sales'
  const read = () => call(path,'GET',cookie)
  const first = randomBytes(301)
  const create = {'If-None-Match':'*'}
  assert.equal((await read()).status,404)
  assert.equal((await call(path,'PUT',cookie,first)).status,428)
  assert.equal((await call(path,'PUT',cookie,first,{...create,'Content-Length':'19000000'})).status,413)
  const res = await call(path,'PUT',cookie,first,create)
  assert.equal(res.status,200)
  const tag = res.headers.get('ETag')
  assert.match(tag,/^".+"$/)
  const fetched = await read()
  assert.equal(fetched.headers.get('ETag'),tag)
  assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), first)
  assert.equal((await call(path,'PUT',cookie,first,create)).status,412)
  const second = randomBytes(701)
  assert.equal((await call(path,'PUT',cookie,second,{'If-Match':tag})).status,200)
  assert.equal((await call(path,'PUT',cookie,first,{'If-Match':tag})).status,412)
  assert.deepEqual(Buffer.from(await (await read()).arrayBuffer()), second)
})

test('Un code Studio autorise un seul paquet, sans accès à la file ni aux ventes', async t => {
  const {call, login} = await fixture(t)
  const path = '/api/ugc/transfer', receive = '/api/ugc/receive'
  const blob = packageJob({
    id:crypto.randomUUID(), name:'Masque', description:'Été', createdAt:Date.now(), scheduledAt:0,
    price:90, groupId:'138785748', textureId:'555', png:'', width:0, height:0
  })
  const data = new Uint8Array(await blob.arrayBuffer())
  const headers = {'Content-Length':String(data.byteLength)}
  assert.equal((await call(path,'POST','',data,headers)).status,401)
  assert.equal((await call(receive)).status,404)
  assert.equal((await call(receive,'POST','',data,headers)).status,401)
  const cookie = await login()
  const sent = await call(path,'POST',cookie,data,headers)
  assert.equal(sent.status,201)
  const {code} = await sent.json()
  const key = {'X-Rayro-Code':code}
  assert.match(code,/^[a-f0-9]{32}$/)
  for (const other of ['/api/queue','/api/sales','/api/ugc/texture']) {
    assert.equal((await call(other,'GET','',undefined,key)).status,401)
  }
  const res = await call(receive,'GET','',undefined,key)
  assert.equal(res.status,200)
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()),data)
})

test('Les fichiers privés et le worker sont inaccessibles via les ressources locales', async t => {
  const {dir} = await fixture(t)
  const dist = join(dir,'dist')
  await mkdir(dist)
  await writeFile(join(dist,'index.html'),'studio')
  await writeFile(join(dist,'_worker.js'),'server')
  await writeFile(join(dir,'private','test'),'private')
  await symlink(join(dir,'private','test'), join(dist,'leak'))
  const files = await assets(dist)
  const get = path => files.fetch(new Request(origin + path))
  assert.equal(await (await get('/')).text(),'studio')
  for (const path of ['/_worker.js','/%5fworker.js','/leak','/..%2fprivate%2ftest']) assert.equal((await get(path)).status,404)
})
