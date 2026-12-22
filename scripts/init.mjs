import { randomBytes, createHash } from 'node:crypto'
import { writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = process.argv[2]
if (!target) throw Error('Provide a new private folder outside the repository.')
const dir = resolve(target)
const repo = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
if (!relative(repo, realpathSync(resolve(dir, '..'))).startsWith('..'))
  throw Error('Choose a location outside the repository.')
mkdirSync(dir, { mode: 0o700 })
const code = randomBytes(32).toString('base64url')
const hash = createHash('sha256').update(code).digest('base64')
const vault = randomBytes(32).toString('base64')
writeFileSync(join(dir, 'owner.code'), code, { mode: 0o600, flag: 'wx' })
writeFileSync(join(dir, 'vault.env'), 'ACCESS_HASH=' + hash + '\nVAULT_KEY=' + vault + '\n', {
  mode: 0o600,
  flag: 'wx',
})
console.log('New owner.code and vault.env created in the private folder. No configuration was replaced.')
