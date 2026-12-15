import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access, copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundle } from 'esbuild'

const run = promisify(execFile)
const here = fileURLToPath(import.meta.url)
const entryFiles = ['index.html', 'RayroVideo.html', 'mark.svg', 'app.css']
const serverFiles = new Set(['catalog.js', 'ugc/cloud.js'])
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' data: blob: https://*.rbxcdn.com",
  "img-src 'self' data: blob: https://*.rbxcdn.com",
  "media-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ')
const headers = `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Cache-Control: no-cache
/*.mjs
  Content-Type: text/javascript; charset=utf-8
/*.wasm
  Content-Type: application/wasm
/*.lua
  Content-Type: text/plain; charset=utf-8
  Content-Disposition: attachment
/RayroChrome.zip
  Content-Type: application/zip
  Content-Disposition: attachment
`

// Keep staging independent of the working directory. Never follow symlinks,
// publish the Git worktree or add files to a previously generated archive.
async function tree(source, target, accept, dir = '') {
  for (const entry of await readdir(join(source, dir), { withFileTypes: true })) {
    const { name } = entry
    const path = dir ? dir + '/' + name : name
    if (name.startsWith('.') || ['private', 'node_modules', '__MACOSX', 'tests', 'import.mjs'].includes(name)
      || /test.*\.mjs$/i.test(name) || !accept(path, entry.isDirectory())) continue
    if (entry.isDirectory()) await tree(source, target, accept, path)
    else if (entry.isFile()) {
      await mkdir(dirname(join(target, path)), { recursive: true })
      await copyFile(join(source, path), join(target, path))
    }
  }
}

async function archive(cwd, destination) {
  await run('zip', ['-q', '-X', '-r', destination, '.'], {
    cwd, env: { ...process.env, COPYFILE_DISABLE: '1', ZIPOPT: '' }
  })
}

export async function build({ root = dirname(here), local = false } = {}) {
  root = resolve(root)
  const src = join(root, 'src')
  const temp = await mkdtemp(join(root, '.build-'))
  const web = join(temp, 'dist'), extension = join(temp, 'chrome')
  const zip = join(temp, 'RayroStudio-Pages.zip')
  try {
    try { await access(join(root, 'access.js')) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await run(process.execPath, ['setup.mjs'], { cwd: root })
    }
    await mkdir(web)
    for (const file of entryFiles) await copyFile(join(root, file), join(web, file))
    await tree(src, join(web, 'src'), (path, directory) => {
      if (serverFiles.has(path) || path === 'sales/extension' || path === 'rig/assets') return false
      return directory || /\.(?:m?js|css|lua|wasm|woff2?|ttf|svg|png|webp)$/i.test(path) || path.endsWith('/LICENSE.txt')
    })
    if (local) {
      await mkdir(join(web, 'src/rig/assets'), { recursive: true })
      await copyFile(join(src, 'rig/assets/Rayro-R6.json'), join(web, 'src/rig/assets/Rayro-R6.json'))
    }
    await tree(join(src, 'sales/extension'), extension,
      (path, directory) => directory || path === 'manifest.json' || /\.(?:m?js|png|svg)$/i.test(path))
    await archive(extension, join(web, 'RayroChrome.zip'))
    await bundle({
      absWorkingDir: root, entryPoints: ['_worker.js'], outfile: join(web, '_worker.js'),
      bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
      legalComments: 'inline', sourcemap: false
    })
    await writeFile(join(web, '_headers'), headers)
    await writeFile(join(web, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }) + '\n')
    if (!local) await archive(web, zip)

    const dist = join(root, 'dist')
    await rm(dist, { recursive: true, force: true })
    await rename(web, dist)
    if (!local) await rename(zip, resolve(root, '..', 'RayroStudio-Pages.zip'))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  const local = process.argv.includes('--local')
  await build({ local })
  console.log(local ? 'Version locale prête dans dist/.' : 'Version Pages prête dans dist/ et ../RayroStudio-Pages.zip.')
}
