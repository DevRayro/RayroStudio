// Private import only. Point this tool at the creator’s Studio content and their two torso files.
// The output is stored behind the signed-in media endpoint, never inside dist or the repository.
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import draco from 'draco3d'
import assert from 'node:assert/strict'
const [studio, extra, output, limbs] = process.argv.slice(2)
if (!output)
  throw Error(
    'node scripts/pack-r6.mjs <Studio/content> <torso folder> <private output> <private limbs directory>',
  )
const d = await draco.createDecoderModule()
function fromStudio(name) {
  const data = Buffer.isBuffer(name) ? name : fs.readFileSync(join(studio, 'avatar', name + '.mesh'))
  if (data.toString('ascii', 0, 12) === 'version 1.01') {
    const [header, n, body] = data.toString('ascii').split(/\r?\n/, 3)
    const attrs = Array.from(body.matchAll(/\[([^\]]+)\]/g), (m) => m[1].split(',').map(Number))
    assert.equal(attrs.length, Number(n) * 9)
    const vertices = Array.from({ length: Number(n) * 3 }, (_, i) => [
      ...attrs[3 * i],
      ...attrs[3 * i + 1],
      attrs[3 * i + 2][0],
      1 - attrs[3 * i + 2][1],
    ])
    return { vertices, indices: vertices.map((_, i) => i) }
  }
  assert.equal(data.toString('ascii', 0, 13), 'version 2.00\n')
  const header = 13 + data.readUint16LE(13)
  const stride = data[15],
    size = data[16],
    nv = data.readUint32LE(17),
    nf = data.readUint32LE(21)
  assert(stride >= 32 && size === 12 && header + nv * stride + nf * size <= data.length)
  const vertices = Array.from({ length: nv }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => data.readFloatLE(header + i * stride + j * 4)),
  )
  const indices = Array.from({ length: nf * 3 }, (_, i) => data.readUint32LE(header + nv * stride + i * 4))
  return { vertices, indices }
}
function fromTorso(name) {
  const data = fs.readFileSync(join(extra, name + '.mesh'))
  assert.equal(data.toString('ascii', 0, 21), 'version 7.00\nCOREMESH')
  const source = data.subarray(33, 33 + data.readUInt32LE(29))
  assert.equal(source.toString('ascii', 0, 5), 'DRACO')
  const decoder = new d.Decoder(),
    db = new d.DecoderBuffer(),
    mesh = new d.Mesh(),
    attr = new d.DracoFloat32Array(),
    face = new d.DracoInt32Array()
  try {
    db.Init(new Int8Array(source), source.length)
    const status = decoder.DecodeBufferToMesh(db, mesh)
    assert(status.ok(), status.error_msg())
    const vertices = Array.from({ length: mesh.num_points() }, () => [])
    for (const [id, dims] of [
      [0, 3],
      [1, 3],
      [2, 2],
    ]) {
      const ref = decoder.GetAttributeByUniqueId(mesh, id)
      assert.equal(ref.num_components(), dims)
      assert(decoder.GetAttributeFloatForAllPoints(mesh, ref, attr))
      vertices.forEach((v, i) => {
        for (let j = 0; j < dims; j++) v.push(attr.GetValue(i * dims + j))
      })
    }
    // Additional LODs are smaller, overlapping representations of the same shape.
    const lod = 29 + data.readUint32LE(25)
    const nf =
      data.toString('ascii', lod, lod + 4) === 'LODS' ? data.readUint32LE(lod + 27) : mesh.num_faces()
    assert(nf > 0 && nf <= mesh.num_faces())
    const indices = []
    for (let i = 0; i < nf; i++) {
      decoder.GetFaceFromMesh(mesh, i, face)
      for (let j = 0; j < 3; j++) indices.push(face.GetValue(j))
    }
    console.log(
      name,
      nf,
      'triangles',
      [0, 1, 2].map((k) => {
        const v = indices.map((i) => vertices[i][k])
        return [Math.min(...v), Math.max(...v)]
      }),
    )
    return { vertices, indices }
  } finally {
    for (const r of [face, attr, mesh, db, decoder]) d.destroy(r)
  }
}
const pack = {
  rig: execFileSync('python3', [fileURLToPath(new URL('./rig-layout.py', import.meta.url)), studio, extra]),
}
function add(name, { vertices, indices }, map = false) {
  const coords = []
  for (const index of indices) {
    const [x, y, z, nx, ny, nz, u, v] = vertices[index]
    if (map) coords.push(x, 512 - y, u, v)
    else coords.push(x, y, z, u, v, nx, ny, nz)
  }
  assert(coords.every(Number.isFinite))
  pack[name] = Buffer.from(Float32Array.from(coords).buffer)
}
for (const name of ['leftarm', 'rightarm', 'leftleg', 'rightleg', 'torso'])
  add(name, fromStudio('meshes/' + name))
add('head', fromStudio('heads/head'))
add('woman', fromTorso('woman'))
add('girl', fromTorso('girl'))
// R6 CharacterMesh IDs returned by Studio for ROBLOX Girl (bundle 108) and Woman (239).
for (const [part, id] of Object.entries({
  girlBody: 319346857,
  girlLeft: 376541126,
  girlRight: 303665872,
  womanLeft: 83001137,
  womanRight: 83001181,
})) {
  const source = limbs
    ? fs.readFileSync(join(limbs, id + '.mesh'))
    : Buffer.from(await (await fetch('https://assetdelivery.roblox.com/v1/asset/?id=' + id)).arrayBuffer())
  add(part, fromStudio(source))
}
for (const [k, name] of Object.entries({ shirt: 'ShirtTemplate', pants: 'PantsTemplate', graphic: 'TShirt' }))
  add(k, fromStudio('compositing/Composit' + name), true)
pack.face = fs.readFileSync(join(studio, 'textures/face.png'))
const manifest = Buffer.from(
  JSON.stringify(Object.fromEntries(Object.entries(pack).map(([k, b]) => [k, b.length]))) + '\n',
)
const buf = gzipSync(Buffer.concat([manifest, ...Object.values(pack)]), { level: 9 })
fs.writeFileSync(output, buf, { mode: 0o600 })
console.log('R6', buf.length, 'bytes', createHash('sha256').update(buf).digest('hex').slice(0, 12))
