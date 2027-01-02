// Build the private fitting reference from Studio's blocky unification rig.
// Only the non-visible cage coordinates are kept. No avatar mesh is bundled.
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { Vector3, Matrix4 } from 'three'
import assert from 'node:assert/strict'

const [modelPath, destination, localMeshes] = process.argv.slice(2)
assert(
  modelPath && destination,
  'node scripts/classic-cage.mjs <Studio content/avatar/unification/R15.rbxm> <target.r6> [mesh directory]',
)
const repo = await realpath(fileURLToPath(new URL('../', import.meta.url)))
const rel = relative(repo, await realpath(dirname(resolve(destination))))
assert(
  rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel),
  'Save the private cage outside the repository.',
)
const packed = await build({
  stdin: {
    contents: `
export {model,contentId} from './app/rbxm'
export {readAsset} from './worker/library'
export {validTarget} from './shared/wrap'
`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  write: false,
  platform: 'node',
})
const { model, contentId, readAsset, validTarget } = await import(
  'data:text/javascript;base64,' + Buffer.from(packed.outputFiles[0].contents).toString('base64')
)
const nodes = model(new Uint8Array(await readFile(modelPath)).buffer)
function frame([x, y, z, xx, xy, xz, yx, yy, yz, zx, zy, zz]) {
  return new Matrix4().set(xx, xy, xz, x, yx, yy, yz, y, zx, zy, zz, z, 0, 0, 0, 1)
}
const torso = nodes.find((x) => x.kind === 'MeshPart' && x.props.Name === 'UpperTorso')
assert(torso && Math.abs(torso.props.size[0] - 2) < 0.01, 'Expected the classic unification rig.')
const toLocal = frame(torso.props.CFrame)
  .multiply(new Matrix4().makeTranslation(0, -0.2, 0))
  .invert()
const targets = nodes.filter((n) => n.kind === 'WrapTarget')
assert.equal(targets.length, 15)
const coords = new Map()
for (const target of targets) {
  const owner = nodes.find((n) => n.id === target.parent)
  const name = owner.props.Name
  const slot = [
    'Head',
    'Torso',
    'Left.*(?:Hand|Arm)',
    'Right.*(?:Hand|Arm)',
    'Left.*(?:Leg|Foot)',
    'Right.*(?:Leg|Foot)',
  ].findIndex((k) => new RegExp(k + '$').test(name))
  assert(slot >= 0)
  const id = contentId(target.props.CageMeshContent || target.props.CageMeshId)
  assert(id)
  const data = localMeshes
    ? await readFile(resolve(localMeshes, id + '.mesh'))
    : Buffer.from(await readAsset(id))
  assert.equal(data.toString('ascii', 0, 13), 'version 2.00\n')
  const stride = data[15],
    size = data.readUInt32LE(17),
    start = 13 + data.readUInt16LE(13)
  assert(stride >= 32 && size > 0 && size <= 5000 && start + size * stride <= data.length)
  const transform = toLocal
    .clone()
    .multiply(frame(owner.props.CFrame))
    .multiply(frame(target.props.CageOrigin))
  for (let i = 0; i < size; i++) {
    const f = (k) => data.readFloatLE(start + i * stride + k * 4)
    const pos = new Vector3(f(0), f(1), f(2)).applyMatrix4(transform)
    const u = f(6),
      v = f(7),
      key = Math.round(u * 100000) + ',' + Math.round(v * 100000)
    if (!coords.has(key)) coords.set(key, [u, v, ...pos.toArray(), slot])
  }
}
const rows = [...coords.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
const result = Float32Array.from(rows.flat())
assert(validTarget(result.buffer))
await writeFile(destination, new Uint8Array(result.buffer), { mode: 0o600, flag: 'wx' })
console.log(rows.length + ' controls across ' + targets.length + ' body parts.')
