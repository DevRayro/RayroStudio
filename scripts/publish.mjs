// Called after a clean Vite build. Deploy only the user-owned Worker.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { inspect, releases } from './releases.mjs'

const launch = process.argv.slice(2)
const adopt = launch[0] === '--adopt-live'
if (launch.length && (!adopt || launch.length !== 2)) throw Error('Commande de déploiement inconnue.')
const old = '.wrangler/rayro-live'
const bundle = releases('dist', '.wrangler/rayro-releases', adopt && existsSync(old) ? old : undefined)

function deploy(label) {
  console.log('Rayro · ' + label)
  const cmd = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy'], {
    stdio: ['inherit', 'pipe', 'inherit'],
    encoding: 'utf8',
  })
  process.stdout.write(cmd.stdout || '')
  if (cmd.status !== 0) throw Error('Le déploiement Cloudflare a échoué.')
  const origin = cmd.stdout?.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i)?.[0]
  const version = cmd.stdout?.match(/Current Version ID:\s*([0-9a-f-]{36})/i)?.[1]
  if (!origin || !version) throw Error('Adresse ou version Cloudflare introuvable.')
  return { origin, version }
}

async function verify(status, html, targets) {
  let successful = 0
  for (let n = 0; n < 36; n++) {
    try {
      await inspect(status, html, targets)
      if (++successful >= 2) {
        console.log(
          'Version vérifiée en ligne · ' + targets.length + ' fichiers, serveur et contrôle de session.',
        )
        return
      }
    } catch (e) {
      successful = 0
      if (n === 0 || n % 6 === 5) console.log('Nouvelle vérification · ' + e.message)
      if (n === 35) throw e
    }
    await wait(3000)
  }
  throw Error('Propagation incomplète.')
}
async function live(origin) {
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(origin))
    throw Error('Origine Cloudflare invalide.')
  const response = await fetch(origin + '/api/session', {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  const version = response.headers.get('x-rayro-version')
  if (response.status !== 401 || !version) throw Error('Origine privée non vérifiée.')
  return { origin, version }
}
if (adopt) {
  // A read-only bootstrap for a pre-existing, verified Vite build.
  const current = await live(launch[1])
  await verify(current, bundle.html, bundle.targets)
  bundle.record(current)
} else {
  if (bundle.stage) {
    // Reject a stale local index, including after a separate rollout.
    const current = await live(bundle.last.origin)
    await inspect(current, bundle.last.html, [])
  }
  await bundle.run(deploy, verify)
}
