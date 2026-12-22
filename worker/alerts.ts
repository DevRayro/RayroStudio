import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push'
import { desktopNotice, videoNotice, type AlertKind, type Alerts, type AlertSettings } from '../shared/alerts'
import { check } from './roblox'
import { digest, jsonBody, Vault } from './vault'

const unsupported = 'Ce service de notifications n’est pas reconnu. Essaie Safari, Chrome, Edge ou Firefox.'
const invalid = 'Cet abonnement est invalide ou a expiré. Réactive les alertes sur cet appareil.'
const vapidTag = 'notifications:v1'
const contact = 'https://studio.rayro.moe'
const url64 = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/g, '')
function decode(text: unknown, length: number) {
  check(typeof text === 'string' && /^[a-zA-Z0-9_-]+={0,2}$/.test(text) && text.length <= 88, invalid)
  const value = text.replace(/=+$/, '')
  check(value.length === Math.ceil((length * 4) / 3), invalid)
  const data = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  check(data.length === length && url64(data.buffer) === value, invalid)
  return data
}

// Only accept browser push resources. Never send a caller-provided payload,
// follow redirects, forward a Cookie header or allow a general-purpose URL.
export function validPushEndpoint(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 3072) return false
  return (
    /^https:\/\/(?:fcm\.googleapis\.com\/fcm\/send\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/)[a-zA-Z0-9_:-]{20,}$/.test(
      url,
    ) ||
    /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.notify\.windows\.com\/w\/?\?token=[\w%-][\w%+=/-]{18,}$/.test(
      url,
    )
  )
}
async function validated(item: PushSubscription | undefined): Promise<PushSubscription> {
  check(item && validPushEndpoint(item.endpoint), unsupported)
  check(
    item.expirationTime === null ||
      (Number.isSafeInteger(item.expirationTime) && item.expirationTime > Date.now()),
    invalid,
  )
  const auth = decode(item.keys?.auth, 16)
  const point = decode(item.keys?.p256dh, 65)
  check(point[0] === 4, invalid)
  try {
    await crypto.subtle.importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  } catch {
    check(false, invalid)
  }
  return {
    endpoint: item.endpoint,
    expirationTime: item.expirationTime,
    keys: { auth: url64(auth.buffer), p256dh: url64(point.buffer) },
  }
}

type Signing = { publicKey: string; sealed: string }
type Delivery = {
  id: string
  k: string
  g: string
  kind: AlertKind
  tries: number
  until: number
  fingerprint: string
  data: string
}
type Category = keyof Alerts
const category = (kind: AlertKind): Category =>
  desktopNotice(kind) ? 'desktop' : videoNotice(kind) ? 'movies' : 'masks'
const retryDelay = [15_000, 60_000, 180_000]

export class AlertStore {
  private sql: SqlStorage
  constructor(
    private store: DurableObjectStorage,
    private vault: Vault,
  ) {
    this.sql = store.sql
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS push_vapid (id INTEGER PRIMARY KEY, publicKey TEXT, sealed TEXT);' +
        'CREATE TABLE IF NOT EXISTS push_devices (k TEXT PRIMARY KEY REFERENCES sessions(k) ON DELETE CASCADE, fingerprint TEXT NOT NULL UNIQUE, data TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS push_targets (k TEXT REFERENCES push_devices(k) ON DELETE CASCADE, g TEXT, masks INTEGER, movies INTEGER, desktop INTEGER, PRIMARY KEY(k,g));' +
        'CREATE TABLE IF NOT EXISTS push_pending (id TEXT PRIMARY KEY, k TEXT, g TEXT, kind TEXT, source TEXT, tries INTEGER, next INTEGER, until INTEGER, UNIQUE(k,g,kind), FOREIGN KEY(k,g) REFERENCES push_targets(k,g) ON DELETE CASCADE);' +
        'CREATE INDEX IF NOT EXISTS push_next ON push_pending(next);',
    )
  }
  private readKey() {
    return this.sql.exec<Signing>('SELECT publicKey,sealed FROM push_vapid WHERE id=1').toArray()[0]
  }
  private async appKey() {
    const previous = this.readKey()
    if (previous) return previous.publicKey
    const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey)
    const raw = await crypto.subtle.exportKey('raw', keys.publicKey)
    check(jwk.d && raw.byteLength === 65, invalid, 503)
    const publicKey = url64(raw)
    const sealed = await this.vault.seal(jwk.d, vapidTag + ':' + publicKey)
    // Concurrent first reads must return the same key.
    this.sql.exec('INSERT OR IGNORE INTO push_vapid VALUES(1,?,?)', publicKey, sealed)
    return this.readKey().publicKey
  }
  private session(k: string) {
    const row = this.sql
      .exec<{ expires: number }>('SELECT expires FROM sessions WHERE k=? AND expires>?', k, Date.now())
      .toArray()[0]
    check(row, 'Connexion requise.', 401)
    return row.expires
  }
  private remove(k: string, g: string) {
    this.sql.exec('DELETE FROM push_targets WHERE k=? AND g=?', k, g)
    this.sql.exec(
      'DELETE FROM push_devices WHERE k=? AND NOT EXISTS (SELECT 1 FROM push_targets WHERE k=?)',
      k,
      k,
    )
  }
  async settings(req: Request, k: string, g: string, canUseDesktop: boolean): Promise<AlertSettings> {
    const publicKey = await this.appKey()
    if (req.method === 'POST') {
      const input = await jsonBody(req, 5000)
      const { masks, movies, desktop } = input
      check([masks, movies, desktop].every((v) => typeof v === 'boolean') && (!desktop || canUseDesktop))
      if (masks || movies || desktop) {
        check(input.publicKey === publicKey, invalid, 409)
        const subscription = await validated(input.subscription)
        const fingerprint = await digest(subscription.endpoint)
        const sealed = await this.vault.seal(
          JSON.stringify(subscription),
          vapidTag + '|' + k + '|' + fingerprint,
        )
        this.session(k)
        this.store.transactionSync(() => {
          this.sql.exec('DELETE FROM push_devices WHERE fingerprint=? AND k<>?', fingerprint, k)
          this.sql.exec(
            'INSERT INTO push_devices VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data,fingerprint=excluded.fingerprint',
            k,
            fingerprint,
            sealed,
          )
          // Replacement revokes any deliveries queued under older preferences.
          this.sql.exec(
            'INSERT OR REPLACE INTO push_targets VALUES(?,?,?,?,?)',
            k,
            g,
            +masks,
            +movies,
            +desktop,
          )
        })
      } else this.remove(k, g)
    }
    const until = this.session(k)
    const prefs = this.sql
      .exec<{ masks: number; movies: number; desktop: number }>(
        'SELECT masks,movies,desktop FROM push_targets WHERE k=? AND g=?',
        k,
        g,
      )
      .toArray()[0]
    const device = this.sql
      .exec<{ fingerprint: string; total: number }>(
        'SELECT d.fingerprint,(SELECT count(*) FROM push_targets WHERE k=d.k) AS total FROM push_devices d WHERE k=?',
        k,
      )
      .toArray()[0]
    return {
      publicKey,
      until,
      fingerprint: device?.fingerprint || '',
      masks: !!prefs?.masks,
      movies: !!prefs?.movies,
      desktop: !!prefs?.desktop,
      active: device?.total || 0,
    }
  }
  watchDesktop(k: string, g: string) {
    return (
      this.sql
        .exec(
          'SELECT 1 FROM push_targets t JOIN sessions s ON t.k=s.k WHERE t.k=? AND t.g=? AND t.desktop=1 AND s.expires>?',
          k,
          g,
          Date.now(),
        )
        .toArray().length > 0
    )
  }
  cancel(source: string) {
    this.sql.exec('DELETE FROM push_pending WHERE source=?', source)
  }
  add(g: string, kind: AlertKind, source: string, only = '') {
    const now = Date.now()
    const area = category(kind)
    if (area === 'desktop' && !only) return
    const recipients = this.sql
      .exec<{ k: string }>(
        'SELECT t.k FROM push_targets t JOIN sessions s ON s.k=t.k WHERE s.expires>? AND t.g=? AND t.' +
          area +
          "=1 AND (?='' OR t.k=?)",
        now,
        g,
        only,
        only,
      )
      .toArray()
    for (const { k } of recipients) {
      const seconds = area === 'desktop' ? 100 : 3600
      this.sql.exec(
        'INSERT OR REPLACE INTO push_pending VALUES(?,?,?,?,?,0,?,?)',
        crypto.randomUUID(),
        k,
        g,
        kind,
        source,
        now,
        now + seconds * 1000,
      )
    }
  }
  next() {
    // Drop encrypted addresses when the session expires even if there are no
    // more jobs for that profile or the owner never signs in again.
    return this.sql
      .exec<{ at: number | null }>(
        'SELECT min(due) AS at FROM (SELECT min(next) AS due FROM push_pending UNION ALL SELECT min(s.expires) FROM push_devices d JOIN sessions s ON d.k=s.k)',
      )
      .toArray()[0]?.at
  }
  private drop(row: Delivery) {
    this.sql.exec(
      'DELETE FROM push_devices WHERE k=? AND fingerprint=? AND EXISTS (SELECT 1 FROM push_pending WHERE id=?)',
      row.k,
      row.fingerprint,
      row.id,
    )
  }
  private forget(row: Delivery) {
    this.sql.exec('DELETE FROM push_pending WHERE id=?', row.id)
  }
  private live(row: Delivery) {
    const now = Date.now()
    return (
      row.until > now &&
      this.sql
        .exec(
          'SELECT 1 FROM push_pending p JOIN push_devices d ON d.k=p.k JOIN sessions s ON s.k=d.k WHERE p.id=? AND d.fingerprint=? AND s.expires>?',
          row.id,
          row.fingerprint,
          now,
        )
        .toArray().length > 0
    )
  }
  // The alarm is shared with the preparation and rendering queues. A provider
  // outage or a browser unsubscription must not pause either job.
  async dispatch() {
    const now = Date.now()
    if ((this.next() ?? Infinity) > now) return
    this.sql.exec('DELETE FROM push_devices WHERE k IN (SELECT k FROM sessions WHERE expires<=?)', now)
    this.sql.exec('DELETE FROM push_pending WHERE until<=?', now)
    const due = this.sql
      .exec<Delivery>(
        'SELECT p.id,p.k,p.g,p.kind,p.tries,p.until,d.fingerprint,d.data FROM push_pending p JOIN push_devices d ON p.k=d.k WHERE p.next<=? ORDER BY p.next LIMIT 3',
        now,
      )
      .toArray()
    for (const entry of due)
      this.sql.exec('UPDATE push_pending SET next=? WHERE id=?', now + 30_000, entry.id)
    await Promise.all(due.map((row) => this.deliver(row)))
  }
  private async deliver(row: Delivery) {
    try {
      const signing = this.readKey()
      const privateKey = await this.vault.unseal(signing.sealed, vapidTag + ':' + signing.publicKey)
      const subscription = JSON.parse(
        await this.vault.unseal(row.data, vapidTag + '|' + row.k + '|' + row.fingerprint),
      ) as PushSubscription
      if (
        !validPushEndpoint(subscription.endpoint) ||
        (subscription.expirationTime !== null && subscription.expirationTime <= Date.now())
      )
        return this.drop(row)
      const payload = await buildPushPayload(
        {
          data: { kind: row.kind, group: row.g },
          options: {
            ttl: Math.max(1, Math.floor((row.until - Date.now()) / 1000)),
            urgency: desktopNotice(row.kind) ? 'high' : 'normal',
          },
        },
        subscription,
        { subject: contact, publicKey: signing.publicKey, privateKey },
      )
      if (!this.live(row)) return this.forget(row)
      const response = await fetch(subscription.endpoint, {
        ...payload,
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      })
      await response.body?.cancel().catch(() => {})
      if (response.status === 410 || response.status === 404) return this.drop(row)
      if (response.ok || (response.status < 500 && ![408, 429].includes(response.status)))
        return this.forget(row)
    } catch {
      /* Do not propagate or log subscription endpoints. */
    }
    const delay = retryDelay[row.tries]
    if (!delay || Date.now() + delay >= row.until) return this.forget(row)
    this.sql.exec('UPDATE push_pending SET next=?, tries=tries+1 WHERE id=?', Date.now() + delay, row.id)
  }
}
