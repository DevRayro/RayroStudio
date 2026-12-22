import { activeExport, exportLimit, videoProblem, type VideoJob, type VideoList } from '../shared/renders'
import type { Media } from './media'
import { fileId, validateFilm, requireFilmFiles } from './project'
import { check, limited } from './roblox'
import { token, digest, verifyCode, jsonBody, smallBody, type Vault } from './vault'
import { videoFiles, videoInput, type VideoFiles } from './videoFiles'

const minute = 60_000,
  day = 1440 * minute,
  limit = 100,
  reservation = 9,
  partSize = 700_000,
  maxBytes = 32_000_000
const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
const unavailable = 'L’export à distance est indisponible. Tu peux toujours exporter sur cet appareil.'
type Item = { sid: string; g: string; job: VideoJob }
type Ticket = { cap: string; hash: string; next: number; attempts: number }
type Budget = { id: string; at: number; minutes: number }
type Config = { secret: string; url: string; origin: string }
const missing = 'Cette vidéo a expiré ou a été supprimée.'
const errors: Record<string, string> = {
  audio: 'La piste audio est illisible. Essaie un fichier MP3 ou WAV.',
  engine: 'Le moteur vidéo n’a pas pu démarrer. Réessaie dans quelques instants.',
  media: 'Un objet, une texture ou un vêtement n’a pas pu être affiché. Vérifie l’aperçu de chaque tenue.',
  encoding: 'L’encodage vidéo a échoué. Essaie une résolution plus basse.',
  transfer: 'La vérification du fichier a échoué. Réessaie l’export.',
  inputs: 'Un média du montage est inaccessible ou l’ensemble dépasse 80 Mo. Vérifie les aperçus.',
  timeout: 'Le délai de calcul est dépassé. Raccourcis le montage ou réduis la résolution.',
  size: 'Le MP4 dépasse 32 Mo. Réduis la durée ou la résolution.',
  stopped: 'Le calcul a été interrompu.',
}
export function allowanceVideo(entries: Budget[], now: number) {
  const valid = entries.filter((e) => e.at + 30 * day > now)
  const remaining = Math.max(0, limit - valid.reduce((s, e) => s + e.minutes, 0))
  let available = remaining,
    next: number | undefined
  for (const entry of valid) {
    if (available >= reservation) break
    available += entry.minutes
    next = entry.at + 30 * day
  }
  return { limit, remaining, next, minutes: reservation }
}
async function request(config: Config, sid: string, secret: string, until: number) {
  const payload = JSON.stringify({
    session: sid,
    token: secret,
    origin: config.origin,
    expires: Math.floor(until / 1000),
  })
  const time = String(Math.floor(Date.now() / 1000))
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(config.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = hex(await crypto.subtle.sign('HMAC', key, encoder.encode(time + '.' + payload)))
  const result = await fetch(config.url, {
    method: 'POST',
    body: payload,
    redirect: 'manual',
    signal: AbortSignal.timeout(19000),
    headers: { 'Content-Type': 'application/json', 'X-Rayro-Time': time, 'X-Rayro-Signature': signature },
  })
  check(result.ok && (await result.json<{ accepted?: boolean }>()).accepted === true, unavailable, 503)
}
const setConfig = (value?: string): Config | undefined => {
  try {
    if (!value) return
    const config = JSON.parse(value)
    if (
      typeof config.secret === 'string' &&
      config.secret.length >= 40 &&
      /^https:\/\/[a-z0-9-]+\.(?:[a-z0-9-]+\.)?modal\.run\/$/.test(config.url) &&
      /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(config.origin)
    )
      return config
  } catch {}
}

export class VideoStore {
  private config?: Config
  private sql: SqlStorage
  constructor(
    private store: DurableObjectStorage,
    private media: Media,
    private vault: Vault,
    config: string | undefined,
    private catalog: (group: string) => Promise<string> | undefined,
    private finished?: (group: string, sid: string, outcome: 'ready' | 'remove' | 'error') => void,
  ) {
    this.config = setConfig(config)
    this.sql = store.sql
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS video_jobs(sid TEXT PRIMARY KEY,g TEXT NOT NULL,id TEXT UNIQUE NOT NULL,job TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS video_tickets(sid TEXT PRIMARY KEY,cap TEXT,hash TEXT,next INTEGER,attempts INTEGER,spec TEXT);' +
        'CREATE TABLE IF NOT EXISTS video_parts(sid TEXT,n INTEGER,data BLOB,sha TEXT,PRIMARY KEY(sid,n));' +
        'CREATE TABLE IF NOT EXISTS video_minutes(id TEXT PRIMARY KEY,at INTEGER,minutes INTEGER);',
    )
  }
  private list(): Item[] {
    return this.sql
      .exec<{ sid: string; g: string; job: string }>('SELECT sid,g,job FROM video_jobs')
      .toArray()
      .map((row) => ({ ...row, job: JSON.parse(row.job) as VideoJob }))
      .sort((a, b) => b.job.created - a.job.created)
  }
  private save({ sid, job }: Item) {
    this.sql.exec('UPDATE video_jobs SET job=? WHERE sid=?', JSON.stringify(job), sid)
  }
  private minutes(now: number) {
    const entries = this.sql
      .exec<Budget>('SELECT id,at,minutes FROM video_minutes WHERE at>? ORDER BY at', now - 30 * day)
      .toArray()
    return allowanceVideo(entries, now)
  }
  private close(row: Item, outcome: 'ready' | 'remove' | 'error', reason = '', confirmed = true) {
    const { sid, job } = row
    const now = Date.now()
    this.store.transactionSync(() => {
      if (confirmed && activeExport(job)) {
        const spent = Math.max(1, Math.min(reservation, Math.ceil((now - job.created) / minute)))
        this.sql.exec('UPDATE video_minutes SET minutes=? WHERE id=?', spent, job.id)
      }
      this.sql.exec('DELETE FROM video_tickets WHERE sid=?', sid)
      if (outcome !== 'ready') this.sql.exec('DELETE FROM video_parts WHERE sid=?', sid)
      if (outcome === 'remove') this.sql.exec('DELETE FROM video_jobs WHERE sid=?', sid)
      else {
        job.phase = outcome
        job.until = now + day
        if (outcome === 'error') job.error = errors[reason] || unavailable
        else job.percent = 100
        this.save(row)
      }
      this.finished?.(row.g, sid, outcome)
    })
  }
  expire() {
    const now = Date.now()
    for (const row of this.list())
      if (row.job.until <= now) {
        const failed = row.job.phase === 'queued' || row.job.phase === 'working'
        this.close(row, failed ? 'error' : 'remove', 'timeout', false)
      }
  }
  next() {
    const times = this.list().map((r) => r.job.until)
    const next = this.sql
      .exec<{ next: number | null }>('SELECT min(next) AS next FROM video_tickets WHERE next>0')
      .one().next
    if (next) times.push(next)
    if (times.length) return Math.min(...times)
  }
  status(g: string): VideoList {
    const rows = this.list()
    return {
      available: !!this.config,
      busy: rows.some((r) => activeExport(r.job)),
      entries: rows.filter((r) => r.g === g).map((r) => r.job),
      ...this.minutes(Date.now()),
    }
  }
  private current(sid: string) {
    const row = this.list().find((r) => r.sid === sid)
    check(row && activeExport(row.job) && row.job.until > Date.now(), missing, 410)
    return row
  }
  private ticket(sid: string) {
    return this.sql
      .exec<Ticket>('SELECT cap,hash,next,attempts FROM video_tickets WHERE sid=?', sid)
      .toArray()[0]
  }
  private startWork(sid: string) {
    this.sql.exec("UPDATE video_tickets SET cap='',next=0 WHERE sid=?", sid)
  }
  async dispatch() {
    const row = this.list().find((r) => r.job.phase === 'queued')
    if (!row || !this.config) return
    const { sid, job } = row
    const ticket = this.ticket(sid)
    const now = Date.now()
    if (!ticket || !ticket.next || ticket.next > now || job.until <= now) return
    if (ticket.attempts >= 4) {
      this.close(row, 'error', '', false)
      return
    }
    // A restart after a dropped HTTP response reuses exactly the same ID.
    this.sql.exec(
      'UPDATE video_tickets SET attempts=attempts+1,next=? WHERE sid=?',
      now + 25_000 + ticket.attempts * 10_000,
      sid,
    )
    try {
      const secret = await this.vault.unseal(ticket.cap, 'video:' + sid)
      if (this.current(sid).job.phase !== 'queued') return
      await request(this.config, sid, secret, job.until)
      const active = this.current(sid)
      this.startWork(sid)
      if (active.job.phase === 'queued') {
        active.job.phase = 'working'
        active.job.percent = 1
        this.save(active)
      }
    } catch {
      // The alarm will retry. Failure to receive a reply does not prove that
      // the remote machine was not started. Do not release that reservation.
    }
  }
  async change(req: Request, g: string) {
    const data = await jsonBody(req, 1_400_000)
    check(typeof data.id === 'string' && fileId.test(data.id))
    const existing = this.list().find((r) => r.job.id === data.id && r.g === g)
    if (data.action === 'remove') {
      check(
        existing && !activeExport(existing.job),
        'La vidéo est encore en cours de calcul ou a été supprimée.',
        409,
      )
      this.close(existing, 'remove')
      return
    }
    if (data.action === 'cancel') {
      check(existing && activeExport(existing.job), 'Cette vidéo n’est plus en cours de calcul.', 409)
      if (existing.job.phase === 'queued' && !this.ticket(existing.sid)?.attempts) {
        this.close(existing, 'remove')
      } else {
        this.startWork(existing.sid)
        existing.job.phase = 'cancelling'
        this.save(existing)
      }
      return
    }
    check(data.action === 'start')
    if (existing) return
    check(this.config, unavailable, 503)
    validateFilm(data.film)
    requireFilmFiles(data.film, this.sql, g)
    const problem = videoProblem(data)
    check(!problem, problem)
    const name = limited(data.name, 70, 1)
    const available = () => {
      const rows = this.list()
      if (rows.some((r) => r.g === g && r.job.id === data.id)) return false
      check(
        !rows.some((r) => activeExport(r.job)),
        'Un export est déjà en cours. Attends la fin du calcul.',
        409,
      )
      check(
        rows.filter((r) => r.g === g).length < exportLimit,
        'Supprime une ancienne vidéo pour libérer une place.',
        409,
      )
      check(
        this.minutes(Date.now()).remaining >= reservation,
        'Temps de calcul insuffisant. Exporte sur cet appareil.',
        429,
      )
      check(
        !this.sql.exec('SELECT id FROM video_minutes WHERE id=?', data.id).toArray().length,
        'Cet export a déjà été supprimé.',
        409,
      )
      return true
    }
    if (!available()) return
    const spec = await videoFiles(data, async () => {
      const key = this.catalog(g)
      check(key, 'Un objet requiert une clé de lecture du catalogue.')
      return key
    })
    for (const src of spec.inputs)
      if (src.startsWith('/api/file/')) {
        check(
          this.sql.exec('SELECT id FROM blobs WHERE id=?', src.slice(10)).toArray().length,
          'Une ressource du montage est introuvable. Vérifie les tenues et la piste sonore.',
          404,
        )
      }
    const manifest = JSON.stringify(spec)
    check(
      encoder.encode(manifest).byteLength <= 1_640_000,
      'Ce montage contient trop de données. Raccourcis-le.',
      413,
    )
    const sid = crypto.randomUUID().replaceAll('-', ''),
      secret = token()
    const [cap, hash] = await Promise.all([this.vault.seal(secret, 'video:' + sid), digest(secret)])
    if (!available()) return
    // Metadata and signatures can yield to another request. A cleanup may
    // have removed an unlinked file in the meantime. Check in the same
    // synchronous turn as the reservation and the ticket insert.
    requireFilmFiles(data.film, this.sql, g)
    const now = Date.now(),
      film = spec.ticket.film
    const job: VideoJob = {
      id: data.id,
      name,
      created: now,
      until: now + reservation * minute,
      phase: 'queued',
      percent: 0,
      quality: data.quality,
      fps: data.fps,
      format: film.format,
      audio: !!film.audio,
      duration: film.clips.reduce((s, c) => s + c.duration, 0),
    }
    this.store.transactionSync(() => {
      this.sql.exec('DELETE FROM video_minutes WHERE at<=?', now - 30 * day)
      this.sql.exec('INSERT INTO video_minutes VALUES(?,?,?)', job.id, now, reservation)
      this.sql.exec('INSERT INTO video_jobs VALUES(?,?,?,?)', sid, g, job.id, JSON.stringify(job))
      this.sql.exec('INSERT INTO video_tickets VALUES(?,?,?,?,?,?)', sid, cap, hash, now, 0, manifest)
    })
  }
  private read(sid: string, n: number) {
    const part = this.sql
      .exec<{ data: ArrayBuffer }>('SELECT data FROM video_parts WHERE sid=? AND n=?', sid, n)
      .toArray()[0]
    check(part, 'Vidéo incomplète.', 409)
    return new Uint8Array(part.data)
  }
  private async checksum(sid: string, size: number) {
    const count = Math.ceil(size / partSize)
    check(
      this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM video_parts WHERE sid=?', sid).one().n ===
        count,
      'Vidéo incomplète.',
      409,
    )
    const workers = crypto as Crypto & { DigestStream: typeof DigestStream }
    const stream = new workers.DigestStream('SHA-256')
    const writer = stream.getWriter()
    for (let n = 0; n < count; n++) {
      const data = this.read(sid, n)
      check(data.byteLength === Math.min(partSize, size - n * partSize), 'Longueur de bloc incorrecte.', 409)
      await writer.write(data)
    }
    await writer.close()
    return hex(await stream.digest)
  }
  async callback(req: Request, q: URLSearchParams) {
    const sid = q.get('job') || ''
    const bearer = req.headers.get('Authorization') || ''
    check(/^[a-f0-9]{32}$/.test(sid) && /^Bearer [\w-]{43}$/.test(bearer), 'Accès refusé.', 401)
    const ticket = this.ticket(sid)
    check(ticket && (await verifyCode(bearer.slice(7), ticket.hash)), 'Accès refusé.', 401)
    const row = this.current(sid)
    const send = q.get('send'),
      get = q.get('get')
    const index = () => {
      const n = q.get('index') || ''
      check(/^(0|[1-9]\d{0,2})$/.test(n))
      return Number(n)
    }
    const ok = () => Response.json({ ok: true })
    if (req.method === 'GET') {
      check(!send && (get === 'manifest' || get === 'input'))
      check(row.job.phase !== 'cancelling', missing, 410)
      const spec = JSON.parse(
        this.sql.exec<{ spec: string }>('SELECT spec FROM video_tickets WHERE sid=?', sid).one().spec,
      ) as VideoFiles
      if (get === 'manifest') {
        this.startWork(sid)
        if (row.job.phase === 'queued') {
          row.job.phase = 'working'
          row.job.percent = 1
          this.save(row)
        }
        return Response.json({ ticket: spec.ticket, inputs: spec.inputs })
      }
      const result = await videoInput(spec, index(), this.media, async () => {
        const key = this.catalog(row.g)
        check(key, 'Média privé.', 403)
        return key
      })
      check(this.current(sid).job.phase !== 'cancelling', missing, 410)
      return result
    }
    check(!get && send)
    if (row.job.phase === 'cancelling' && send !== 'error') return Response.json({ stop: true })
    if (send === 'part') {
      const n = index()
      check(n < Math.ceil(maxBytes / partSize))
      const part = await smallBody(req, Math.min(partSize, maxBytes - n * partSize))
      check(
        part.byteLength > 0 &&
          (n !== 0 || (part.byteLength >= 16 && new DataView(part).getUint32(4) === 0x66747970)),
        'MP4 invalide.',
      )
      const hash = hex(await crypto.subtle.digest('SHA-256', part))
      const current = this.current(sid)
      if (current.job.phase === 'cancelling') return Response.json({ stop: true })
      const found = this.sql
        .exec<{ sha: string }>('SELECT sha FROM video_parts WHERE sid=? AND n=?', sid, n)
        .toArray()[0]
      if (found) check(found.sha === hash, 'Bloc déjà reçu avec un contenu différent.', 409)
      else this.sql.exec('INSERT INTO video_parts VALUES(?,?,?,?)', sid, n, part, hash)
      current.job.percent = Math.max(current.job.percent, 94 + Math.floor(n / 10))
      this.save(current)
      return ok()
    }
    const body = await jsonBody(req, 550)
    const active = this.current(sid)
    if (send === 'error') {
      if (active.job.phase === 'cancelling') this.close(active, 'remove')
      else
        this.close(
          active,
          'error',
          typeof body.error === 'string' && Object.hasOwn(errors, body.error) ? body.error : '',
        )
      return ok()
    }
    if (active.job.phase === 'cancelling') return Response.json({ stop: true })
    if (send === 'progress') {
      check(Number.isInteger(body.value) && body.value >= 1 && body.value <= 93)
      active.job.percent = Math.max(active.job.percent, body.value)
      active.job.phase = 'working'
      this.save(active)
      return ok()
    }
    check(
      send === 'finish' &&
        Number.isInteger(body.size) &&
        body.size > 0 &&
        body.size <= maxBytes &&
        typeof body.sha === 'string' &&
        /^[a-f0-9]{64}$/.test(body.sha) &&
        body.frames === Math.ceil(active.job.duration * active.job.fps),
    )
    const sha = await this.checksum(sid, body.size)
    check(sha === body.sha, 'Vidéo incomplète.', 409)
    const completed = this.current(sid)
    if (completed.job.phase === 'cancelling') return Response.json({ stop: true })
    completed.job.size = body.size
    completed.job.sha = sha
    this.close(completed, 'ready')
    return ok()
  }
  video(g: string, id: string, range: string | null, download: boolean) {
    const row = this.list().find((r) => r.g === g && r.job.id === id)
    check(row && row.job.phase === 'ready' && row.job.size && row.job.until > Date.now(), missing, 404)
    const { sid } = row,
      length = row.job.size
    const headers: Record<string, string> = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' }
    if (download) {
      const name = row.job.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'Rayro'
      headers['Content-Disposition'] = 'attachment; filename="' + name + '.mp4"'
    }
    let from = 0,
      to = length - 1
    if (range) {
      const bad = () => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + length } })
      const m = range.match(/^bytes=(\d*)-(\d*)$/)
      if (!m || (!m[1] && !m[2])) return bad()
      from = m[1] ? Number(m[1]) : Math.max(0, length - Number(m[2]))
      to = m[1] && m[2] ? Math.min(to, Number(m[2])) : to
      if (!Number.isSafeInteger(from) || from > to || from >= length) return bad()
      headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + length
    }
    // Read one SQLite chunk at a time. A seek or cancelled download does not
    // need to reassemble the entire file in the Durable Object's memory.
    const stream = new FixedLengthStream(to - from + 1)
    const writer = stream.writable.getWriter()
    const copy = async () => {
      try {
        for (let i = Math.floor(from / partSize); i <= Math.floor(to / partSize); i++) {
          const part = this.read(sid, i)
          await writer.write(
            part.subarray(Math.max(0, from - i * partSize), Math.min(partSize, to - i * partSize + 1)),
          )
        }
        await writer.close()
      } catch {
        await writer.abort().catch(() => {})
      }
    }
    void copy()
    return new Response(stream.readable, { status: range ? 206 : 200, headers })
  }
}
