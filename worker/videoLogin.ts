import { check, Fault } from './roblox'
import { digest, token, type Vault } from './vault'

// Confidential server client with PKCE. The app secret is a Worker secret,
// never a Vite variable. The verifier and the rotating grant stay in the vault.
export type VideoOAuth = {
  VIDEO_OAUTH_CLIENT?: string
  VIDEO_OAUTH_SECRET?: string
  VIDEO_ORIGIN?: string
  VIDEO_REDIRECT?: string
}
const endpoint = 'https://apis.roblox.com/oauth/v1/'
const scope = 'legacy-asset:manage'
const reconnect = 'Reconnect video items in Profiles and access → Roblox.'
const encode = (raw: string) => raw.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
type Pending = { state: string; session: string; expires: number; proof: string }
type Grant = { sealed: string; revision: string; expires: number }
type Secrets = { access: string; refresh: string; until: number }

async function request(path: 'token' | 'token/revoke', params: Record<string, string>) {
  try {
    return await fetch(endpoint + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Fault('Roblox authorization is unavailable. Try again later.', 502)
  }
}

export class VideoLogin {
  private refreshing = new Map<string, Promise<string>>()
  constructor(
    private sql: SqlStorage,
    private vault: Vault,
    private config: VideoOAuth,
  ) {}
  private get<T>(key: string): T | undefined {
    const row = this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k=?', key).toArray()[0]
    return row && JSON.parse(row.v)
  }
  private put(key: string, value?: unknown) {
    if (value === undefined) this.sql.exec('DELETE FROM meta WHERE k=?', key)
    else this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?)', key, JSON.stringify(value))
  }
  enabled(origin: string) {
    return (
      origin === this.config.VIDEO_ORIGIN &&
      /^\d{8,30}$/.test(this.config.VIDEO_OAUTH_CLIENT || '') &&
      !!this.config.VIDEO_OAUTH_SECRET &&
      !!this.config.VIDEO_REDIRECT?.startsWith('https://')
    )
  }
  private tag(group: string) {
    return 'video-login:' + this.config.VIDEO_OAUTH_CLIENT + ':' + group
  }
  private current(group: string) {
    return this.get<Grant>(this.tag(group))
  }
  revision(group: string) {
    const link = this.current(group)
    return link && link.expires > Date.now() ? link.revision : ''
  }
  canManage(session: string) {
    return !!this.sql
      .exec(
        "SELECT d.k FROM devices d JOIN sessions s ON d.k=s.k WHERE d.k=? AND d.method='code' AND s.expires>?",
        session,
        Date.now(),
      )
      .toArray()[0]
  }
  private active(session: string) {
    return !!this.sql.exec('SELECT k FROM sessions WHERE k=? AND expires>?', session, Date.now()).toArray()[0]
  }
  async start(group: string, session: string) {
    const proof = token(),
      state = token(),
      key = this.tag(group) + ':pending'
    const challenge = encode(await digest(proof))
    const pending: Pending = {
      state,
      session,
      expires: Date.now() + 10 * 60 * 1000,
      proof: await this.vault.seal(proof, key + ':' + state),
    }
    check(this.active(session), 'Connection cancelled.', 409)
    this.put(this.tag(group) + ':exchange')
    this.put(key, pending)
    const url = new URL(endpoint + 'authorize')
    url.search = new URLSearchParams({
      client_id: this.config.VIDEO_OAUTH_CLIENT!,
      redirect_uri: this.config.VIDEO_REDIRECT!,
      response_type: 'code',
      scope,
      state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    }).toString()
    return { url: url.href }
  }
  private async exchange(
    group: string,
    params: Record<string, string>,
    revision: string,
  ): Promise<{ grant: Grant; access: string }> {
    const response = await request('token', {
      client_id: this.config.VIDEO_OAUTH_CLIENT!,
      client_secret: this.config.VIDEO_OAUTH_SECRET!,
      ...params,
    })
    const data = await response.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    if (response.status === 429)
      throw new Fault('Roblox is limiting authorization requests. Try again later.', 429)
    if (!response.ok) {
      if (data.error === 'invalid_grant') {
        if (params.grant_type === 'authorization_code')
          throw new Fault(
            'Roblox refused the authorization code. Start again in Profiles and access → Roblox.',
            403,
          )
        throw new Fault(reconnect, 403)
      }
      if (data.error === 'invalid_client')
        throw new Fault('Roblox did not recognize the video OAuth client.', 502)
      throw new Fault('Roblox could not authorize video items. Try again.', 502)
    }
    const { access_token, refresh_token, expires_in, token_type } = data
    check(
      typeof access_token === 'string' &&
        access_token.length >= 8 &&
        access_token.length <= 32768 &&
        typeof refresh_token === 'string' &&
        refresh_token.length >= 8 &&
        refresh_token.length <= 32768 &&
        typeof expires_in === 'number' &&
        expires_in > 0 &&
        String(token_type).toLowerCase() === 'bearer' &&
        data.scope === scope,
      'Roblox returned an unexpected permission or token.',
      502,
    )
    const secrets: Secrets = {
      access: access_token,
      refresh: refresh_token,
      until: Date.now() + Math.min(expires_in, 900) * 1000,
    }
    const sealed = await this.vault.seal(JSON.stringify(secrets), this.tag(group) + ':' + revision)
    return { grant: { sealed, revision, expires: Date.now() + 90 * 86400000 }, access: secrets.access }
  }
  async finish(group: string, session: string, state: unknown, code: unknown) {
    const key = this.tag(group) + ':pending'
    const pending = this.get<Pending>(key)
    check(
      pending && pending.expires > Date.now() && pending.state === state && pending.session === session,
      'Expired authorization. Open Rayro on the device that started it.',
      403,
    )
    // Consume this response before yielding. Concurrent callbacks cannot
    // exchange the same code, nor can a cancelled request restore a grant.
    this.put(key)
    if (!code) return { connected: false }
    check(
      typeof code === 'string' && code.length <= 2048 && !/\s/.test(code),
      'Invalid authorization response.',
    )
    const inFlight = this.tag(group) + ':exchange'
    this.put(inFlight, state)
    try {
      const { grant } = await this.exchange(
        group,
        {
          grant_type: 'authorization_code',
          code,
          code_verifier: await this.vault.unseal(pending.proof, key + ':' + state),
          redirect_uri: this.config.VIDEO_REDIRECT!,
        },
        token(),
      )
      check(this.get(inFlight) === state && this.active(session), 'Connection cancelled.', 409)
      this.put(this.tag(group), grant)
      return { connected: true }
    } finally {
      if (this.get(inFlight) === state) this.put(inFlight)
    }
  }
  private async open(group: string, link: Grant): Promise<Secrets> {
    return JSON.parse(await this.vault.unseal(link.sealed, this.tag(group) + ':' + link.revision))
  }
  async disconnect(group: string) {
    const link = this.current(group)
    const key = this.tag(group)
    this.put(key + ':pending')
    this.put(key + ':exchange')
    this.put(key)
    if (!link) return { revoked: true }
    try {
      const secrets = await this.open(group, link)
      const res = await request('token/revoke', {
        client_id: this.config.VIDEO_OAUTH_CLIENT!,
        client_secret: this.config.VIDEO_OAUTH_SECRET!,
        token: secrets.refresh,
        token_type_hint: 'refresh_token',
      })
      return { revoked: res.ok }
    } catch {
      return { revoked: false }
    }
  }
  // Refresh tokens are single-use. One shared request handles simultaneous
  // model, mesh and image reads, even from different devices.
  async access(group: string, rejected?: string): Promise<string> {
    const key = this.tag(group)
    const link = this.current(group)
    check(link && link.expires > Date.now(), reconnect, 403)
    const secrets = await this.open(group, link)
    const current = this.current(group)
    check(current?.revision === link.revision, reconnect, 403)
    if (current.sealed !== link.sealed) return this.access(group, rejected)
    if (secrets.until > Date.now() + 45000 && secrets.access !== rejected) return secrets.access
    const previous = this.refreshing.get(link.revision)
    if (previous) return previous
    const task = this.exchange(
      group,
      { grant_type: 'refresh_token', refresh_token: secrets.refresh },
      link.revision,
    )
      .then(({ grant, access }) => {
        check(this.current(group)?.sealed === link.sealed, reconnect, 403)
        this.put(key, grant)
        return access
      })
      .catch((e) => {
        if (e instanceof Fault && e.status === 403 && this.current(group)?.sealed === link.sealed)
          this.put(key)
        throw e
      })
      .finally(() => this.refreshing.delete(link.revision))
    this.refreshing.set(link.revision, task)
    return task
  }
}
