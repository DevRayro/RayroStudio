import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { catalog } from './catalog.js'
import { fetchCatalog, fetchAsset, fetchOutfit } from './catalog-client.js'
import { handleAsset } from './sales/extension/assets.mjs'

const page = 'https://studio.rayro.moe'
const route = (path, env = {}, method = 'GET') => catalog(new Request(page + '/api/' + path, { method }), env)
const location = 'https://sc2.rbxcdn.com/abc?Expires=1000&Signature=test'
const file = new Uint8Array(49837).map((_, i) => i % 256)
const key = 'sample-not-a-real-key'

test('URLs et méthodes arbitraires interdites avant tout accès au réseau', async t => {
  const mock = t.mock.method(globalThis, 'fetch', () => { throw Error('Accès réseau inattendu') })
  for (const bad of ['asset/0', 'asset/1abc', 'asset/-3', 'catalog/1%2F', 'asset/1111111111111111111111', 'user/12']) {
    assert.equal((await route(bad)).status, 400)
  }
  assert.equal((await route('asset/42', {}, 'POST')).status, 405)
  await assert.rejects(handleAsset({ id: '1?url=https://another.site' }))
  await assert.rejects(handleAsset({ id: '1', kind: 'unexpected' }))
  assert.equal(mock.mock.callCount(), 0)
})

test('Un article gratuit conserve son prix et son type même sans miniature', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => url.includes('thumbnails.')
    ? new Response(null, { status: 503 })
    : Response.json({ id: 33, name: 'Chemise', assetType: 11, price: 0 }))
  assert.deepEqual(await (await route('catalog/33', { ROBLOX_READ_KEY: key })).json(), {
    id: '33', typeId: 11, price: 0, name: 'Chemise', thumbnail: null
  })
  for (const { arguments: [, init] } of mock.mock.calls) {
    assert.equal(init.credentials, 'omit')
    assert.deepEqual(init.headers, {})
  }
})

test('Un article hors vente reste sans prix, la miniature doit provenir du CDN', async t => {
  t.mock.method(globalThis, 'fetch', async url => url.includes('thumbnails.')
    ? Response.json({ data: [{ targetId: 44, state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/icon' }] })
    : Response.json({ id: 44, name: 'Visage', assetType: 42, priceStatus: 'OffSale' }))
  const data = await (await route('catalog/44')).json()
  assert.equal(data.price, null)
  assert.equal(data.thumbnail, 'https://tr.rbxcdn.com/icon')
})

test('Open Cloud utilise la clé sur la seule requête initiale, puis décompresse le fichier', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => url === location
    ? new Response(gzipSync(file))
    : Response.json({ location, assetTypeId: 4 }))
  const res = await route('asset/82987757', { ROBLOX_READ_KEY: key })
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), file)
  const [delivery, cdn] = mock.mock.calls.map(x => x.arguments)
  assert.equal(delivery[0], 'https://apis.roblox.com/asset-delivery-api/v1/assetId/82987757')
  assert.equal(delivery[1].headers['x-api-key'], key)
  assert.equal(delivery[1].redirect, 'manual')
  assert.equal(cdn[1].redirect, 'manual')
  assert.equal(cdn[1].credentials, 'omit')
  assert.deepEqual(cdn[1].headers, {})
})

test('L’extension ne transmet que les octets et ignore toute clé venant de la page', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => url === location
    ? new Response(file)
    : Response.json({ location, assetTypeId: 42 }))
  const response = await handleAsset({ id: '42', key, signedIn: false })
  assert.deepEqual(Object.keys(response), ['encoded'])
  assert.deepEqual(Buffer.from(response.encoded, 'base64'), Buffer.from(file))
  const [delivery, cdn] = mock.mock.calls.map(x => x.arguments)
  assert.equal(delivery[0], 'https://assetdelivery.roblox.com/v1/assetId/42')
  assert.equal(delivery[1].credentials, 'include')
  assert.deepEqual(delivery[1].headers, {})
  assert.equal(cdn[1].credentials, 'omit')
})

test('Rejet des adresses hors CDN, des places et des gros objets', async t => {
  let payload
  const mock = t.mock.method(globalThis, 'fetch', async url => url === location
    ? new Response(file, { headers: { 'content-length': 20 * 1024 * 1024 } })
    : Response.json(payload))
  for (const url of ['http://tr.rbxcdn.com/a', 'https://tr.rbxcdn.com.example.com', 'https://tr.rbxcdn.com@evil.com/', 'https://127.0.0.1/', 'https://sc2.rbxcdn.com:8080/a']) {
    payload = { location: url, assetTypeId: 4 }
    assert.equal((await route('asset/22')).status, 502)
  }
  payload = { location, assetTypeId: 9 }
  assert.equal((await route('asset/22')).status, 422)
  assert.equal(mock.mock.callCount(), 6)
  payload = { location, assetTypeId: 4 }
  assert.equal((await route('asset/22')).status, 413)
})

test('Une limite Roblox est respectée et les erreurs amont ne sont pas publiées', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(key, { status: 429, headers: { 'retry-after': '32' } }))
  const res = await route('asset/11')
  assert.equal(res.status, 429)
  assert.equal(res.headers.get('retry-after'), '32')
  assert.ok(!(await res.text()).includes(key))
  assert.equal(mock.mock.callCount(), 1)
})

test('Profil et tenue v4 conservent le teint et le torse, dédupliquent et excluent les animations', async t => {
  const model = {
    name: 'Look', bodyColors: { headColor: 'ffeecc' },
    assets: [
      { id: 86499666, assetType: { id: 27 } },
      { id: 42, assetType: { id: 41 } },
      { id: 42, assetType: { id: 41 } },
      { id: 43, assetType: { id: 11 } },
      { id: 44, assetType: { id: 61 } }
    ]
  }
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('avatar/users/123?selectionTypes=AvatarModel')) return Response.json({ avatarModel: model })
    if (url.endsWith('outfits/123/details?selectionTypes=OutfitModel')) return Response.json({ outfitModel: model })
    throw Error('URL inattendue')
  })
  for (const kind of ['avatar', 'outfit']) {
    assert.deepEqual(await (await route(kind + '/123')).json(), {
      ids: ['42', '43'], skin: '#ffeecc', torso: 'woman', name: 'Look', skipped: 1
    })
  }
})

test('Le client reconnaît une réponse API et rejette un mauvais identifiant', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === '/api/asset/1') return new Response(file, { headers: { 'Content-Type': 'application/octet-stream' } })
    return Response.json({ ids: ['22'] })
  })
  assert.deepEqual(new Uint8Array(await (await fetchAsset('1')).arrayBuffer()), file)
  assert.equal((await fetchCatalog('2a')).status, 400)
  assert.deepEqual(await fetchOutfit('avatar', 777), { ids: ['22'] })
  await assert.rejects(fetchOutfit('asset', 777))
})
