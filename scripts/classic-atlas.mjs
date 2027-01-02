// Extract only Studio's non-visible classic clothing UVs into a private file.
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
const [directory, destination] = process.argv.slice(2)
assert(
  directory && destination,
  'node scripts/classic-atlas.mjs <Studio content/avatar/compositing> <atlas.r15>',
)
const repo = await realpath(fileURLToPath(new URL('../', import.meta.url)))
const rel = relative(repo, await realpath(dirname(resolve(destination))))
assert(
  rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel),
  'Save the private maps outside the repository.',
)
const packet = await build({
  entryPoints: ['shared/atlas.ts'],
  bundle: true,
  format: 'esm',
  write: false,
  platform: 'node',
})
const { atlasSizes, atlasMagic, readAtlas } = await import(
  'data:text/javascript;base64,' + Buffer.from(packet.outputFiles[0].contents).toString('base64')
)
const slots = ['Torso', 'LeftArm', 'RightArm']
const maps = []
for (const [i, name] of slots.entries()) {
  const b = await readFile(resolve(directory, 'R15Composit' + name + 'Base.mesh'))
  assert.equal(b.toString('latin1', 0, 13), 'version 2.00\n')
  const start = 13 + b.readUInt16LE(13)
  const stride = b[15],
    size = b[16],
    count = b.readUInt32LE(17),
    triangles = b.readUInt32LE(21)
  const index = start + count * stride
  assert(
    stride >= 32 &&
      size === 12 &&
      count > 0 &&
      triangles > 0 &&
      triangles < 1000 &&
      index + size * triangles <= b.length,
  )
  const points = new Float32Array(12 * triangles)
  for (let j = 0; j < triangles * 3; j++) {
    const k = b.readUInt32LE(index + 4 * j)
    assert(k < count)
    const pos = start + k * stride
    points.set(
      [
        b.readFloatLE(pos),
        atlasSizes[i][1] - b.readFloatLE(pos + 4),
        b.readFloatLE(pos + 24),
        b.readFloatLE(pos + 28),
      ],
      j * 4,
    )
  }
  maps.push(points)
}
const header = Uint32Array.from([atlasMagic, ...maps.map((m) => m.length)])
const blob = Buffer.concat([header, ...maps].map((p) => Buffer.from(p.buffer)))
assert(readAtlas(new Uint8Array(blob).buffer))
await writeFile(destination, blob, { mode: 0o600, flag: 'wx' })
console.log(maps.length + ' clothing maps, ' + blob.length + ' bytes.')
