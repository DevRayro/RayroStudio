import {
  saleDeadline,
  saleCutoff,
  allowDelay,
  releaseStart,
  type AutoSale,
  type UseAutoSale,
  type SalePlan,
} from '../shared/release'
import {
  allocateSales,
  makeAutoSale,
  authorizedFee,
  canSend,
  planSale,
  checkRelease as checkSaleRelease,
} from './release'
import { makePlan, planKey, planState, planWake, presentStudio, type StudioPlan } from './studioPlans'
import { isZone } from '../shared/time'
import { costLedger } from './costLedger'
import { mediaSpace, contentKey, reuseMedia } from './space'
import { maxRigidTriangles, maxSurfaceBytes } from '../shared/space'
import { collectKnown, references, type TextureCache } from './textureIndex'
import { batchLimit, type MaskBatch, type BatchPlan } from '../shared/batches'
import { AlertStore } from './alerts'
import { fileId } from './project'
import { projectHistory, saveProject } from './projectHistory'
import {
  control,
  preparationLimit,
  releaseCheckAt,
  forward,
  sealLabel,
  allowance,
  type Usage,
  type Desk,
  type RemoteResult,
} from './desktop'
import type { Order, Receipt } from '../shared/market'
import {
  checkMarketplace,
  previewFee,
  asProduct,
  estimate,
  fresh,
  listCreator,
  quote,
  readListing,
  submitOrder,
} from './market'
import { archiveReady, runnable, terminal, candidate, matchingName, waitForId } from './queue'
import {
  delayForReadback,
  isSave,
  milestone,
  rescheduleTransient,
  temporary,
  uncertainWrite,
} from './recovery'
import { Media } from './media'
import { attachmentKinds } from './fileScope'
import { VideoStore } from './renders'
import { DurableObject } from 'cloudflare:workers'
import {
  JAPAN,
  PLACE,
  UNIVERSE,
  MESH,
  TEMPLATE,
  MAX_STUDIO_MASKS,
  isId,
  storedTexture,
  editableJob,
  type Profile,
  type Product,
  type Sale,
  type Job,
  type Step,
  type Mask,
  type Credential,
  type Inspection,
} from '../shared/model'
import { normalize } from '../shared/sales'
import { readSales, unpack, SalesCache } from './readSales'
import { type Statement, monthBounds, priorRows, statementSignature } from '../shared/statements'
import { compatible, accountingWindow } from '../shared/reconcile'
import { Vault, verifyCode, token, digest, jsonBody, smallBody, mergeSale, scratchKey } from './vault'
import {
  check,
  limited,
  numeric,
  Fault,
  groupInfo,
  remote,
  catalogue,
  product,
  games,
  images,
  thumbnail3d,
  blob3d,
  salePage,
  saleSchedule,
  latest,
} from './roblox'
import { inspectWearable } from './wearable'
import { readAsset, wardrobe } from './library'
import { VideoLogin, type VideoOAuth } from './videoLogin'
import { VideoOriginals } from './videoOriginal'
import { namedAvatar, searchItems } from './finder'
import { texturePng } from './texture'
import { validTarget, readWrap } from '../shared/wrap'
import { readAtlas } from '../shared/atlas'
import { startTask, taskStatus, textureStatus, upload, geometry } from './pipeline'

type Env = {
  STUDIO: DurableObjectNamespace<Studio>
  ASSETS: Fetcher
  CF_VERSION_METADATA?: WorkerVersionMetadata
  ACCESS_HASH: string
  VAULT_KEY: string
  STUDIO_REMOTE?: string
  RENDER_SERVICE?: string
  RENDER_PLAYER?: string
} & VideoOAuth &
  Record<`SALES_${string}`, string>
type Account = Omit<Profile, 'keys'> & { secrets: Partial<Record<Credential, string>>; cursor?: string }
type StoreRow = { v: string }
type Transfer = { id: string; proof: string; until: number; reads: number }
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers })
const binary = (data: ArrayBuffer, type: string) => new Response(data, { headers: { 'Content-Type': type } })
const allowed = ['assets', 'market', 'place', 'catalog', 'mesh']
function cloudKey(value: unknown) {
  const key = limited(value, 10000, 16)
  check(
    !/[\s;]|ROBLOSECURITY|WARNING:-|DO-NOT-SHARE/i.test(key),
    'Only enter an Open Cloud key. Roblox cookies are refused.',
  )
  return key
}
const meshAccess = 'Keep the model in draft or add a key for new meshes.'
const ttl = 30 * 24 * 3600 * 1000
// Only retain coarse device labels. Neither the user agent nor the login key
// should appear in the device list, even for the current browser.
function deviceName(header: string) {
  const system = /iPhone|iPod/.test(header)
    ? 'iPhone'
    : /iPad/.test(header)
      ? 'iPad'
      : /Android/.test(header)
        ? 'Android'
        : /Windows/.test(header)
          ? 'Windows'
          : /Macintosh/.test(header)
            ? 'Mac'
            : /Linux/.test(header)
              ? 'Linux'
              : ''
  const app = /Edg[AiOS]*\//.test(header)
    ? 'Edge'
    : /Firefox|FxiOS/.test(header)
      ? 'Firefox'
      : /Chrome|CriOS/.test(header)
        ? 'Chrome'
        : /Safari/.test(header)
          ? 'Safari'
          : ''
  return [system, app].filter(Boolean).join(' · ') || 'Other device'
}
function dueTime(value: unknown, now: number) {
  if (value === undefined) return now
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value > now && value <= now + 366 * 86400000,
    'Choose a future hour within the next 366 days.',
  )
  return value
}

export default {
  async fetch(req: Request, env: Env) {
    const u = new URL(req.url)
    if (u.pathname === '/reception/' && req.method === 'POST')
      return new Response(null, {
        status: 303,
        headers: { Location: u.origin + '/#partage=refuse', 'Cache-Control': 'private, no-store' },
      })
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    if (!['GET', 'POST'].includes(req.method)) return reply({ error: 'Denied method.' }, 405)
    if (
      req.method === 'POST' &&
      (req.headers.get('Origin') !== u.origin || req.headers.get('X-Rayro') !== 'studio')
    )
      return reply({ error: 'Origin refused.' }, 403)
    if (!env.ACCESS_HASH || !env.VAULT_KEY)
      return reply({ error: 'Private access to configure on the server.' }, 503)
    try {
      const stub = env.STUDIO.get(env.STUDIO.idFromName('rayro-private-v1'))
      return await stub.fetch(req)
    } catch {
      return reply({ error: 'Service temporarily unavailable.' }, 503)
    }
  },
} satisfies ExportedHandler<Env>

export class Studio extends DurableObject<Env> {
  sql = this.ctx.storage.sql
  media = new Media(this.ctx.storage)
  vault = new Vault(this.env.VAULT_KEY)
  private videoLogin = new VideoLogin(this.sql, this.vault, this.env)
  private videoOriginals = new VideoOriginals(this.videoLogin, (id) =>
    this.cached('item:' + id, 3600000, () => product(id)),
  )
  private alerts: AlertStore
  private videos = new VideoStore(
    this.ctx.storage,
    this.media,
    this.vault,
    this.env.RENDER_SERVICE,
    (group) => {
      const p = this.profile(group)
      if (p.secrets.catalog) return this.secret(p, 'catalog')
    },
    (group, sid, outcome) => {
      const source = 'movie:' + sid
      this.alerts.cancel(source)
      if (outcome !== 'remove') this.alerts.add(group, outcome === 'ready' ? 'video' : 'videoError', source)
    },
    this.env.RENDER_PLAYER === 'originals-v1',
  )
  private fittings = new Map<string, ReturnType<typeof inspectWearable>>()
  private salesCache = new SalesCache()
  private groupLookups = new Map<string, ReturnType<typeof groupInfo>>()
  lookupGroup(id: string) {
    const looking = this.groupLookups.get(id)
    if (looking) return looking
    const promise = this.cached('group-card:' + id, 6 * 3600000, () => groupInfo(id)).finally(() =>
      this.groupLookups.delete(id),
    )
    this.groupLookups.set(id, promise)
    return promise
  }
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(
      `
        CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(k TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS devices(k TEXT PRIMARY KEY REFERENCES sessions(k) ON DELETE CASCADE,
          id TEXT UNIQUE NOT NULL, label TEXT NOT NULL, method TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS docs(g TEXT,id TEXT,v TEXT,PRIMARY KEY(g,id));
        CREATE TABLE IF NOT EXISTS sales(g TEXT,id TEXT,t INTEGER,v TEXT,PRIMARY KEY(g,id));
        CREATE INDEX IF NOT EXISTS sale_order ON sales(g,t DESC,id);
        CREATE TABLE IF NOT EXISTS statement_skips(g TEXT,id TEXT,month TEXT,PRIMARY KEY(g,id));
        CREATE TABLE IF NOT EXISTS sale_alias(g TEXT,alias TEXT,id TEXT,PRIMARY KEY(g,alias));
        CREATE INDEX IF NOT EXISTS sale_link ON sale_alias(g,id);
        CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY,kind TEXT,data BLOB);
        CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, next INTEGER, v TEXT);
        CREATE INDEX IF NOT EXISTS scheduled ON jobs(next);
      `,
    )
    this.alerts = new AlertStore(this.ctx.storage, this.vault)
    if (!this.get('profiles'))
      this.put('profiles', [
        {
          id: JAPAN,
          name: 'japannn',
          group: JAPAN,
          groupName: 'japannn',
          icon: '',
          members: 0,
          place: PLACE,
          universe: UNIVERSE,
          secrets: {},
        },
      ])
  }
  get<T>(k: string): T | undefined {
    const row = this.sql.exec<StoreRow>('SELECT v FROM meta WHERE k=?', k).toArray()[0]
    return row ? JSON.parse(row.v) : undefined
  }
  put(k: string, o: unknown) {
    this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?)', k, JSON.stringify(o))
  }
  profiles() {
    return this.get<Account[]>('profiles')!
  }
  inspection(profileId: string, id: string, value: any): Inspection | undefined {
    if (!value) return
    const report: Inspection = {}
    if (['check', 'passed', 'timeout', 'unsupported'].includes(value.validator))
      report.validator = value.validator
    if (Array.isArray(value.hints))
      report.hints = value.hints
        .filter((x: any) => typeof x === 'string' && !/\/\/|token|key=|authorization|cookie|secret/i.test(x))
        .slice(0, 5)
        .map((x: string) => x.slice(0, 260))
    if (Array.isArray(value.camera) && value.camera.length === 12 && value.camera.every(Number.isFinite))
      report.camera = value.camera
    if (typeof value.fileError === 'string' && /^[A-Z]{3,16}$/.test(value.fileError))
      report.fileError = value.fileError
    if (typeof value.file === 'string' && value.file.length <= 131072) {
      try {
        const binary = atob(value.file)
        if (
          binary.length === value.length &&
          binary.length > 32 &&
          binary.startsWith('<roblox!\x89\xff\r\n\x1a\n')
        ) {
          this.put('rbxm:' + profileId + ':' + id, value.file)
          report.bytes = binary.length
        } else report.fileError = 'HEADER'
      } catch {
        report.fileError = 'DECODE'
      }
    }
    return report
  }
  profile(id: string) {
    const p = this.profiles().find((x) => x.id === id)
    check(p, 'This profile no longer exists.', 404)
    return p
  }
  public(p: Account): Profile {
    const { secrets, cursor, ...info } = p
    return {
      ...info,
      videoConnected: (p.group === JAPAN && !!this.videoLogin.revision(p.group)) || undefined,
      settingsVersion: p.settingsVersion ?? 1,
      keys: {
        assets: !!secrets.assets,
        catalog: !!secrets.catalog,
        place: !!secrets.place,
        mesh: !!secrets.mesh,
        market: !!secrets.market,
        sales: !!this.env[('SALES_' + p.group) as `SALES_${string}`],
      },
    }
  }
  save(p: Account) {
    this.put('profiles', [p, ...this.profiles().filter((x) => x.id !== p.id)])
  }
  async secret(p: Account, k: Credential) {
    check(p.secrets[k], 'Missing Open Cloud key. Open Profiles to inform it.')
    return this.vault.unseal(p.secrets[k]!, p.id + ':' + k)
  }
  async cached<T>(k: string, age: number, read: () => Promise<T>, force = false) {
    const old = this.get<{ v: T; at: number }>('cache:' + k)
    if (!force && old && old.at + age > Date.now()) return old.v
    const v = await read()
    this.put('cache:' + k, { v, at: Date.now() })
    return v
  }
  async fetch(req: Request) {
    let res: Response
    try {
      res = await this.route(req)
    } catch (e) {
      res =
        e instanceof Fault
          ? reply({ error: e.message }, e.status)
          : reply({ error: 'The operation failed. Check the data and try again.' }, 500)
    }
    if (res.status === 101) return res
    res.headers.set('Cache-Control', 'private, no-store')
    res.headers.set('X-Content-Type-Options', 'nosniff')
    res.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    res.headers.set('Cross-Origin-Resource-Policy', 'same-origin')
    if (this.env.CF_VERSION_METADATA?.id) res.headers.set('X-Rayro-Version', this.env.CF_VERSION_METADATA.id)
    return res
  }
  async requireOwner(req: Request) {
    check(
      await verifyCode(req.headers.get('X-Rayro-Owner') || '', this.env.ACCESS_HASH),
      'Installation reserved for the owner.',
      403,
    )
  }
  async route(req: Request) {
    const url = new URL(req.url),
      q = url.searchParams
    const path = url.pathname.slice(5),
      post = req.method === 'POST'
    const now = Date.now()
    const cookie = url.protocol === 'https:' ? '__Host-rayro' : 'rayro_local'
    const sid = req.headers
      .get('cookie')
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    const cookieFor = (v: string, age: number) =>
      cookie +
      '=' +
      v +
      '; Max-Age=' +
      age +
      '; Path=/; HttpOnly; SameSite=Strict' +
      (url.protocol === 'https:' ? '; Secure' : '')
    const state = () => ({
      profiles: this.profiles().map((x) => this.public(x)),
      masks: this.get<Mask[]>('masks') || [],
      template: this.get<string>('template') || '',
    })
    if (path === 'login' && post) {
      const ip = await digest(req.headers.get('CF-Connecting-IP') || 'local')
      const body = await jsonBody(req, 1024)
      const master = await verifyCode(body.code, this.env.ACCESS_HASH)
      const candidate =
        typeof body.code === 'string' && /^pair-[a-zA-Z0-9_-]{43}$/.test(body.code)
          ? await digest(this.env.ACCESS_HASH + body.code)
          : ''
      const secret = token(),
        h = await digest(secret + this.env.ACCESS_HASH)
      const throttle = this.get<{ at: number; n: number }>('attempt:' + ip)
      const n = throttle && now < throttle.at + 300000 ? throttle.n : 0
      check(n < 10, 'Too much testing, wait five minutes.', 429)
      // Consume in the same synchronous section as session creation. Two simultaneous scans can never both succeed.
      const invitation = this.get<{ hash: string; expires: number }>('pair')
      const paired =
        candidate && invitation && invitation.expires > Date.now() && invitation.hash === candidate
      if (!master && !paired) {
        this.put('attempt:' + ip, { at: n ? throttle!.at : now, n: n + 1 })
        throw new Fault(
          candidate ? 'This QR code has already been used or expired.' : 'Incorrect private code.',
          401,
        )
      }
      if (paired) this.put('pair', null)
      if (n) this.sql.exec('DELETE FROM meta WHERE k=?', 'attempt:' + ip)
      this.sql.exec('DELETE FROM sessions WHERE expires<?', now)
      this.sql.exec('INSERT INTO sessions VALUES(?,?)', h, now + ttl)
      this.sql.exec(
        'INSERT INTO devices VALUES(?,?,?,?)',
        h,
        crypto.randomUUID(),
        deviceName(req.headers.get('user-agent') || ''),
        paired ? 'qr' : 'code',
      )
      return reply(state(), 200, { 'Set-Cookie': cookieFor(secret, ttl / 1000) })
    }
    if (path === 'desktop/progress' && !post) {
      // Read-only, per-guest hint for the local Studio plugin. No browser
      // cookie, account access, item IDs, metadata or executable commands.
      const permit = req.headers.get('X-Rayro-Progress') || ''
      check(/^[A-Za-z0-9_-]{43}$/.test(permit), 'Closed.', 403)
      const proof = await digest(permit)
      const desk = this.get<Desk>('desktop')
      check(
        desk?.progressHash === proof &&
          desk.phase === 'open' &&
          desk.items &&
          desk.plan &&
          desk.until > Date.now() &&
          this.sessionExpiry(desk.session) &&
          (this.profile(desk.profile).settingsVersion ?? 1) === desk.plan.version,
        'Closed.',
        403,
      )
      const jobs = this.jobs()
      const seen = desk.items
        .map((id) => {
          const job = jobs.find((j) => j.id === id && j.profile === desk.profile)
          if (!job || !job.autoArchive || job.step === 'error' || job.step === 'cancelled') return '-'
          return (job.awaitingReview && job.reviewId) || (job.automatic && job.marketId) ? '1' : '0'
        })
        .join('')
      return new Response(seen, {
        headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'text/plain' },
      })
    }
    if (path === 'desktop/files') return this.desktopFiles(req, q.get('id') || '')
    if (path === 'render-task') {
      const response = await this.videos.callback(req, q)
      if (post && ['finish', 'error'].includes(q.get('send') || '')) await this.schedule()
      return response
    }
    const session = sid ? await digest(sid + this.env.ACCESS_HASH) : ''
    check(
      sid && this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, now).toArray().length,
      'Connection required.',
      401,
    )
    if (path === 'session' && !post) {
      const desk = this.get<Desk>('desktop')
      return reply({
        ...state(),
        // A hint after a reload, never a ticket or a second device's session.
        returnToStudio: desk && desk.session === session && desk.until > now ? desk.profile : undefined,
      })
    }
    if (path === 'devices') {
      if (post) {
        const body = await jsonBody(req, 500)
        check(
          typeof body.revoke === 'string' && fileId.test(body.revoke) && body.confirm === true,
          'Confirm the closure of this session.',
        )
        const key = this.sql
          .exec<{ k: string }>('SELECT k FROM devices WHERE id=?', body.revoke)
          .toArray()[0]?.k
        check(key && key !== session, 'This other session is no longer available.', 409)
        check(
          this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, Date.now()).toArray()
            .length,
          'Connection required.',
          401,
        )
        if (this.get<{ owner: string }>('pair')?.owner === key) this.put('pair', null)
        this.endRules(key)
        this.sql.exec('DELETE FROM sessions WHERE k=?', key)
        const remote = this.get<Desk>('desktop')
        if (remote?.session === key) await this.closeDesktop(remote)
      }
      this.sql.exec('DELETE FROM sessions WHERE expires<=?', now)
      for (const { k } of this.sql
        .exec<{ k: string }>('SELECT k FROM sessions WHERE k NOT IN (SELECT k FROM devices)')
        .toArray())
        this.sql.exec(
          'INSERT INTO devices VALUES(?,?,?,?)',
          k,
          crypto.randomUUID(),
          'Previous session',
          'other',
        )
      return reply(
        this.sql
          .exec(
            'SELECT id,label,method,expires,(d.k=?) AS active FROM devices d JOIN sessions s ON d.k=s.k ORDER BY active DESC,expires DESC',
            session,
          )
          .toArray()
          .map(({ active, ...d }) => ({ ...d, current: !!active })),
      )
    }
    if (path === 'pair') {
      if (!post) {
        const x = this.get<{ id: string; owner: string; expires: number }>('pair')
        return reply({ valid: !!x && x.id === q.get('id') && x.owner === session && x.expires > Date.now() })
      }
      const data = await jsonBody(req, 1000)
      if (data.cancel) {
        const x = this.get<{ id: string; owner: string }>('pair')
        if (x && x.id === data.cancel && x.owner === session) this.put('pair', null)
        return reply({ ok: true })
      }
      const code = 'pair-' + token(),
        hash = await digest(this.env.ACCESS_HASH + code),
        id = crypto.randomUUID(),
        expires = Date.now() + 120000
      check(
        this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, Date.now()).toArray().length,
        'Connection required.',
        401,
      )
      this.put('pair', { hash, expires, id, owner: session })
      return reply({ id, code, expires })
    }
    if (path === 'logout' && post) {
      if (q.has('all') || this.get<{ owner: string }>('pair')?.owner === session) this.put('pair', null)
      this.endRules(q.has('all') ? undefined : session)
      if (q.has('all')) this.sql.exec('DELETE FROM sessions')
      else this.sql.exec('DELETE FROM sessions WHERE k=?', session)
      const remote = this.get<Desk>('desktop')
      if (remote && (q.has('all') || remote.session === session)) await this.closeDesktop(remote)
      return reply({ ok: true }, 200, { 'Set-Cookie': cookieFor('', 0) })
    }
    if (path === 'profile-preview' && !post) {
      const id = numeric(q.get('group') || '')
      const saved = this.profiles().find((p) => p.group === id)
      if (saved?.groupName)
        return reply({ id, groupName: saved.groupName, icon: saved.icon, members: saved.members })
      return reply({ id, ...(await this.lookupGroup(id)) })
    }
    if (path === 'profile' && post) {
      const b = await jsonBody(req, 46000)
      const group = numeric(b.group)
      const before = this.profiles().find((x) => x.id === group)
      const settings = (v?: Account) => (v ? (v.settingsVersion ?? 1) : 0)
      const start = settings(before)
      const stale = 'The group settings have changed. Reload the profile before continuing.'
      if (b.expectedVersion !== undefined) check(b.expectedVersion === start, stale, 409)
      const credentials = b.credentials || {}
      check(typeof credentials === 'object' && !Array.isArray(credentials), 'Invalid profile keys.')
      check(
        !('assets' in b) && !('catalog' in b) && !('market' in b) && (!b.place || isId(b.place)),
        'Reload the page before entering the Open Cloud key.',
      )
      check(b.timeZone === undefined || b.timeZone === '' || isZone(b.timeZone), 'Unknown time zone.')
      const info =
        before?.groupName && (before.icon || before.settingsVersion)
          ? { groupName: before.groupName, icon: before.icon, members: before.members }
          : await this.lookupGroup(group).catch((e) => {
              if (!before) throw e
              return { groupName: before.groupName, icon: before.icon, members: before.members }
            })
      const fields: Partial<Record<Credential, string>> = {}
      for (const k of allowed as Credential[]) {
        if (credentials[k] === null) fields[k] = ''
        if (credentials[k]) {
          const s = cloudKey(credentials[k])
          fields[k] = await this.vault.seal(s, group + ':' + k)
        }
      }
      const prev = this.profiles().find((x) => x.id === group)
      for (const other of ['mesh', 'catalog', 'market', 'place'] as const) {
        if (!fields.assets && !fields[other]) continue
        const key = async (role: Credential) =>
          role in fields
            ? (credentials[role] || '').trim()
            : prev?.secrets[role]
              ? this.secret(prev, role)
              : ''
        const png = await key('assets')
        check(
          !png || png !== (await key(other)),
          'The key to PNG textures must remain separate from the other keys.',
        )
      }
      // The public Roblox lookup and key checks above may yield to a save
      // on another device. Protect both the profile data and the sealed keys.
      const latest = this.profiles().find((x) => x.id === group)
      check(settings(latest) === start, stale, 409)
      const p: Account = {
        ...latest,
        ...info,
        settingsVersion: start + 1,
        id: group,
        group,
        name: limited(b.name || prev?.name || info.groupName, 60, 1),
        place: numeric(b.place || prev?.place || PLACE),
        universe: numeric(b.universe || prev?.universe || UNIVERSE),
        secrets: { ...prev?.secrets, ...fields },
        timeZone: b.timeZone ?? prev?.timeZone ?? '',
        syncAuto: b.syncAuto ?? prev?.syncAuto ?? false,
      }
      if (!this.public(p).keys.sales) p.syncAuto = false
      if (p.syncAuto && !prev?.syncAuto) p.syncAt = 0
      if (prev && (p.place !== prev.place || p.universe !== prev.universe)) {
        check(
          !this.jobs().some(
            (x) => x.profile === prev.id && !['archived', 'cancelled', 'draft'].includes(x.step),
          ),
          'Preparations target this place. Finish them before changing the destination.',
          409,
        )
        this.put('probe:' + p.id, null)
        this.sql.exec('DELETE FROM meta WHERE k=?', 'rbxm:' + p.id + ':template')
      }
      this.endRules(undefined, p.id)
      this.save(p)
      await this.schedule()
      return reply(this.public(p))
    }
    if (path === 'library' && post) {
      await this.requireOwner(req)
      const b = await jsonBody(req, 90000)
      check(b instanceof Object && Array.isArray(b.masks) && b.masks.length <= 300)
      const masks = b.masks.map((x: Mask) => ({
        id: x.id ? numeric(x.id) : '',
        texture: numeric(x.texture),
        name: limited(x.name, 100, 1),
      }))
      this.put('masks', masks)
      this.put('template', numeric(b.template))
      return reply({ count: masks.length })
    }
    if (path.startsWith('file/')) {
      const id = path.slice(5)
      const rigFile = ['r6-studio', 'r6-cage', 'r15-atlas'].includes(id)
      check(fileId.test(id) || rigFile || /^(texture-[1-9]\d{0,15}|template-mesh)$/.test(id))
      if (post) {
        const kind = q.get('type') || 'image'
        let data = await smallBody(req, kind === 'surface' ? maxSurfaceBytes : 6_000_000)
        const original = data
        if (!fileId.test(id)) {
          await this.requireOwner(req)
          check(kind === (id === 'template-mesh' ? 'mesh' : rigFile ? 'rig' : 'image'))
        }
        const index: TextureCache = { revision: crypto.randomUUID() }
        if (kind === 'rig' && id === 'r6-cage') check(validTarget(data), 'Invalid classic cage.')
        else if (kind === 'rig' && id === 'r15-atlas') check(readAtlas(data), 'Invalid clothing UV maps.')
        else if (kind === 'rig')
          check(
            id === 'r6-studio' &&
              data.byteLength > 15000 &&
              data.byteLength < 400000 &&
              new DataView(data).getUint16(0) === 0x1f8b,
            'Invalid R6 pack.',
          )
        else if (kind === 'mesh') geometry(data)
        else if (kind === 'wrap') check(readWrap(data), 'Invalid clothing cage or joint weights.')
        else if (kind === 'rigid') {
          // Three vertices per triangle, eight floats per vertex. No scripts,
          // model containers, external paths or compressed streams are stored.
          check(
            data.byteLength >= 96 && data.byteLength % 96 === 0 && data.byteLength <= 96 * maxRigidTriangles,
            'Invalid R6 triangle count.',
          )
          check(
            new Float32Array(data).every((n) => Number.isFinite(n) && Math.abs(n) < 100000),
            'Invalid R6 vertex.',
          )
        } else if (kind === 'surface') data = await texturePng(data, undefined, 'surface')
        else if (kind === 'audio') check(data.byteLength > 16, 'Empty audio track.')
        else if (kind === 'backdrop') data = await texturePng(data, undefined, 'backdrop')
        else {
          check(
            kind === 'image' && data.byteLength > 32 && new DataView(data).getUint32(0) === 0x89504e47,
            'PNG Texture expected.',
          )
          const view = new DataView(data)
          check(view.getUint32(16) <= 4096 && view.getUint32(20) <= 4096, 'Maximum resolution of 4096 px.')
          if (fileId.test(id)) data = await texturePng(data, index)
        }
        let stamp
        if (fileId.test(id)) {
          const g = this.profile(q.get('p') || JAPAN).group
          const canonical = await contentKey(data)
          const source = data === original ? canonical : await contentKey(original)
          stamp = { g, canonical, source }
          if (q.get('reuse') === '1') {
            const found = reuseMedia(this.sql, g, kind, canonical)
            if (found) return reply({ id: found })
          }
        }
        check(
          !fileId.test(id) || !this.sql.exec('SELECT id FROM blobs WHERE id=?', id).toArray().length,
          'File already saved.',
          409,
        )
        this.media.save(id, kind, data, stamp)
        if (stamp && kind === 'image') this.put('png:' + id, stamp.canonical)
        if (kind === 'image') this.put('pixels:' + id, index)
        return reply({ id })
      }
      return this.media.serve(id, req.headers.get('range'))
    }
    const p = this.profile(q.get('p') || JAPAN)
    if (path === 'video-login' || path === 'video-original') {
      const login = this.videoLogin
      const enabled = p.group === JAPAN && login.enabled(url.origin)
      if (path === 'video-original') {
        check(post, 'Denied method.', 405)
        check(enabled, 'Video item access is not configured for this group.', 403)
        return this.videoOriginals.read(p.group, await jsonBody(req, 256))
      }
      const canManage = enabled && login.canManage(session)
      if (!post) return reply({ enabled, connected: enabled && !!login.revision(p.group), canManage })
      check(enabled, 'Video item access is not configured for this group.', 403)
      const { action, state, code, ownerCode } = await jsonBody(req, 3500)
      // The callback can only consume a pending request previously approved
      // by the owner from this same, still-active session.
      if (action === 'finish') return reply(await login.finish(p.group, session, state, code))
      check(action === 'begin' || action === 'disconnect', 'Unknown connection action.')
      if (!canManage) {
        // A pre-device-tracking or paired browser may confirm ownership for
        // this action only. Never change the role of the browser session.
        check(
          typeof ownerCode === 'string' && ownerCode.length > 0,
          'Confirm with your Rayro owner code.',
          403,
        )
        const k = 'attempt:' + (await digest(req.headers.get('CF-Connecting-IP') || 'local'))
        const ok = await verifyCode(ownerCode, this.env.ACCESS_HASH)
        const prior = this.get<{ at: number; n: number }>(k)
        const n = prior && now < prior.at + 300000 ? prior.n : 0
        check(n < 10, 'Too many attempts. Try again in five minutes.', 429)
        if (!ok) {
          this.put(k, { at: n ? prior!.at : now, n: n + 1 })
          throw new Fault('Confirm with your Rayro owner code.', 403)
        }
        check(this.sessionExpiry(session), 'Connection cancelled.', 409)
      }
      if (action === 'begin') return reply(await login.start(p.group, session))
      return reply(await login.disconnect(p.group))
    }
    if (path === 'auto-sale') {
      if (!post && q.has('suggestions')) {
        const owner = await this.cached('payer-suggestion:' + p.group, 600000, async () => {
          const g = await remote('https://groups.roblox.com/v1/groups/' + numeric(p.group), {}, 'Group owner')
          const id = String(g?.owner?.userId)
          if (String(g?.id) === p.group && isId(id) && typeof g?.owner?.username === 'string')
            return { id, username: limited(g.owner.username, 60, 1) }
          return null
        }).catch(() => null)
        const list = this.get<{ v: Product[] }>('cache:catalog:' + p.group)?.v || []
        const prices = new Map<number, number>()
        for (const item of list) {
          if (
            item.group !== p.group ||
            item.kind !== 42 ||
            !item.price ||
            item.price < 1 ||
            !Number.isSafeInteger(item.price)
          )
            continue
          prices.set(item.price, (prices.get(item.price) || 0) + 1)
        }
        const price = [...prices.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]
        return reply({ owner, price: price && price[1] >= 2 ? price[0] : null })
      }
      if (!post) return reply({ rule: this.saleRule(p, session) })
      return reply(await this.configureSale(p, session, await jsonBody(req, 12000)))
    }
    if (path === 'recovery-key' && !post) {
      check(req.headers.get('x-rayro') === 'studio', 'Access reserved for Rayro.', 403)
      return reply(await scratchKey(session, p.group, q.get('space')))
    }
    if (path === 'media-match' && post) {
      const request = await jsonBody(req, 400)
      return reply({ id: reuseMedia(this.sql, p.group, request.kind, request.fingerprint) })
    }
    if (path === 'storage')
      return reply(mediaSpace(this.ctx.storage, p.group, post ? await jsonBody(req, 4800) : undefined))
    if (path === 'item-costs')
      return reply(costLedger(this.ctx.storage, p.group, post ? await jsonBody(req, 40000) : undefined))
    if (path === 'known-textures' && !post) {
      const refs = this.known(p.id, this.jobs())
      return reply(
        await collectKnown(
          refs,
          (file) => this.blob(file).data,
          (file) => this.get<TextureCache>('pixels:' + file),
          (file, val) => this.put('pixels:' + file, val),
        ),
      )
    }
    if (path === 'alerts') {
      const settings = await this.alerts.settings(
        req,
        session,
        p.group,
        this.desktopStatus(p, session).supported,
      )
      if (post) await this.schedule()
      return reply(settings)
    }
    if (path === 'renders') {
      this.videos.expire()
      if (!post && q.has('id'))
        return this.videos.video(p.group, q.get('id')!, req.headers.get('Range'), q.has('download'))
      if (post) {
        await this.videos.change(req, p.group)
        this.ctx.waitUntil(this.videos.dispatch().finally(() => this.schedule()))
        await this.schedule()
      }
      return reply(this.videos.status(p.group))
    }
    if (path === 'desktop/socket') return forward(req, this.get<Desk>('desktop'), session, p.id, this.vault)
    if (path === 'desktop/check' && !post) {
      check(this.desktopStatus(p, session).supported, 'Remote studio unavailable.', 403)
      return reply({ updating: await this.checkRelease() })
    }
    if (path === 'desktop') {
      if (!post) {
        const row = this.get<Desk>('desktop')
        if (
          row &&
          row.session === session &&
          row.profile === p.id &&
          row.phase === 'preparing' &&
          row.poll &&
          row.poll <= Date.now()
        ) {
          await this.pollDesktop(row)
        }
        if (
          row?.phase === 'open' &&
          row.profile === p.id &&
          row.session === session &&
          (row.heartbeat ?? 0) <= Date.now()
        )
          await this.checkStudio(row)
        return reply(this.desktopStatus(p, session))
      }
      const b = await jsonBody(req, 500)
      if (b.action === 'cancelPlan') {
        const plan = this.studioPlans().find(
          (r) => r.profile === p.id && r.session === session && r.ids.includes(b.item),
        )
        check(plan, 'Studio has already started or this request is no longer active on this device.', 409)
        this.dropPlan(plan)
        await this.schedule()
      } else if (b.action === 'stop') {
        const remote = this.get<Desk>('desktop')
        if (remote) {
          check(
            remote.session === session && remote.profile === p.id && b.ticket === remote.id,
            'This session is no longer open on this device.',
            409,
          )
          await this.closeDesktop(remote)
        }
      } else {
        check(
          b.action === 'start' &&
            b.confirm === true &&
            typeof b.item === 'string' &&
            (b.item === 'template' || fileId.test(b.item)),
          'Confirms the launch of Studio on this device.',
        )
        const more: unknown = b.additional === undefined ? [] : b.additional
        check(
          Array.isArray(more) &&
            more.length < MAX_STUDIO_MASKS &&
            more.every((x) => typeof x === 'string' && fileId.test(x)) &&
            (!more.length || b.item !== 'template') &&
            new Set([b.item, ...more]).size === more.length + 1,
          'Check your mask selection. The test template is separate from uploads.',
        )
        await this.startDesktop(p, session, b.item, more)
      }
      return reply(this.desktopStatus(p, session))
    }
    if (path === 'finder' && post) return reply(await searchItems(await jsonBody(req, 1800)))
    if (path === 'wardrobe' && !post) {
      if (q.get('type') === 'username') {
        const username = limited(q.get('id'), 20, 2)
        return reply(
          await this.cached('wardrobe:username:' + username.toLowerCase(), 90000, () =>
            namedAvatar(username),
          ),
        )
      }
      const id = numeric(q.get('id') || ''),
        type = q.get('type') || 'avatar'
      check(type === 'avatar' || type === 'outfit' || type === 'bundle')
      return reply(await this.cached('wardrobe:' + type + ':' + id, 90000, () => wardrobe(type, id)))
    }
    // Keep anonymous video reads separate from the workshop and legacy
    // fitting room. Even a profile with configured keys must stay anonymous.
    if (path === 'video-asset' && !post) {
      const id = numeric(q.get('id') || '')
      try {
        return binary(await readAsset(id), 'application/octet-stream')
      } catch (e) {
        if (e instanceof Fault && e.status === 403)
          throw new Fault('Roblox does not share file ' + id + ' publicly.', 403)
        throw e
      }
    }
    if (path === 'wearable' && post) {
      const id = numeric((await jsonBody(req, 160)).id)
      const room = p.secrets.place && p.place === PLACE && p.universe === UNIVERSE && p.group === JAPAN
      try {
        return binary(
          await readAsset(id, p.secrets.catalog ? () => this.secret(p, 'catalog') : undefined),
          'application/octet-stream',
        )
      } catch (e) {
        if (
          !room ||
          !(e instanceof Fault) ||
          (e.status !== 403 && e.upstreamStatus !== 403 && e.upstreamStatus !== 401)
        )
          throw e
      }
      const productInfo = await this.cached('item:' + id, 3600000, () => product(id))
      check(
        [2, 8, 11, 12, 18, 41, 42, 43, 44, 45, 46, 47].includes(productInfo.kind),
        'Choose an R6 accessory.',
      )
      const cacheKey = 'wear:' + p.id + ':' + p.place + ':' + id
      const found = this.fittings.get(cacheKey)
      if (found) return reply(await found)
      const result = this.cached(cacheKey, 24 * 3600000, async () => {
        const minute = Math.floor(now / 60000)
        const quota = this.get<{ minute: number; used: number }>('fitting-window')
        const used = quota?.minute === minute ? quota.used : 0
        check(this.fittings.size < 2 && used < 12, 'Wait a moment before trying on more items.', 429)
        this.put('fitting-window', { minute, used: used + 1 })
        return inspectWearable(p, await this.secret(p, 'place'), id, productInfo.kind)
      }).finally(() => this.fittings.delete(cacheKey))
      this.fittings.set(cacheKey, result)
      return reply(await result)
    }
    if (path === 'asset' && !post) {
      const id = numeric(q.get('id') || '')
      return binary(
        await readAsset(id, p.secrets.catalog ? () => this.secret(p, 'catalog') : undefined),
        'application/octet-stream',
      )
    }
    if (path === 'catalog' && !post) {
      const v = await this.cached('catalog:' + p.group, 3600000, () => catalogue(p.group), q.has('force'))
      return reply(v)
    }
    if (path === 'submitted' && !post) {
      const id = numeric(q.get('id')!)
      const item = await product(id).catch(async (e) => {
        if (!p.secrets.market) throw e
        return asProduct(await readListing(p.group, id, await this.secret(p, 'market')))
      })
      return reply(item)
    }
    if (path === 'item' && !post)
      return reply(await this.cached('item:' + numeric(q.get('id')!), 3600000, () => product(q.get('id')!)))
    if (path === '3d' && !post) {
      const id = numeric(q.get('id')!)
      const key = await this.secret(p, 'catalog')
      const doc = await this.cached(
        '3d:' + p.id + ':' + id,
        900000,
        () => thumbnail3d(id, key),
        q.has('force'),
      )
      for (const hash of [doc.obj, doc.mtl, ...doc.textures]) this.put('cdn:' + hash, now + 3600000)
      return reply(doc)
    }
    if (path === 'part' && !post) {
      const key = limited(q.get('key'), 150, 10)
      check((this.get<number>('cdn:' + key) || 0) > now, 'Reload the 3D view.', 403)
      return binary(await blob3d(key), 'application/octet-stream')
    }
    if (path === 'thumbs' && !post) {
      const ids = [...new Set((q.get('ids') || '').split(',').map(numeric))]
      check(ids.length <= 60)
      return reply(await images(ids))
    }
    if (path === 'games' && !post) {
      const ids = [...new Set((q.get('ids') || '').split(',').map(numeric))]
      check(ids.length <= 25)
      const known = this.get<Record<string, any>>('games') || {}
      const missing = ids.filter(
        (id) =>
          !known[id] ||
          known[id].name === '[TITLE UNAVAILABLE]' ||
          known[id].at < now - (known[id].unavailable ? 3600000 : 604800000),
      )
      if (missing.length) {
        const list = await games(missing)
        const fresh = this.get<Record<string, any>>('games') || {}
        for (const game of list) fresh[game.place] = known[game.place] = { ...game, at: now }
        this.put('games', fresh)
      }
      return reply(ids.map((x) => known[x]).filter(Boolean))
    }
    if (path === 'sales/reports') {
      const storageKey = 'statements:' + p.group
      const versionKey = 'salesVersion:' + p.group
      const all = this.get<Record<string, Statement>>(storageKey) || {}
      if (!post) return reply(Object.values(all).sort((a, b) => b.month.localeCompare(a.month)))
      const body = await jsonBody(req, 1800)
      const month = limited(body.month, 7, 7),
        period = monthBounds(month)
      check(period && period.until <= now, 'Choose a month completed in UTC.')
      const previous = all[month]
      if (body.action === 'restore') {
        check(previous?.preferred && body.confirm === true, 'Confirm the restoration of the old lines.')
        this.ctx.storage.transactionSync(() => {
          this.sql.exec('DELETE FROM statement_skips WHERE g=? AND month=?', p.group, month)
          previous.preferred = false
          this.put(storageKey, all)
          this.put(versionKey, (this.get<number>(versionKey) || 0) + 1)
        })
        return reply(previous)
      }
      check(body.action === 'check' || body.action === 'prefer')
      const signature = limited(body.signature, 64, 64)
      const version = this.get<number>(versionKey) || 0
      const rows = this.sql
        .exec<{ v: string; linked: number }>(
          'SELECT s.v, EXISTS(SELECT 1 FROM sale_alias sa WHERE sa.g=s.g AND sa.id=s.id) AS linked FROM sales s WHERE s.g=? AND t>=? AND t<? AND NOT EXISTS(SELECT 1 FROM sale_alias sa WHERE sa.g=s.g AND sa.alias=s.id) ORDER BY t DESC,id',
          p.group,
          period.from,
          period.until,
        )
        .toArray()
        .map((r) => ({ ...JSON.parse(r.v), linked: !!r.linked }) as Sale)
      const posted = rows.filter((s) => s.price !== null)
      check(
        posted.length && (await statementSignature(posted)) === signature,
        'This month’s detailed sales are different from the file. No lines are ruled out.',
        409,
      )
      check((this.get<number>(versionKey) || 0) === version, 'Sales have changed.', 409)
      const prior = priorRows(rows)
      const candidates = prior.map(({ at, name, net, item }) => ({ at, name, net, item }))
      const unchanged =
        previous?.signature === signature &&
        JSON.stringify(previous.candidates) === JSON.stringify(candidates)
      if (body.action === 'prefer') {
        check(
          unchanged && body.confirm === true && prior.length > 0,
          'Check the queues before you rule them out.',
          409,
        )
      }
      let report: Statement = {
        signature,
        month,
        count: posted.length,
        net: posted.reduce((sum, s) => (s.status === 'cancelled' ? sum : sum + s.net), 0),
        checked: now,
        candidates,
        preferred: !!(previous?.preferred && unchanged),
      }
      this.ctx.storage.transactionSync(() => {
        if (previous?.preferred || body.action === 'prefer')
          this.sql.exec('DELETE FROM statement_skips WHERE g=? AND month=?', p.group, month)
        if (body.action === 'prefer' || report.preferred) {
          for (const row of prior)
            this.sql.exec('INSERT INTO statement_skips VALUES(?,?,?)', p.group, row.id, month)
          report.preferred = true
        }
        this.put(storageKey, { ...all, [month]: report })
        this.put(versionKey, version + 1)
      })
      return reply(report)
    }
    if (path === 'sales/links') {
      if (!post) {
        // Both records remain stored for manually confirmed links, making each link reversible.
        const paired = this.sql
          .exec<{ feed: string; statement: string }>(
            `
        SELECT a.v AS feed,b.v AS statement FROM sale_alias sa
        JOIN sales a ON a.g=sa.g AND a.id=sa.alias
        JOIN sales b ON b.g=sa.g AND b.id=sa.id
        WHERE sa.g=? ORDER BY b.t DESC LIMIT 200`,
            p.group,
          )
          .toArray()
        return reply(
          paired.map((row) => ({ feed: JSON.parse(row.feed), statement: JSON.parse(row.statement) })),
        )
      }
      const input = await jsonBody(req, 1800)
      check(
        input.confirm === true &&
          typeof input.feed === 'string' &&
          typeof input.statement === 'string' &&
          input.feed !== input.statement,
      )
      return reply(
        this.ctx.storage.transactionSync(() => {
          const load = (id: string) => {
            const x = this.sql
              .exec<StoreRow>('SELECT v FROM sales WHERE g=? AND id=?', p.group, id)
              .toArray()[0]
            check(x, 'Unknown sale.', 404)
            return JSON.parse(x.v) as Sale
          }
          const feed = load(input.feed),
            statement = load(input.statement)
          check(
            !this.sql.exec('SELECT id FROM statement_skips WHERE g=? AND id=?', p.group, feed.id).toArray()
              .length,
            'Restore this sale in the statement before reconciliation.',
            409,
          )
          this.put('salesVersion:' + p.group, (this.get<number>('salesVersion:' + p.group) || 0) + 1)
          if (input.action === 'unlink') {
            this.sql.exec(
              'DELETE FROM sale_alias WHERE g=? AND alias=? AND id=?',
              p.group,
              feed.id,
              statement.id,
            )
          } else {
            check(input.action === 'link' && compatible(statement, feed), 'Both sales do not match.', 409)
            const links = this.sql
              .exec(
                'SELECT alias FROM sale_alias WHERE g=? AND (alias IN (?,?) OR id IN (?,?)) LIMIT 1',
                p.group,
                feed.id,
                statement.id,
                feed.id,
                statement.id,
              )
              .toArray()
            check(!links.length, 'This sale is already close.', 409)
            this.sql.exec('INSERT INTO sale_alias(g,alias,id) VALUES(?,?,?)', p.group, feed.id, statement.id)
            this.sql.exec(
              'UPDATE sales SET v=? WHERE g=? AND id=?',
              JSON.stringify(mergeSale(feed, statement)),
              p.group,
              statement.id,
            )
          }
          return { ok: true }
        }),
      )
    }
    if (path === 'sales/view' && !post) {
      const version = this.get<number>('salesVersion:' + p.group) || 0
      return this.salesCache.read(p.group, version, q.get('version'), now, () => readSales(this.sql, p.group))
    }
    if (path === 'sales') {
      if (post) {
        const body = await jsonBody(req)
        check(Array.isArray(body) && body.length <= 500)
        let rows: Sale[]
        try {
          rows = body.map(normalize)
        } catch {
          throw new Fault('Invalid sale. Check the imported file.')
        }
        return reply(await this.importSales(p, rows))
      }
      const offset = Number(q.get('offset') || 0)
      check(Number.isSafeInteger(offset) && offset >= 0)
      const before = q.get('before'),
        after = q.get('after')
      if (before !== null || after !== null) {
        check(offset === 0 && before && after && /^\d{1,15}$/.test(before) && /^[\w+/]{22}$/.test(after))
      }
      const rows = readSales(this.sql, p.group, {
        offset,
        before: before === null ? null : Number(before),
        after,
      })
      return reply(rows.toArray().map(unpack))
    }
    if (path === 'sync' && post) {
      const b = await jsonBody(req, 4096)
      const result = await this.sync(p, limited(b.cursor || '', 1500))
      return reply(result)
    }
    if (path === 'verify') {
      const key = await this.secret(p, 'place')
      const id = 'probe:' + p.id
      if (post) {
        const body = await jsonBody(req, 2048)
        if (!body.inspect) return reply({ version: await latest(p, key) })
        const prior = this.get<{ task: string; at: number; version: string }>(id)
        if (prior && prior.at + 60000 > now) return reply({ version: prior.version, pending: true })
        const checkJob: Job = {
          id: crypto.randomUUID(),
          group: p.group,
          profile: p.id,
          place: p.place,
          universe: p.universe,
          created: now,
          due: now,
          next: now,
          name: 'Diagnostic',
          description: '',
          step: 'checking',
        }
        const nowTask = await startTask(checkJob, key, 'checking', undefined, true)
        this.put(id, { ...nowTask, at: now })
        return reply({ version: nowTask.version, pending: true })
      }
      const probe = this.get<{ task: string; at: number; version: string }>(id)
      check(probe && probe.at + 600000 > now, 'Run the place check again.')
      const result = await taskStatus(probe, key)
      if (!result) return reply({ pending: true, version: probe.version })
      return reply({
        pending: false,
        version: probe.version,
        inspection: this.inspection(p.id, 'template', result.inspection),
        archiveCount: Number(result.oldCount),
        nextZ: Number(result.nextZ),
      })
    }
    if (path === 'listings' && !post) {
      const key = await this.secret(p, 'market')
      const recent = await this.cached(
        'listings:' + p.group,
        60000,
        () => listCreator(p.group, key),
        q.has('force'),
      )
      return reply(recent)
    }
    if (path === 'offer' && post) {
      const b = await jsonBody(req, 7000)
      const id = numeric(b.id),
        key = await this.secret(p, 'market')
      const ref = 'purchase:' + p.group + ':' + id
      const permit = 'offer:' + p.group + ':' + session
      const prior = this.get<Receipt>(ref)
      if (prior && prior.state !== 'refused') return reply({ receipt: prior })
      check(
        !this.jobs().some((j) => j.marketId === id && j.group === p.group && j.sale?.state === 'waiting'),
        'Stop the automatic sale before publishing manually.',
        409,
      )
      if (b.action === 'estimate') return reply({ estimate: await estimate(p.group, id, key) })
      if (b.action === 'quote') {
        const order = await quote(p.group, b, key)
        this.put(permit, order)
        return reply({ order })
      }
      check(b.action === 'publish' && b.confirm === true, 'Confirm the publication.')
      const order = this.get<Order>(permit)
      check(
        order &&
          order.id === id &&
          order.group === p.group &&
          order.ticket === b.ticket &&
          b.acceptFee === order.fee &&
          b.acceptPrice === order.price,
        'Recapitulative different or expired. Check the form.',
        409,
      )
      check(
        await verifyCode(b.access, this.env.ACCESS_HASH),
        'The Rayro owner code is required to publish.',
        403,
      )
      await fresh(order, key)
      // No await between the final authorization check and consuming the single-use offer.
      const last = this.get<Receipt>(ref)
      check(
        (!last || last.state === 'refused') &&
          this.get<Order>(permit)?.ticket === order.ticket &&
          order.expires > Date.now() &&
          !this.jobs().some((j) => j.marketId === id && j.group === p.group && j.sale?.state === 'waiting'),
        'This offer is already used or expired.',
        409,
      )
      check(
        this.profile(p.id).secrets.market === p.secrets.market &&
          this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, Date.now()).toArray()
            .length,
        'Connection or modified key. Start again.',
        403,
      )
      const receipt: Receipt = { state: 'sending', order, at: Date.now() }
      this.put(permit, null)
      this.put(ref, receipt)
      await this.ctx.storage.sync()
      try {
        receipt.state = await submitOrder(order, key)
      } catch {
        receipt.state = 'unknown'
      }
      this.put(ref, receipt)
      this.put('cache:listings:' + p.group, null)
      this.put('cache:catalog:' + p.group, null)
      this.put('cache:item:' + id, null)
      return reply({ receipt })
    }
    if (path === 'market' && post) {
      const b = await jsonBody(req, 2048)
      check(b.confirm === p.group)
      return reply(await saleSchedule(numeric(b.id), p, await this.secret(p, 'market'), Number(b.start)))
    }
    if (path === 'project-history' && !post) return reply(projectHistory(this.sql, p.group, q))
    if (path === 'projects') {
      if (!post) {
        const docs = this.sql
          .exec<StoreRow>('SELECT v FROM docs WHERE g=?', p.group)
          .toArray()
          .map((x) => JSON.parse(x.v))
        return reply(docs.sort((a, b) => b.modified - a.modified))
      }
      const b = await jsonBody(req, 1_400_000)
      return reply(saveProject(this.ctx.storage, p.group, b, Date.now()))
    }
    if (path === 'accessory' && !post) {
      const id = q.get('id') || ''
      check(id === 'template' || fileId.test(id))
      const item =
        id === 'template'
          ? undefined
          : this.jobs().find(
              (j) => j.id === id && j.profile === p.id && (j.step === 'ready' || j.step === 'archived'),
            )
      check(item || (id === 'template' && p.secrets.place), 'Accessory not available.', 404)
      const data = this.get<string>('rbxm:' + p.id + ':' + id)
      check(data, 'Repeat the diagnosis or check the preparation.', 404)
      const name =
        (item?.name || 'template')
          .normalize('NFKD')
          .replace(/[^a-zA-Z0-9._-]+/g, '-')
          .replace(/^[.-]+/, '')
          .slice(0, 50) || 'Mask'
      return new Response(
        Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
        {
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': 'attachment; filename="' + name + '.rbxm"',
            'Cross-Origin-Resource-Policy': 'same-origin',
          },
        },
      )
    }
    if (path === 'jobs/batch' && post)
      return reply(await this.createBatch(p.id, await jsonBody(req, 90000), session))
    if (path === 'jobs/plan' && post) return reply(await this.planBatch(p.id, await jsonBody(req, 12000)))
    if (path === 'jobs/receipt' && !post) {
      const id = q.get('id') || ''
      const change = q.get('change')
      check(fileId.test(id) && (change === null || fileId.test(change)))
      const job = this.jobs().find((j) => j.id === id && j.group === p.group && j.profile === p.id)
      const received =
        !!job &&
        (change === null || this.get<{ change: string }>('last-edit:' + p.id + ':' + id)?.change === change)
      return reply({ received, job: job || null })
    }
    if (path === 'jobs') {
      if (!post)
        return reply(
          presentStudio(
            this.jobs().filter((j) => j.group === p.group),
            this.studioPlans(),
            this.get<Desk>('desktop'),
            session,
          ).sort((a, b) => b.created - a.created),
        )
      const body = await jsonBody(req, 12000)
      if (body.openStudio !== undefined)
        check(
          body.openStudio === true && body.action === 'create' && body.draft === false,
          'Only new preparations can start Studio.',
        )
      if (body.autoSale !== undefined)
        check(
          body.action === 'create' &&
            body.draft === false &&
            body.autoArchive === true &&
            body.sale === undefined &&
            typeof body.autoSale?.id === 'string',
          'Auto-sale requires a new preparation. Choose only one sale option.',
        )
      let sale: SalePlan | undefined
      if (body.sale !== undefined) {
        check(
          body.action === 'create' &&
            body.draft === false &&
            body.autoArchive === true &&
            body.sale &&
            typeof body.sale === 'object',
          'Sale plans require a new preparation and automatic matching.',
        )
        let authorized = false
        if (body.sale.authorization) {
          check(p.secrets.market, 'A separate Marketplace key is required.')
          check(
            body.confirmSale === p.group && (await verifyCode(body.ownerCode, this.env.ACCESS_HASH)),
            'Re-enter the Rayro owner code to authorize the sale.',
            403,
          )
          authorized = true
        }
        sale = await planSale(body.sale, dueTime(body.due, Date.now()), p.settingsVersion ?? 1, authorized)
        check(
          this.profile(p.id).secrets.market === p.secrets.market &&
            (this.profile(p.id).settingsVersion ?? 1) === (p.settingsVersion ?? 1) &&
            this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, Date.now()).toArray()
              .length,
          'The profile or session changed. Check the sale again.',
          409,
        )
      }
      delete body.ownerCode
      return reply(await this.changeJob(p, body, session, sale))
    }
    throw new Fault('Address not found.', 404)
  }

  blob(id: string) {
    return this.media.read(id)
  }
  async importSales(p: Account, raw: Sale[]) {
    const data = await Promise.all(raw.map((s) => this.vault.anonymous(p.group, s)))
    let added = 0,
      updated = 0
    this.ctx.storage.transactionSync(() => {
      for (const row of data) {
        let prev = this.sql
          .exec<StoreRow>(
            'SELECT v FROM sales WHERE g=? AND id=COALESCE((SELECT id FROM sale_alias WHERE g=? AND alias=?),?)',
            p.group,
            p.group,
            row.id,
            row.id,
          )
          .toArray()[0]
        if (!prev && row.buyer) {
          // On group exports the sale and the later accounting record can be minutes apart.
          // Join across formats only once. An ambiguous time window must not hide a second sale.
          const skew = accountingWindow
          const near = this.sql
            .exec<StoreRow>(
              `SELECT v FROM sales WHERE g=? AND t BETWEEN ? AND ?
                AND NOT EXISTS (SELECT 1 FROM sale_alias WHERE sale_alias.g = sales.g AND sale_alias.id = sales.id)
                AND NOT EXISTS (SELECT 1 FROM sale_alias WHERE sale_alias.g = sales.g AND sale_alias.alias = sales.id)`,
              p.group,
              row.at - skew,
              row.at + skew,
            )
            .toArray()
          const twins = near.filter((x) => {
            const old: Sale = JSON.parse(x.v)
            return (
              old.buyer === row.buyer &&
              old.item === row.item &&
              old.net === row.net &&
              (old.at === row.at || (old.price === null) !== (row.price === null))
            )
          })
          if (twins.length === 1) {
            const [twin] = twins
            prev = twin
            this.sql.exec(
              'INSERT OR REPLACE INTO sale_alias VALUES(?,?,?)',
              p.group,
              row.id,
              JSON.parse(twin.v).id,
            )
          }
        }
        const old: Sale | undefined = prev ? JSON.parse(prev.v) : undefined
        if (old) {
          row.id = old.id
          if (row.price === null && old.price !== null) row.at = old.at
        }
        const merged = old ? mergeSale(old, row) : row
        const value = JSON.stringify(merged)
        if (prev?.v === value) continue
        if (
          old &&
          old.price === null &&
          (merged.price !== null || merged.source !== 'Autre' || merged.status !== 'other')
        ) {
          const hidden = this.sql
            .exec<{ month: string }>('SELECT month FROM statement_skips WHERE g=? AND id=?', p.group, old.id)
            .toArray()[0]
          if (hidden) {
            this.sql.exec('DELETE FROM statement_skips WHERE g=? AND month=?', p.group, hidden.month)
            const reports = this.get<Record<string, Statement>>('statements:' + p.group) || {}
            delete reports[hidden.month]
            this.put('statements:' + p.group, reports)
          }
        }
        this.sql.exec('INSERT OR REPLACE INTO sales VALUES(?,?,?,?)', p.group, row.id, row.at, value)
        if (prev) updated++
        else added++
      }
      if (added || updated)
        this.put('salesVersion:' + p.group, (this.get<number>('salesVersion:' + p.group) || 0) + 1)
    })
    return { added, updated, count: raw.length }
  }
  async sync(p: Account, cursor: string) {
    const key = this.env[('SALES_' + p.group) as `SALES_${string}`] as string
    const page = await salePage(p.group, key, cursor)
    const result = await this.importSales(p, page.rows)
    const current = this.profile(p.id)
    current.syncAt = Date.now()
    current.syncState = 'ok'
    this.save(current)
    return { ...result, cursor: page.cursor }
  }
  jobs() {
    return this.sql
      .exec<StoreRow>('SELECT v FROM jobs')
      .toArray()
      .map((x) => JSON.parse(x.v) as Job)
  }
  saveJob(job: Job, edited = false) {
    if (job.sale?.state === 'waiting') {
      const persisted = this.jobs().find((j) => j.id === job.id)?.sale
      if (persisted && persisted.state !== 'waiting') job.sale = persisted
      else if (job.step === 'error' || job.step === 'cancelled') {
        job.sale.state = 'stopped'
        job.sale.note = 'Preparation interrupted. Review the sale manually.'
      }
    }
    job.revision = (job.revision || 0) + 1
    const previous = job.history?.at(-1)?.step
    milestone(job, Date.now(), edited)
    this.sql.exec(
      'INSERT OR REPLACE INTO jobs VALUES(?,?,?)',
      job.id,
      terminal.includes(job.step) ? null : job.next,
      JSON.stringify(job),
    )
    if (previous !== job.step) {
      const source = 'mask:' + job.id
      this.alerts.cancel(source)
      if (
        job.step === 'ready' ||
        job.step === 'error' ||
        (job.step === 'archived' && job.sale?.state !== 'waiting')
      )
        this.alerts.add(job.group, job.step, source)
    }
  }
  private known(profile: string, jobs: Job[]) {
    return references(profile, jobs, this.get<Mask[]>('masks') || [], this.get<string>('template'))
  }
  newJob(p: Account, b: any, now: number, jobs: Job[]): Job {
    const due = dueTime(b.due, now)
    if (!b.draft) check(p.secrets.place, 'Add a place key to Profiles before scheduling.')
    if (b.texture) {
      check(!b.image, 'Choose a new texture or an existing image.')
      check(
        typeof b.texture === 'string' &&
          fileId.test(b.texture) &&
          attachmentKinds(this.sql, p.group, [b.texture])[0]?.kind === 'image',
        'Invalid texture.',
      )
      if (!b.draft) check(p.secrets.assets, 'Add the key to the group images in Profiles.')
    } else numeric(b.image)
    if (b.geometry) {
      check(
        !b.mesh &&
          typeof b.geometry === 'string' &&
          fileId.test(b.geometry) &&
          attachmentKinds(this.sql, p.group, [b.geometry])[0]?.kind === 'mesh',
        'Not available for this group.',
      )
      if (!b.draft) check(p.secrets.mesh, meshAccess)
    }
    return {
      id: b.id,
      profile: p.id,
      group: p.group,
      autoArchive: b.autoArchive !== false,
      place: p.place,
      universe: p.universe,
      created: now,
      due,
      next: due,
      step: b.draft ? 'draft' : 'scheduled',
      name: limited(b.name, 50, 1),
      description: limited(b.description || '', 1000),
      texture: b.texture || storedTexture(jobs, p.id, b.image),
      image: b.texture ? undefined : numeric(b.image),
      geometry: b.geometry || undefined,
      mesh: !b.geometry && b.mesh ? numeric(b.mesh) : undefined,
    }
  }
  async createBatch(profileId: string, b: MaskBatch, session: string) {
    check(
      b &&
        typeof b.id === 'string' &&
        fileId.test(b.id) &&
        typeof b.draft === 'boolean' &&
        typeof b.autoArchive === 'boolean' &&
        Array.isArray(b.items) &&
        b.items.length >= 1 &&
        b.items.length <= batchLimit,
      'Check the number of textures and the method of preparation.',
    )
    const key = 'batch:' + profileId + ':' + b.id
    const signature = await digest(JSON.stringify(b))
    const previous = this.get<string>(key)
    const p = this.profile(profileId)
    const now = Date.now()
    const jobs = this.jobs()
    if (previous) {
      check(previous === signature, 'This series has already been saved with different parameters.', 409)
      const created = jobs.filter((j) => j.batch?.id === b.id && j.profile === p.id)
      await this.schedule()
      return created.sort((a, b) => a.batch!.index - b.batch!.index)
    }
    check(
      b.profile === p.id && p.id === p.group && b.place === p.place && b.universe === p.universe,
      'The destination of the profile has changed. Check the group and the place.',
      409,
    )
    const ids = new Set<string>(),
      textures = new Set<string>(),
      names = new Set<string>()
    const known = this.known(p.id, jobs)
    const prepared = b.items.map((row, index) => {
      check(
        row &&
          typeof row.id === 'string' &&
          fileId.test(row.id) &&
          ((typeof row.texture === 'string' && fileId.test(row.texture) && row.image === undefined) ||
            (row.texture === undefined && isId(row.image) && known.has(row.image))),
        'Invalid mask file or ID.',
      )
      check(
        !jobs.some((j) => j.id === row.id) && !ids.has(row.id),
        'This upload is already in the queue.',
        409,
      )
      const source = row.texture || known.get(row.image!)!.file
      const hash =
        this.get<TextureCache>('pixels:' + source)?.key || this.get<string>('png:' + source) || source
      check(!textures.has(hash), 'The same texture is present several times.')
      check(!b.draft || row.due === undefined, 'A draft does not trigger any preparation.')
      const job = this.newJob(
        p,
        {
          id: row.id,
          texture: row.texture,
          image: row.image,
          name: row.name,
          description: row.description,
          due: row.due,
          autoArchive: b.autoArchive,
          draft: b.draft,
        },
        now,
        jobs,
      )
      const name = job.name.normalize('NFC').toLowerCase()
      check(!names.has(name), 'Give each mask a separate name.')
      ids.add(row.id)
      textures.add(hash)
      names.add(name)
      job.batch = { id: b.id, index: index + 1, count: b.items.length }
      return job
    })
    // All checks have succeeded. No await before the SQLite transaction.
    this.ctx.storage.transactionSync(() => {
      if (b.openStudio !== undefined) {
        check(b.openStudio === true && !b.draft, 'Drafts cannot start Studio.')
        this.queueStudio(p, session, prepared)
      }
      if (b.autoSale !== undefined) this.reserve(p, session, b.autoSale, prepared)
      for (const row of prepared) this.saveJob(row)
      this.put(key, signature)
    })
    await this.schedule()
    return prepared
  }

  async planBatch(profileId: string, b: BatchPlan) {
    check(
      b &&
        typeof b.id === 'string' &&
        fileId.test(b.id) &&
        typeof b.batch === 'string' &&
        fileId.test(b.batch) &&
        ['now', 'later', 'draft'].includes(b.action) &&
        Array.isArray(b.items) &&
        b.items.length > 0 &&
        b.items.length <= batchLimit,
      'Check the series, masks and date.',
    )
    const signature = await digest(JSON.stringify(b))
    // Re-read after the asynchronous digest. Compare the complete selection to
    // its original times before touching any row or alarm.
    const p = this.profile(profileId)
    const now = Date.now()
    const key = 'plan:' + p.id + ':' + b.id
    const previous = this.get<string>(key)
    const all = this.jobs().filter(
      (j) => j.profile === p.id && j.group === p.group && j.batch?.id === b.batch,
    )
    check(
      !previous || previous === signature,
      'This scheduling has already been received with different parameters.',
      409,
    )
    check(
      b.profile === p.id && p.group === p.id && p.place === b.place && p.universe === b.universe,
      'The destination of the profile has changed. Check the group and the place.',
      409,
    )
    if (b.action !== 'draft' && !previous) check(p.secrets.place, 'Check the key to the place.')
    let order = 0
    const revised = b.items.map((row) => {
      check(row && typeof row.id === 'string' && fileId.test(row.id))
      const j = all.find((x) => x.id === row.id)
      check(
        j && j.place === p.place && j.universe === p.universe && j.batch && j.batch.index > order,
        'Invalid selection. Reload the series from the queue.',
        409,
      )
      order = j.batch.index
      if (previous) return j
      check(
        (row.current === 'draft' || row.current === 'scheduled') &&
          !j.sale &&
          j.step === row.current &&
          j.due === row.due &&
          ((!j.editedAt && row.expectedRevision === undefined) ||
            row.expectedRevision === (j.revision || 0)) &&
          !j.started &&
          !j.task &&
          !j.op &&
          !j.verifiedVersion &&
          (j.texture || (j.image && isId(j.image))) &&
          !j.geometry &&
          !j.mesh,
        'A mask has changed or its preparation has started. Reload the queue to check the dates.',
        409,
      )
      check(
        b.action === 'later' ? row.next !== undefined : row.next === undefined,
        'Invalid preparation time.',
      )
      if (b.action !== 'draft' && !j.image) check(p.secrets.assets, 'Check the image creation key.')
      const next = dueTime(row.next, now)
      j.step = b.action === 'draft' ? 'draft' : 'scheduled'
      j.due = j.next = next
      return j
    })
    if (!previous)
      this.ctx.storage.transactionSync(() => {
        for (const j of revised) this.saveJob(j)
        this.put(key, signature)
      })
    await this.schedule()
    return revised
  }

  async editJob(profileId: string, b: any) {
    check(
      typeof b.change === 'string' &&
        fileId.test(b.change) &&
        typeof b.draft === 'boolean' &&
        typeof b.autoArchive === 'boolean' &&
        Number.isSafeInteger(b.expectedRevision) &&
        b.expectedRevision >= 0,
      'Check the mask information.',
    )
    check(
      b.draft ? b.due === undefined : b.due !== undefined,
      'A change must keep a future date or remain in draft.',
    )
    const signature = await digest(JSON.stringify(b))
    // Read the latest state after the async digest. No await before the write.
    const now = Date.now(),
      p = this.profile(profileId),
      jobs = this.jobs()
    const current = jobs.find((j) => j.id === b.id && j.profile === p.id && j.group === p.group)
    check(current, 'Preparation not found.', 404)
    const key = 'last-edit:' + p.id + ':' + current.id
    const saved = this.get<{ change: string; signature: string }>(key)
    if (saved?.change === b.change) {
      check(
        saved?.signature === signature,
        'This amendment has already been received with different content.',
        409,
      )
      await this.schedule()
      return current
    }
    check(
      editableJob(current, now) && (current.revision || 0) === b.expectedRevision,
      'The mask has changed or its preparation has begun. Your input remains available in the editor.',
      409,
    )
    check(
      current.place === p.place &&
        current.universe === p.universe &&
        p.place === b.place &&
        p.universe === b.universe,
      'The profile targets another place. Check the destination.',
      409,
    )
    check(!current.sale, 'This job has a sale plan. Make a separate draft to change it.', 409)
    const changed = this.newJob(p, b, now, jobs)
    changed.created = current.created
    changed.history = current.history
    changed.batch = current.batch
    changed.revision = current.revision
    changed.editedAt = now
    if (current.batch) {
      check(!changed.mesh && !changed.geometry, 'The masks of a series keep the model of the place.')
      const known = this.known(p.id, jobs)
      check(!changed.image || known.has(changed.image), 'For a series, choose a library image or a new PNG.')
      const source = (j: Job) => j.texture || (j.image && known.get(j.image)?.file)
      const hash = (j: Job) => {
        const file = source(j)
        if (!file) return
        return this.get<TextureCache>('pixels:' + file)?.key || this.get<string>('png:' + file) || file
      }
      const pixels = hash(changed)
      for (const other of jobs) {
        if (
          other.id === current.id ||
          other.profile !== p.id ||
          other.batch?.id !== current.batch.id ||
          other.step === 'cancelled'
        )
          continue
        check(!matchingName(changed.name, other.name), 'This name already exists in the series.')
        check(
          !(changed.image && other.image === changed.image) && !(pixels && pixels === hash(other)),
          'This texture already exists in the series.',
        )
      }
    }
    this.ctx.storage.transactionSync(() => {
      this.saveJob(changed, true)
      this.put(key, { change: b.change, signature })
    })
    await this.schedule()
    return changed
  }
  async changeJob(p: Account, b: any, session: string, sale?: SalePlan) {
    check(typeof b.id === 'string' && fileId.test(b.id))
    if (b.action === 'edit') return this.editJob(p.id, b)
    const now = Date.now()
    const jobs = this.jobs()
    let j = jobs.find((s) => s.id === b.id)
    if (b.action === 'create') {
      if (j) {
        check(j.profile === p.id)
        return j
      }
      check(
        (b.place === undefined && b.universe === undefined) ||
          (p.place === b.place && p.universe === b.universe),
        'The destination of the profile has changed. Check the UGC place.',
        409,
      )
      j = this.newJob(p, b, now, jobs)
      if (sale) j.sale = sale
      if (b.autoSale !== undefined || b.openStudio === true) {
        const job = j
        this.ctx.storage.transactionSync(() => {
          if (b.openStudio === true) this.queueStudio(p, session, [job])
          if (b.autoSale !== undefined) this.reserve(p, session, b.autoSale, [job])
          this.saveJob(job)
        })
        await this.schedule()
        return job
      }
    } else {
      check(j && j.profile === p.id, 'Preparation not found.', 404)
      if (['launch', 'reschedule', 'cancel'].includes(b.action))
        check(
          (!j.editedAt && b.expectedRevision === undefined) || b.expectedRevision === (j.revision || 0),
          'The preparation has changed. Close this window and check the new date in the queue.',
          409,
        )
      if (b.action === 'checkListing') {
        check(
          j.step === 'ready' && j.autoArchive && j.verifiedVersion && !j.marketId,
          'Automatic matching must be on.',
        )
        const key = 'find-submission:' + j.id
        check((this.get<number>(key) ?? 0) <= now, 'Wait one minute before checking again.', 429)
        this.put(key, now + 60000)
        this.put('cache:listings:' + j.group, null)
        this.put('cache:catalog:' + j.group, null)
        j.nextCheck = now
        this.saveJob(j)
        await this.schedule()
        return j
      }
      if (b.action === 'stopSale') {
        check(
          j.sale?.state === 'waiting' && b.expectedRevision === j.revision,
          'The sale status changed. Refresh the queue.',
          409,
        )
        this.stopRelease(j, 'Stopped by the owner.', true)
        await this.schedule()
        return j
      }
      if (
        j.sale?.state === 'waiting' &&
        ['withdraw', 'cancel', 'reschedule', 'retry', 'auto', 'archive'].includes(b.action)
      )
        throw new Fault('Stop automatic publication before changing this preparation.', 409)
      if (b.action === 'launch') {
        if (j.geometry && !j.mesh) check(p.secrets.mesh, meshAccess)
        check(
          j.step === 'draft' && p.secrets.place && (!j.texture || j.image || p.secrets.assets),
          'Add the required keys to this profile before starting the draft.',
        )
        check(j.place === p.place && j.universe === p.universe, 'The profile targets another place.')
        const due = dueTime(b.due, now)
        j.next = j.due = due
        j.step = 'scheduled'
      } else if (b.action === 'withdraw') {
        const studio = this.get<Desk>('desktop')
        check(
          !studio || studio.until <= now || !(studio.items || [studio.item]).includes(j.id),
          'Close the Studio session before removing this mask.',
          409,
        )
        check(
          j.step === 'ready' &&
            !j.marketId &&
            j.verifiedVersion &&
            j.image &&
            b.confirm === true &&
            b.version === j.verifiedVersion,
          'Confirm the unsubmitted copy and its version before removing it.',
        )
        check(
          j.universe === p.universe && j.place === p.place && p.secrets.place,
          'Check the place and its key.',
        )
        j.step = 'withdrawing'
        j.started = undefined
        j.reason = undefined
        j.next = now
        j.nextCheck = undefined
        j.autoArchive = false
        j.tries = 0
      } else if (b.action === 'cancel') {
        check(
          j.step === 'draft' || j.step === 'scheduled' || j.step === 'error',
          'This upload has already started.',
        )
        j.step = 'cancelled'
      } else if (b.action === 'reschedule') {
        check(
          j.step === 'scheduled' && !j.started && !j.task && !j.op && b.due !== undefined,
          'This mask is no longer scheduled.',
        )
        j.due = j.next = dueTime(b.due, now)
      } else if (b.action === 'retry') {
        check(j.step === 'error')
        if (j.unsafeRetry)
          check(b.confirm === true, 'First check in the Creator Hub if the file has already been created.')
        if (b.image && !j.image && !j.task) {
          j.image = numeric(b.image)
          j.imageCreated = false
          j.texture = storedTexture(jobs, p.id, j.image)
          j.op = undefined
        }
        if (b.mesh && j.image && j.geometry && !j.mesh && !j.task) j.mesh = numeric(b.mesh)
        j.step =
          j.task && j.stage
            ? j.stage
            : j.verifyAfter
              ? 'verifying'
              : j.resume === 'withdrawing'
                ? 'withdrawing'
                : j.op
                  ? 'texture'
                  : j.marketId
                    ? 'archiving'
                    : 'checking'
        j.readbacks = 0
        j.reason = undefined
        j.next = now
        j.tries = 0
        j.started = undefined
        j.unsafeRetry = false
        j.resume = undefined
      } else if (b.action === 'auto') {
        check(j.step === 'ready' || j.step === 'draft' || j.step === 'scheduled')
        j.autoArchive = !!b.autoArchive
        j.awaitingReview = j.reviewId = undefined
        j.nextCheck = j.autoArchive && j.step === 'ready' ? now : undefined
        j.reason = undefined
      } else if (b.action === 'archive') {
        check(j.step === 'ready', 'The copy must be ready before archiving.')
        check(b.confirm === true, 'Confirm the record before archiving.')
        const asset = numeric(b.marketId)
        const x = await product(asset).catch(async (e) => {
          if (!p.secrets.market) throw e
          return asProduct(await readListing(p.group, asset, await this.secret(p, 'market')))
        })
        check(x.group === j.group && x.kind === 42, 'Choose a face accessory from this group.')
        check(
          matchingName(x.name, j.name) || b.acceptName === x.name,
          'Name Roblox different. Check the record before confirming the archive.',
        )
        const all = this.jobs()
        check(!all.some((other) => other.marketId === x.id), 'This object is already associated.')
        check(all.find((o) => o.id === b.id)?.step === 'ready', 'Archiving already started.', 409)
        archiveReady(j, x.id, false, Date.now())
      } else throw new Fault('Unknown action.')
    }
    this.saveJob(j)
    await this.schedule()
    return j
  }
  private installedCheck(jobs: Job[]) {
    if (!this.env.STUDIO_REMOTE || !jobs.some((j) => j.step === 'scheduled')) return
    const p = this.profiles().find((x) => x.id === JAPAN)
    if (!p?.secrets.place || p.group !== JAPAN || p.place !== PLACE || p.universe !== UNIVERSE) return
    return releaseCheckAt(jobs, this.get<{ at: number }>('studio-version')?.at)
  }
  private async checkRelease() {
    const now = Date.now()
    const old = this.get<{ at: number; updating: boolean }>('studio-version')
    if (old && old.at + (old.updating ? 18_000 : 60_000) > now) return old.updating
    const key = crypto.randomUUID().replaceAll('-', '')
    this.put('studio-version', { at: now, updating: !!old?.updating })
    const result = await control(
      this.env.STUDIO_REMOTE,
      key,
      'check',
      this.get<string>('studio-installation'),
    )
    if (result.receipt) this.put('studio-installation', result.receipt)
    const updating = result.phase === 'updating'
    if (this.get<{ at: number }>('studio-version')?.at === now)
      this.put('studio-version', { at: now, updating })
    return updating
  }
  private async checkStudio(row: Desk) {
    // The guest exits automatically after three minutes without its viewer.
    // No new connection or deadline extension is requested by this check.
    this.put('desktop', { ...row, heartbeat: Date.now() + 55_000 })
    try {
      const state = await control(this.env.STUDIO_REMOTE, row.id, 'alive')
      const latest = this.get<Desk>('desktop')
      if (state.phase === 'closed' && latest?.id === row.id && latest.phase === 'open')
        await this.closeDesktop(latest)
    } catch {
      /* Let the next probe or the absolute deadline take over. */
    }
    await this.schedule()
  }
  desktopStatus(p: Account, session: string) {
    const now = Date.now()
    const row = this.get<Desk>('desktop')
    const active = row && row.until > now ? row : undefined
    const owned = active?.session === session && active.profile === p.id
    const release = this.get<{ at: number; updating: boolean }>('studio-version')
    const { remaining, limit, next, minutes } = allowance(this.get<Usage[]>('desktop-history'), now)
    return {
      serverTime: now,
      supported:
        !!this.env.STUDIO_REMOTE &&
        !!p.secrets.place &&
        p.id === JAPAN &&
        p.place === PLACE &&
        p.universe === UNIVERSE,
      template: !!this.get('rbxm:' + p.id + ':template'),
      launchBefore: (this.sessionExpiry(session) || 0) - preparationLimit - minutes * 60_000,
      launchAlerts: this.alerts.watchDesktop(session, p.group),
      remaining,
      limit,
      next,
      minutes: owned ? (active.minutes ?? 12) : minutes,
      phase: !active ? 'off' : owned ? active.phase : 'occupied',
      until: active?.until,
      item: owned ? active.item : undefined,
      items: owned ? active.items || [active.item] : undefined,
      ticket: owned ? active.id : undefined,
      stage: owned ? active.step : undefined,
      started: owned ? active.started : undefined,
      updating: !active && !!release?.updating && release.at + 60_000 > now,
      allocatedAt: owned ? active.allocatedAt : undefined,
      failed: !active && this.get<string>('desktop-error') === session,
    }
  }
  private dropTransfer(id: string) {
    if (this.get<Transfer>('desktop-transfer')?.id !== id) return
    this.sql.exec("DELETE FROM meta WHERE k IN ('desktop-transfer','desktop-package')")
  }
  private async desktopFiles(req: Request, id: string) {
    const invalid = 'Access to closed files.'
    const bearer = req.headers.get('Authorization') || ''
    const state = this.get<Transfer>('desktop-transfer')
    check(
      state &&
        state.id === id &&
        /^Bearer [\w-]{43}$/.test(bearer) &&
        (await verifyCode(bearer.slice(7), state.proof)),
      invalid,
      401,
    )
    const row = this.get<Desk>('desktop'),
      current = this.get<Transfer>('desktop-transfer')
    const now = Date.now()
    check(
      current &&
        current.id === id &&
        current.until > now &&
        row?.id === id &&
        row.phase === 'preparing' &&
        row.until > now &&
        this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', row.session, now).toArray().length,
      invalid,
      410,
    )
    if (req.method === 'POST') {
      check(current.reads > 0, invalid, 409)
      this.dropTransfer(id)
      return reply({ received: true })
    }
    check(current.reads < 3, invalid, 410)
    const packet = this.get<{ session: string }>('desktop-package')
    check(packet && packet.session === id, invalid, 410)
    this.put('desktop-transfer', {
      ...current,
      reads: current.reads + 1,
      until: Math.min(current.until, now + 35_000),
    })
    return reply(packet)
  }
  async closeDesktop(remote: Desk) {
    if (this.get<Desk>('desktop')?.id !== remote.id) return
    // A close is only a hint to refresh. Never take it as proof of submission.
    if (remote.phase === 'open') {
      const ids = remote.items || [remote.item]
      for (const j of this.jobs()) {
        if (
          j.profile !== remote.profile ||
          !ids.includes(j.id) ||
          j.step !== 'ready' ||
          !j.autoArchive ||
          !j.nextCheck ||
          j.marketId
        )
          continue
        this.put('cache:listings:' + j.group, null)
        this.put('cache:catalog:' + j.group, null)
        j.nextCheck = Date.now()
        this.saveJob(j)
      }
    }
    this.alerts.cancel('desktop:' + remote.id)
    this.dropTransfer(remote.id)
    if (remote.until <= Date.now() && remote.phase === 'closing') {
      this.put('desktop', null)
      return
    }
    // Immediately invalidate new connections, then terminate the guest to close
    // any existing socket. A failed shutdown is retried by the same durable alarm.
    this.put('desktop', {
      ...remote,
      phase: 'closing',
      sealed: undefined,
      retry: Date.now() + 25000,
      until: remote.phase === 'closing' ? remote.until : Math.max(remote.until, Date.now() + 55000),
    })
    await this.schedule()
    try {
      const stopped = await control(this.env.STUDIO_REMOTE, remote.id)
      if (this.get<Desk>('desktop')?.id === remote.id) {
        const now = Date.now()
        const allocatedAt =
          remote.allocatedAt ?? stopped.allocatedAt ?? (stopped.unassigned ? now : undefined)
        const history = allowance(
          this.get<Usage[]>('desktop-history'),
          now,
          remote.started,
          allocatedAt,
        ).entries
        this.put(
          'desktop-history',
          stopped.unassigned && !remote.allocatedAt
            ? history.filter((e) => e.at !== remote.started)
            : history,
        )
        this.put('desktop', null)
      }
    } catch {
      /* The sandbox also has an independent, enforced time limit. */
    }
    await this.schedule()
  }
  private desktopFailure(row: Desk) {
    this.put('desktop-error', row.session)
    this.alerts.add(row.profile, 'desktopError', 'connection-error:' + row.session, row.session)
  }
  private async pollDesktop(row: Desk) {
    this.put('desktop', { ...row, poll: Date.now() + 15000 })
    try {
      const result = await control(this.env.STUDIO_REMOTE, row.id, 'status')
      await this.receiveDesktop(row, result)
    } catch {
      const current = this.get<Desk>('desktop')
      if (
        current?.id === row.id &&
        current.phase === 'preparing' &&
        current.poll &&
        current.poll > Date.now() + 4000
      )
        this.put('desktop', { ...current, poll: Date.now() + 3500 })
    }
  }
  async receiveDesktop(row: Desk, result: RemoteResult) {
    const current = this.get<Desk>('desktop')
    if (current?.id !== row.id || current.phase !== 'preparing') return
    if (current.until <= Date.now()) {
      this.desktopFailure(row)
      await this.closeDesktop(current)
      return
    }
    if (result.phase === 'ready' && result.expires * 1000 > Date.now()) {
      this.dropTransfer(row.id)
      const sealed = await this.vault.seal(JSON.stringify(result), sealLabel(row))
      const latest = this.get<Desk>('desktop')
      if (latest?.id === row.id && latest.phase === 'preparing' && latest.until > Date.now()) {
        this.put('desktop', {
          ...latest,
          phase: 'open',
          step: undefined,
          poll: undefined,
          allocatedAt: result.allocatedAt ?? latest.allocatedAt,
          heartbeat: Date.now() + 184_000,
          sealed,
          until: Math.min(
            (result.allocatedAt ?? latest.allocatedAt ?? Date.now()) + (latest.minutes ?? 12) * 60_000,
            result.expires * 1000,
          ),
        })
        if (latest.plan && this.profile(latest.profile).secrets.market) {
          for (const j of this.jobs())
            if (latest.items?.includes(j.id) && j.step === 'ready' && j.autoArchive && !j.awaitingReview) {
              j.nextCheck = Date.now() + 15000
              this.saveJob(j)
            }
        }
        this.alerts.add(row.profile, 'desktop', 'desktop:' + row.id, row.session)
      }
    } else if (result.phase === 'updating') {
      // No personal session is created during a release update.
      this.ctx.storage.transactionSync(() => {
        this.dropTransfer(row.id)
        this.put('studio-version', { at: Date.now(), updating: true })
        // The provider explicitly confirmed it did not create a guest.
        if (
          current.plan &&
          !current.allocatedAt &&
          current.plan.until > Date.now() &&
          this.sessionExpiry(current.session) &&
          (this.profile(current.profile).settingsVersion ?? 1) === current.plan.version
        )
          this.put(planKey(current.plan), { ...current.plan, retry: Date.now() + 65000 })
        this.put(
          'desktop-history',
          allowance(this.get<Usage[]>('desktop-history'), Date.now()).entries.filter(
            (entry) => entry.at !== row.started,
          ),
        )
        this.put('desktop', null)
      })
    } else if (result.phase === 'waiting' || result.phase === 'launch') {
      const allocatedAt = result.allocatedAt ?? current.allocatedAt
      this.put('studio-version', { at: Date.now(), updating: false })
      this.put('desktop', {
        ...current,
        step: result.phase,
        allocatedAt,
        poll: Date.now() + 700,
      })
    } else {
      this.desktopFailure(row)
      await this.closeDesktop(row)
    }
    await this.schedule()
  }
  private studioPlans(): StudioPlan[] {
    return this.sql
      .exec<StoreRow>("SELECT v FROM meta WHERE k LIKE 'studio-plan:%'")
      .toArray()
      .map((row) => JSON.parse(row.v))
  }
  private dropPlan(plan: StudioPlan) {
    this.sql.exec('DELETE FROM meta WHERE k=?', planKey(plan))
  }
  private queueStudio(p: Account, session: string, jobs: Job[]) {
    const status = this.desktopStatus(p, session)
    check(status.supported, 'Remote Studio is unavailable for this profile.', 403)
    check(status.remaining > 0, 'No Studio minutes remaining. Schedule preparation only.', 409)
    const expires = (this.sessionExpiry(session) || 0) - preparationLimit - status.minutes * 60_000
    const plan = makePlan(jobs, session, p.settingsVersion ?? 1, expires, Date.now())
    this.put(planKey(plan), plan)
  }
  private async launchPlanned(plan: StudioPlan) {
    const now = Date.now()
    const state = planState(plan, this.jobs(), now)
    const p = this.profile(plan.profile)
    const status = this.desktopStatus(p, plan.session)
    if (
      state !== 'ready' ||
      !status.supported ||
      !status.remaining ||
      (p.settingsVersion ?? 1) !== plan.version ||
      !this.sessionExpiry(plan.session)
    ) {
      this.dropPlan(plan)
      if (state !== 'changed')
        this.alerts.add(plan.profile, 'desktopError', 'connection-error:' + plan.session, plan.session)
      return
    }
    if (this.get<Desk>('desktop') || status.updating) {
      this.put(planKey(plan), { ...plan, retry: now + 15000 })
      return
    }
    try {
      await this.startDesktop(p, plan.session, plan.ids[0], plan.ids.slice(1), plan)
    } catch {
      const current = this.get<StudioPlan>(planKey(plan))
      if (current) {
        if (this.get<Desk>('desktop')) this.put(planKey(plan), { ...plan, retry: Date.now() + 15000 })
        else {
          this.dropPlan(plan)
          this.alerts.add(plan.profile, 'desktopError', 'connection-error:' + plan.session, plan.session)
        }
      }
      // A dispatch with an uncertain result has already consumed the plan.
      // Opening another paid session here would not be safe.
    }
  }
  async startDesktop(p: Account, session: string, item: string, additional: string[], plan?: StudioPlan) {
    const access = token()
    const proof = await digest(access)
    const progress = plan && additional.length ? token() : undefined
    const progressHash = progress && (await digest(progress))
    p = this.profile(p.id)
    const t = Date.now()
    const status = this.desktopStatus(p, session)
    check(status.supported, 'Remote Studio is not enabled for this place.', 403)
    check(status.phase === 'off' && !this.get<Desk>('desktop'), 'A session is already open or closed.', 409)
    check(status.remaining > 0, 'Credit insufficient time to open a new session.', 429)
    const jobs = this.jobs()
    const items = [item, ...additional]
    const related = this.studioPlans().filter((r) => r.ids.some((id) => items.includes(id)))
    if (plan)
      check(
        related.length === 1 &&
          related[0].session === session &&
          planKey(related[0]) === planKey(plan) &&
          planState(plan, jobs, t) === 'ready' &&
          plan.version === (p.settingsVersion ?? 1),
        'The scheduled Studio launch changed.',
        409,
      )
    check(
      related.every((r) => r.session === session),
      'Another device scheduled Studio for this mask.',
      409,
    )
    const payload = items.map((id) => {
      const job =
        id === 'template'
          ? undefined
          : jobs.find(
              (j) =>
                j.id === id &&
                j.profile === p.id &&
                j.group === p.group &&
                j.place === p.place &&
                j.universe === p.universe &&
                j.step === 'ready' &&
                j.verifiedVersion &&
                !j.awaitingReview &&
                !j.marketId &&
                j.image,
            )
      check(id === 'template' || job, 'This mask is no longer waiting for submission.', 409)
      const file = this.get<string>('rbxm:' + p.id + ':' + id)
      check(
        file,
        job
          ? 'The copy of this mask has not been verified.'
          : 'Runs the diagnostic of the place to create the model file.',
        409,
      )
      return {
        file,
        mesh: job?.mesh || MESH,
        image: job?.image || TEMPLATE,
        name: job?.name || 'template',
        description: job?.description || '',
      }
    })
    check(
      new Set(payload.map((row) => row.mesh + ':' + row.image)).size === items.length,
      'Two masks share the same mesh and texture. Open only one of them.',
    )
    check(
      this.sql
        .exec(
          'SELECT k FROM sessions WHERE k=? AND expires>?',
          session,
          t + status.minutes * 60_000 + preparationLimit,
        )
        .toArray().length,
      'Reconnect this device before starting Studio.',
      401,
    )
    const monitor = !!(
      progress &&
      p.secrets.market &&
      items.every((id) => jobs.some((j) => j.id === id && j.autoArchive))
    )
    const row: Desk = {
      plan,
      progressHash: monitor ? progressHash : undefined,
      id: crypto.randomUUID().replaceAll('-', ''),
      profile: p.id,
      session,
      item,
      items,
      started: t,
      phase: 'preparing',
      until: t + preparationLimit,
      minutes: status.minutes,
    }
    // Nothing may yield between checking the one-session lock and acquiring it.
    this.ctx.storage.transactionSync(() => {
      for (const pending of related) this.dropPlan(pending)
      this.put('desktop', row)
      this.put('desktop-error', null)
      this.alerts.cancel('connection-error:' + row.session)
      this.put('desktop-history', [
        ...allowance(this.get<Usage[]>('desktop-history'), t).entries,
        { at: t, minutes: status.minutes },
      ])
      this.put('desktop-transfer', { id: row.id, proof, until: t + preparationLimit, reads: 0 })
      this.put('desktop-package', {
        session: row.id,
        ...payload[0],
        prepared: item !== 'template' ? true : undefined,
        progress: monitor ? progress : undefined,
        additional: additional.length ? payload.slice(1) : undefined,
      })
    })
    await this.schedule()
    try {
      const link = await control(
        this.env.STUDIO_REMOTE,
        row.id,
        { access, minutes: status.minutes },
        this.get<string>('studio-installation'),
      )
      if (link.receipt) this.put('studio-installation', link.receipt)
      await this.receiveDesktop(row, link)
    } catch (e) {
      if (this.get<Desk>('desktop')?.id === row.id) {
        if (plan) this.desktopFailure(row)
        await this.closeDesktop(row)
      } else
        try {
          await control(this.env.STUDIO_REMOTE, row.id)
        } catch {}
      throw e
    } finally {
      await this.schedule()
    }
  }
  async schedule() {
    const jobs = this.jobs(),
      next = runnable(jobs, this.get<string>('active'))
    const work = this.profiles()
      .filter((x) => x.syncAuto)
      .map((x) => (x.syncAt || 0) + 900000)
    if (next) work.push(next.next)
    for (const plan of this.studioPlans()) work.push(planWake(plan, jobs, Date.now()))
    const release = this.installedCheck(jobs)
    if (release !== undefined) work.push(release)
    const video = this.videos.next()
    if (video) work.push(video)
    const alert = this.alerts.next()
    if (alert) work.push(alert)
    const row = this.get<Desk>('desktop')
    if (row) work.push(Math.min(row.until, row.retry || Infinity))
    if (row?.phase === 'open' && row.heartbeat) work.push(row.heartbeat)
    // Let an active browser use its faster status loop. If the screen locks,
    // keep preparing a subscribed desktop even with no browser tabs open.
    if (row?.phase === 'preparing' && row.poll) work.push(row.poll + 3500)
    for (const job of jobs) {
      if (job.step === 'ready' && job.nextCheck && job.autoArchive) work.push(job.nextCheck)
      const releaseAt = saleDeadline(job)
      if (releaseAt !== undefined) work.push(releaseAt)
    }
    if (!work.length) return this.ctx.storage.deleteAlarm()
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 250, Math.min(...work)))
  }

  private saleRule(p: Account, session: string) {
    const rule = this.get<AutoSale>('auto-sale:' + p.id + ':' + session)
    if (
      !p.secrets.market ||
      !rule ||
      rule.profileVersion !== (p.settingsVersion ?? 1) ||
      rule.group !== p.group ||
      rule.until <= Date.now()
    )
      return null
    return rule
  }
  private reserve(p: Account, session: string, use: UseAutoSale, jobs: Job[]) {
    const rule = this.saleRule(p, session)
    check(
      rule && this.sessionExpiry(session) && this.profile(p.id).settingsVersion === p.settingsVersion,
      'Auto-sale is no longer active on this device. Review your settings.',
      409,
    )
    const updated = allocateSales(rule, use, jobs)
    this.put('auto-sale:' + p.id + ':' + session, updated)
  }
  private sessionExpiry(session: string) {
    return this.sql
      .exec<{ expires: number }>('SELECT expires FROM sessions WHERE k=? AND expires>?', session, Date.now())
      .toArray()[0]?.expires
  }
  private revokeRule(key: string, rule: AutoSale) {
    this.sql.exec('DELETE FROM meta WHERE k=?', key)
    for (const job of this.jobs()) {
      if (job.profile === rule.group && job.sale?.rule === rule.id && job.sale.state === 'waiting')
        this.stopRelease(job, 'Auto-sale was disabled. The preparation is unchanged.', true)
    }
  }
  private endRules(session?: string, profile?: string) {
    for (const plan of this.studioPlans())
      if ((!session || session === plan.session) && (!profile || profile === plan.profile))
        this.dropPlan(plan)
    const prefix = 'auto-sale:' + (profile ? profile + ':' : '')
    const records = this.sql
      .exec<{ k: string; v: string }>('SELECT k,v FROM meta WHERE k LIKE ?', prefix + '%')
      .toArray()
    for (const row of records) {
      if (!session || row.k.endsWith(':' + session)) this.revokeRule(row.k, JSON.parse(row.v))
    }
  }
  private async configureSale(p: Account, session: string, b: any) {
    const record = 'auto-sale:' + p.id + ':' + session
    const before = this.saleRule(p, session)
    if (b.action === 'disable') {
      check(before && before.id === b.id, 'Auto-sale has changed. Refresh first.', 409)
      this.ctx.storage.transactionSync(() => this.revokeRule(record, before))
      await this.schedule()
      return { rule: null }
    }
    check(b.action === 'enable' || b.action === 'preview', 'Unknown auto-sale action.')
    check(!before, 'Turn off the previous auto-sale before creating another.', 409)
    check(
      p.secrets.place && p.secrets.assets && p.id === p.group,
      'Connect the UGC place and the PNG key first.',
    )
    if (b.action === 'enable') {
      check(
        b.confirmGroup === p.group && b.expectedVersion === (p.settingsVersion ?? 1) && b.confirm === true,
        'Confirm the group and publishing limits.',
        409,
      )
      check(await verifyCode(b.ownerCode, this.env.ACCESS_HASH), 'Enter your Rayro owner code.', 403)
    }
    check(!p.secrets.market || !b.marketKey, 'Update your Marketplace key in Profiles first.', 409)
    const key = p.secrets.market ? await this.secret(p, 'market') : cloudKey(b.marketKey)
    if (!p.secrets.market) {
      for (const role of ['assets', 'catalog', 'mesh', 'place'] as const)
        if (p.secrets[role]) check(key !== (await this.secret(p, role)), 'Use a separate Marketplace key.')
    }
    if (b.action === 'preview') return { fee: await previewFee(key) }
    const version = (p.settingsVersion ?? 1) + (p.secrets.market ? 0 : 1)
    const expires = this.sessionExpiry(session)
    check(expires, 'Sign in again before enabling auto-sale.', 403)
    const [rule, sealed] = await Promise.all([
      makeAutoSale(b, p.group, version, expires),
      p.secrets.market || this.vault.seal(key, p.id + ':market'),
      checkMarketplace(p.group, key),
    ])
    const profile = this.profile(p.id)
    check(
      this.sessionExpiry(session) &&
        !this.saleRule(profile, session) &&
        profile.settingsVersion === p.settingsVersion &&
        profile.secrets.market === p.secrets.market,
      'Your session or settings changed. Refresh and try again.',
      409,
    )
    this.ctx.storage.transactionSync(() => {
      if (!profile.secrets.market) {
        profile.settingsVersion = version
        profile.secrets.market = sealed
        this.save(profile)
      }
      this.put(record, rule)
    })
    return { rule, profile: this.public(profile) }
  }
  private stopRelease(job: Job, note: string, requested = false) {
    if (!job.sale) return
    job.sale.state = 'stopped'
    job.sale.note = note
    job.sale.next = undefined
    this.saveJob(job)
    if (!requested) this.alerts.add(job.group, 'saleError', 'sale:' + job.id)
  }
  // Status confirmation uses only reads, even if Roblox reports a pending purchase.
  private async verifyPublished(job: Job) {
    const sale = job.sale!
    const now = Date.now()
    const p = this.profile(job.profile)
    const receiptKey = 'purchase:' + job.group + ':' + job.marketId
    const receipt = this.get<Receipt>(receiptKey)
    const valid =
      !!receipt &&
      !!p.secrets.market &&
      receipt.order.id === job.marketId &&
      receipt.order.group === job.group &&
      sale.profileVersion === (p.settingsVersion ?? 1)
    let onSale = false
    if (valid) {
      try {
        const listing = await readListing(job.group, job.marketId!, await this.secret(p, 'market'))
        onSale =
          listing.status === 'On sale' &&
          listing.approved &&
          listing.onSale &&
          matchingName(job.name, listing.name) &&
          Date.parse(listing.created) >= job.readyAt!
      } catch {
        // Read-only checks may be retried. Never repeat the paid call.
      }
    }
    if (this.jobs().find((x) => x.id === job.id)?.revision !== job.revision) return
    sale.checkAt = undefined
    if (onSale && receipt) {
      sale.confirmedAt = now
      sale.state = receipt.state = 'accepted'
      sale.note = undefined
      this.put(receiptKey, receipt)
      this.put('cache:catalog:' + job.group, null)
      this.put('cache:listings:' + job.group, null)
      this.put('cache:item:' + job.marketId, null)
    } else if (valid && now < (sale.checkUntil || 0)) {
      sale.checkAt = Math.min(now + 5 * 60000, sale.checkUntil!)
      sale.note = 'Waiting for the on-sale status from Roblox.'
    } else {
      sale.note = 'On-sale status could not be verified. Check Creator Hub before taking further action.'
    }
    this.saveJob(job)
    if (!sale.checkAt) this.alerts.add(job.group, sale.confirmedAt ? 'onSale' : 'saleError', 'sale:' + job.id)
  }
  // Only an automatic engine match followed by an independently verified archive qualifies.
  private async releaseSale(job: Job) {
    const sale = job.sale!
    const now = Date.now()
    const p = this.profile(job.profile)
    if (!canSend(job, p.settingsVersion ?? 1, now) || !p.secrets.market) {
      this.stopRelease(
        job,
        'The deadline passed or the profile or verified accessory changed. No purchase requested.',
      )
      return
    }
    if (allowDelay(sale) && sale.start! > now && sale.start! <= now + 90000) {
      // Roblox requires lead time to schedule. Wait for the promised minute
      // rather than issue an immediate request before it.
      sale.next = sale.start!
      sale.note = 'Approved too close to the sale time. Waiting until the scheduled minute.'
      this.saveJob(job)
      return
    }
    const before = job.revision
    const receiptKey = 'purchase:' + job.group + ':' + job.marketId
    const latest = () => this.jobs().find((j) => j.id === job.id)
    let key: string, order: Order | undefined
    try {
      key = await this.secret(p, 'market')
      order = await checkSaleRelease(job, key)
    } catch (error) {
      if (latest()?.revision !== before) return
      if (error instanceof Fault && [429, 502, 503, 504].includes(error.upstreamStatus ?? error.status)) {
        sale.next = Date.now() + 5 * 60000
        sale.note = 'Roblox is unavailable. Checking again in five minutes.'
        this.saveJob(job)
      } else
        this.stopRelease(
          job,
          error instanceof Fault ? error.message : 'Unable to verify the listing. Check Creator Hub.',
        )
      return
    }
    const current = latest()
    if (!current || current.revision !== before || current.sale?.state !== 'waiting') return
    if (!order) {
      sale.next = Date.now() + 5 * 60000
      sale.note = 'In moderation. Rayro checks every five minutes.'
      this.saveJob(job)
      return
    }
    const profile = this.profile(job.profile)
    if (
      !canSend(current, profile.settingsVersion ?? 1, Date.now()) ||
      profile.secrets.market !== p.secrets.market ||
      this.get<Receipt>(receiptKey) ||
      order.expires <= Date.now() ||
      order.id !== current.marketId ||
      order.group !== current.group ||
      order.price !== sale.price ||
      order.start !== releaseStart(sale, Date.now()) ||
      order.payer !== sale.authorization?.payer ||
      order.regional !== sale.regional ||
      !authorizedFee(sale, order.fee)
    ) {
      this.stopRelease(
        job,
        'A previous request exists or the publication details changed. Review in Creator Hub.',
      )
      return
    }
    const receipt: Receipt = { state: 'sending', at: Date.now(), order }
    sale.state = 'sending'
    sale.note = undefined
    sale.next = undefined
    // Consume this authorization before the only paid POST, even on process loss.
    this.ctx.storage.transactionSync(() => {
      this.put(receiptKey, receipt)
      this.saveJob(job)
    })
    await this.ctx.storage.sync()
    try {
      receipt.state = await submitOrder(order, key)
    } catch {
      receipt.state = 'unknown'
    }
    sale.state = receipt.state
    if (receipt.state === 'accepted' || receipt.state === 'pending') {
      sale.chargedFee = order.fee
      if (sale.start !== null && order.start === null)
        sale.note = 'Released after the planned time, within your authorization.'
      sale.checkAt = Math.max(Date.now() + 15000, (sale.start || 0) + 15000)
      sale.checkUntil = sale.checkAt + 3600000
    } else this.alerts.add(job.group, 'saleError', 'sale:' + job.id)
    this.ctx.storage.transactionSync(() => {
      this.put(receiptKey, receipt)
      this.saveJob(job)
      this.put('cache:listings:' + job.group, null)
      this.put('cache:catalog:' + job.group, null)
      this.put('cache:item:' + job.marketId, null)
    })
  }
  async seekSubmission(job: Job) {
    const age = Date.now() - (job.readyAt || 0)
    const desk = this.get<Desk>('desktop')
    const follow = !!(
      desk?.plan &&
      this.profile(job.profile).secrets.market &&
      desk.phase === 'open' &&
      desk.items?.includes(job.id) &&
      !job.reviewId
    )
    const recheck =
      Date.now() + (follow ? 15000 : (job.sale?.state === 'waiting' ? (age < 1800000 ? 1 : 5) : 15) * 60_000)
    try {
      const p = this.profile(job.profile)
      const visible = job.reviewId
        ? []
        : await this.cached('catalog:' + job.group, 300000, () => catalogue(job.group)).catch(() => [])
      const data = [...visible]
      const pendingIds = new Set<string>()
      if (p.secrets.market) {
        const key = await this.secret(p, 'market')
        // A pending listing can leave the recent page during a long review.
        // Pin it for reads only. It still needs the engine and archive checks.
        const recent = job.reviewId
          ? [await readListing(job.group, job.reviewId, key)]
          : await this.cached('listings:' + job.group, follow ? 12000 : 60000, () =>
              listCreator(job.group, key),
            ).catch(() => [])
        if (
          job.reviewId &&
          recent[0] &&
          ['Rejected', 'Removed', 'Action required'].includes(recent[0].status)
        ) {
          const latest = this.jobs().find((j) => j.id === job.id)
          if (latest?.step === 'ready' && latest.reviewId === job.reviewId && latest.autoArchive) {
            latest.nextCheck = undefined
            latest.reason =
              'Roblox reported “' +
              recent[0].status +
              '” for the matching listing. Check Creator Hub before resubmitting.'
            if (latest.sale?.state === 'waiting') this.stopRelease(latest, latest.reason)
            else this.saveJob(latest)
          }
          return
        }
        // Private listings have a reliable createdTime, including items
        // missing from the public catalog. A pending item can fail LoadAsset.
        for (const entry of recent) {
          const index = data.findIndex((x) => x.id === entry.id)
          if (index >= 0) data.splice(index, 1)
          if (entry.approved || entry.status === 'In moderation' || entry.status === 'Updating') {
            data.push(asProduct(entry))
            if (!entry.approved) pendingIds.add(entry.id)
          }
        }
      }
      const all = this.jobs()
      const current = all.find((j) => j.id === job.id)
      if (!current || current.step !== 'ready' || !current.autoArchive || current.reviewId !== job.reviewId)
        return
      const found = candidate(current, all, data)
      if (found && pendingIds.has(found.id)) {
        const deadline =
          current.sale?.state === 'waiting' ? saleCutoff(current.sale) : (current.readyAt || 0) + 7 * 86400000
        current.reviewId = found.id
        current.awaitingReview = true
        current.nextCheck = recheck < deadline ? recheck : undefined
        if (!current.nextCheck) current.reason = 'Moderation has not finished. Check the listing later.'
        this.saveJob(current)
        return
      }
      if (found) {
        archiveReady(current, found.id, true, Date.now())
        this.saveJob(current)
        return
      }
    } catch {
      /* A temporary outage must not affect Studio or the pending copy. */
    }
    const current = this.jobs().find((j) => j.id === job.id)
    if (current && current.step === 'ready' && current.autoArchive && current.reviewId === job.reviewId) {
      // A timeout or an empty catalog does not make resubmission safe.
      if (!current.reviewId) current.awaitingReview = undefined
      current.nextCheck =
        recheck <
        (current.sale?.state === 'waiting' ? saleCutoff(current.sale) : (current.readyAt || 0) + 7 * 86400000)
          ? recheck
          : undefined
      if (!current.nextCheck) current.reason = 'Automatic search ended. Link the item ID after submission.'
      this.saveJob(current)
    }
  }

  async alarm() {
    try {
      const now = Date.now()
      this.videos.expire()
      if ((this.alerts.next() ?? Infinity) <= now)
        this.ctx.waitUntil(this.alerts.dispatch().finally(() => this.schedule()))
      this.ctx.waitUntil(this.videos.dispatch().finally(() => this.schedule()))
      const desk = this.get<Desk>('desktop')
      if (desk && (desk.until <= now || (desk.retry && desk.retry <= now))) {
        if (desk.phase === 'preparing') this.desktopFailure(desk)
        await this.closeDesktop(desk)
      } else if (desk?.phase === 'open' && desk.heartbeat && desk.heartbeat <= now) {
        this.ctx.waitUntil(this.checkStudio(desk))
      } else if (desk?.phase === 'preparing' && desk.poll && desk.poll + 3500 <= now) {
        this.ctx.waitUntil(this.pollDesktop(desk).finally(() => this.schedule()))
      }
      const jobs = this.jobs()
      const release = this.installedCheck(jobs)
      if (release !== undefined && release <= now) {
        // Synchronously record the attempt before the next alarm is selected.
        // A provider outage cannot delay or cancel the Roblox preparation.
        this.ctx.waitUntil(this.checkRelease().catch(() => {}))
      }
      const current = runnable(jobs, this.get<string>('active'))
      if (current && current.next <= now) {
        this.put('active', current.id)
        await this.advance(current)
        if (terminal.includes(current.step)) this.put('active', null)
      }
      const waiting = jobs.find(
        (j) => j.step === 'ready' && j.autoArchive && j.nextCheck && j.nextCheck <= now,
      )
      if (waiting) await this.seekSubmission(waiting)
      const pendingSale = this.jobs().find((j) => (saleDeadline(j) ?? Infinity) <= Date.now())
      if (pendingSale) {
        if (pendingSale.sale?.state === 'waiting') await this.releaseSale(pendingSale)
        else await this.verifyPublished(pendingSale)
      }
      const prepared = this.jobs()
      const guest = this.get<Desk>('desktop')
      // A server-started session is finished only after independent, verified
      // archive readback for every selected mask. A name match is insufficient.
      if (
        guest?.plan &&
        guest.phase === 'open' &&
        guest.items?.length &&
        guest.items.every((id) =>
          prepared.some(
            (j) =>
              j.id === id &&
              j.profile === guest.profile &&
              j.automatic &&
              j.step === 'archived' &&
              j.verifiedVersion &&
              j.marketId &&
              Number.isFinite(j.archiveZ),
          ),
        )
      ) {
        await this.closeDesktop(guest)
      }
      const at = Date.now()
      const plan = this.studioPlans()
        .filter((r) => planWake(r, prepared, at) <= at)
        .sort((a, b) => a.due - b.due)[0]
      if (plan) await this.launchPlanned(plan)
      const p = this.profiles().find((x) => x.syncAuto && (x.syncAt || 0) + 900000 <= now)
      if (p) {
        try {
          let cursor = p.cursor || ''
          for (let n = 0; n < 5; n++) {
            const result = await this.sync(p, cursor)
            cursor = !result.added || !result.cursor ? '' : result.cursor
            if (!cursor) break
          }
          this.save({ ...this.profile(p.id), cursor })
        } catch (e) {
          this.save({
            ...this.profile(p.id),
            cursor: '',
            syncAt: Date.now(),
            syncState: e instanceof Fault ? e.message : 'Synchronization error.',
          })
        }
      }
    } finally {
      await this.schedule()
    }
  }

  async advance(j: Job) {
    const p = this.profile(j.profile)
    const now = Date.now()
    // The alarm may restart between dispatch and persistence of a task ID.
    // Observe the saved version first. Never send another save in that window.
    if (j.saving && !j.task) {
      uncertainWrite(j, j.saving, now)
      this.saveJob(j)
      return
    }
    if (j.step === 'scheduled') j.step = 'checking'
    j.started ??= now
    this.saveJob(j)
    try {
      check(
        j.universe === p.universe && j.place === p.place && j.group === p.group,
        'The profile targets another place. Check the group and destination.',
      )
      check(
        now - j.started < 15 * 60000,
        'Roblox takes more than 15 minutes. Check the condition before resuming.',
      )
      if (j.geometry && !j.mesh && !j.task) check(p.secrets.mesh, meshAccess)
      if (j.unsafeRetry && !j.task && !j.op)
        throw new Fault('Operation interrupted. Check the Creator Hub before restarting.')
      if (j.step === 'upload') {
        check(!j.image, 'This preparation already has a Roblox image.')
        check(j.profile === p.group && j.group === p.group, 'Destination of incorrect texture.')
        const key = await this.secret(p, 'assets')
        const image = this.blob(j.texture!).data
        j.unsafeRetry = true
        this.saveJob(j)
        await this.ctx.storage.sync()
        j.op = await upload(j, key, image)
        j.step = 'texture'
        j.unsafeRetry = false
      } else if (j.step === 'texture') {
        j.image = await textureStatus(j, await this.secret(p, 'assets'))
        if (j.image) {
          j.imageCreated = true
          j.op = undefined
          j.step = j.geometry && !j.mesh ? 'mesh' : 'assemble'
        }
      } else if (
        j.step === 'checking' ||
        j.step === 'mesh' ||
        j.step === 'assemble' ||
        j.step === 'verifying' ||
        j.step === 'withdrawing' ||
        j.step === 'archiving'
      ) {
        const stage = j.step
        const credential = stage === 'mesh' ? 'mesh' : 'place'
        if (!j.task) {
          const key = await this.secret(p, credential)
          Object.assign(
            j,
            await startTask(
              j,
              key,
              stage,
              stage === 'mesh' ? this.blob(j.geometry!).data : undefined,
              false,
              async () => {
                // Read-only checks and version lookups can safely run again. Record
                // only the requests capable of changing Roblox, before dispatch.
                if (stage === 'mesh') j.unsafeRetry = true
                else if (isSave(stage)) j.saving = stage
                else return
                this.saveJob(j)
                await this.ctx.storage.sync()
              },
            ),
          )
          j.unsafeRetry = false
          j.saving = undefined
        } else {
          check(j.stage === stage, 'Roblox step incompatible with the queue.')
          const out = await taskStatus(j, await this.secret(p, credential))
          if (out) {
            if (stage === 'checking')
              j.step = j.image ? (j.geometry && !j.mesh ? 'mesh' : 'assemble') : 'upload'
            else if (stage === 'mesh') {
              j.mesh = numeric(String(out.mesh))
              j.step = 'assemble'
            } else if (stage === 'archiving' && out.unconfirmed && j.automatic) {
              waitForId(j)
              if (out.unavailable && j.readyAt && (j.matchAttempts || 0) < 6) {
                j.matchAttempts = (j.matchAttempts || 0) + 1
                j.nextCheck = Date.now() + 5 * 60000
                j.reason = 'Roblox cannot load this accessory yet. Checking again in five minutes.'
              } else if (j.sale?.state === 'waiting') {
                j.sale.state = 'stopped'
                j.sale.note = 'The mesh or texture could not be verified. No purchase requested.'
              }
            } else if (stage === 'verifying') {
              if (out.retry) {
                j.readbacks = (j.readbacks || 0) + 1
                check(
                  j.readbacks < (j.uncertain ? 5 : 4),
                  'The latest version does not confirm the change. Re-launch the check to reread the place without rewriting.',
                )
              } else {
                check(out.unchanged && j.verifyAfter, 'The latest version did not confirm the result.')
                if (j.verifyAfter === 'archiving') {
                  check(Number.isFinite(out.z), 'Position of unverified copy.')
                  j.archiveZ = out.z
                  j.step = 'archived'
                } else if (j.verifyAfter === 'withdrawing') {
                  check(out.absent, 'Copy’s still in the place.')
                  j.withdrew = true
                  this.sql.exec('DELETE FROM meta WHERE k=?', 'rbxm:' + j.profile + ':' + j.id)
                  j.inspection = undefined
                  j.step = 'cancelled'
                } else {
                  j.step = 'ready'
                  j.inspection = this.inspection(j.profile, j.id, out.inspection)
                  j.readyAt = Date.now()
                  if (j.autoArchive) j.nextCheck = j.readyAt + 120000
                }
                j.verifiedVersion = j.version
                j.readbacks = undefined
                j.verifyAfter = undefined
                j.uncertain = undefined
              }
            } else {
              // Never infer success from SavePlaceAsync alone. Read a fresh Roblox version
              // in a second session, without a save instruction or another image upload.
              j.verifyAfter = stage
              j.step = 'verifying'
              j.readbacks = 0
            }
            j.task = undefined
            j.stage = undefined
          }
        }
      }
      j.tries = 0
      j.next = Date.now() + (j.step === 'texture' || j.task ? 5000 : delayForReadback(j))
    } catch (e) {
      const save = j.saving
      const ambiguous =
        save &&
        !(e instanceof Fault && (e.status === 429 || (e.upstreamStatus !== undefined && !temporary(e))))
      if (save && ambiguous) {
        uncertainWrite(j, save)
      } else if (!rescheduleTransient(j, e, !j.unsafeRetry && !save)) {
        j.saving = undefined
        j.reason = e instanceof Fault ? e.message : 'Operation interrupted, check the Creator Hub.'
        j.resume = j.step
        j.step = 'error'
        if (e instanceof Fault && e.status === 400) {
          if (j.resume === 'mesh' && j.task) j.unsafeRetry = true
          j.task = undefined
          j.stage = undefined
          if (j.resume === 'texture') {
            j.op = undefined
            j.unsafeRetry = true
          }
        }
      }
    }
    this.saveJob(j)
  }
}
