import { check } from './roblox'
import { createRegistry, register, type Fingerprint } from './space'
const chunk = 800_000
export class Media {
  constructor(private store: DurableObjectStorage) {
    createRegistry(this.store.sql)
    this.store.sql.exec(
      'CREATE TABLE IF NOT EXISTS blob_parts (id TEXT, n INTEGER, data BLOB NOT NULL, PRIMARY KEY(id,n));',
    )
  }
  save(id: string, kind: string, data: ArrayBuffer, stamp?: Fingerprint) {
    const sql = this.store.sql
    // A SQLite-backed Durable Object limits each row to 2 MB. Keep the existing
    // small blobs layout and split audio or large transparent textures atomically.
    this.store.transactionSync(() => {
      sql.exec('DELETE FROM blob_parts WHERE id=?', id)
      sql.exec(
        'INSERT OR REPLACE INTO blobs VALUES(?,?,?)',
        id,
        kind,
        data.byteLength <= chunk ? data : new ArrayBuffer(0),
      )
      if (stamp) register(sql, id, kind, data.byteLength, stamp)
      if (data.byteLength > chunk) {
        for (let i = 0; i < data.byteLength; i += chunk) {
          sql.exec('INSERT INTO blob_parts VALUES(?,?,?)', id, i / chunk, data.slice(i, i + chunk))
        }
      }
    })
  }
  read(id: string) {
    const sql = this.store.sql
    const row = sql
      .exec<{ kind: string; data: ArrayBuffer }>('SELECT kind,data FROM blobs WHERE id=?', id)
      .toArray()[0]
    check(row, 'File missing from this space.', 404)
    if (!row.data.byteLength) {
      const parts = sql
        .exec<{ data: ArrayBuffer }>('SELECT data FROM blob_parts WHERE id=? ORDER BY n', id)
        .toArray()
      check(parts.length, 'Incomplete file.', 500)
      const all = new Uint8Array(parts.reduce((n, p) => n + p.data.byteLength, 0))
      for (const [index, p] of parts.entries()) all.set(new Uint8Array(p.data), index * chunk)
      row.data = all.buffer
    }
    return row
  }
  serve(id: string, range: string | null) {
    const { kind, data } = this.read(id)
    const type =
      kind === 'image' || kind === 'backdrop' || kind === 'surface'
        ? 'image/png'
        : kind === 'audio'
          ? audioType(data)
          : 'application/octet-stream'
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
    if (!range) return new Response(data, { headers })
    const n = data.byteLength,
      match = range.match(/^bytes=(\d*)-(\d*)$/)
    const invalid = () => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } })
    if (!match || (!match[1] && !match[2])) return invalid()
    const start = match[1] ? +match[1] : Math.max(0, n - Number(match[2]))
    const end = match[1] && match[2] ? Math.min(+match[2], n - 1) : n - 1
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= n)
      return invalid()
    return new Response(data.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, 'Content-Range': 'bytes ' + start + '-' + end + '/' + n },
    })
  }
}
function audioType(data: ArrayBuffer) {
  const prefix = new TextDecoder().decode(new Uint8Array(data, 0, Math.min(16, data.byteLength)))
  if (prefix.startsWith('RIFF')) return 'audio/wav'
  if (prefix.includes('ftyp')) return 'audio/mp4'
  if (prefix.startsWith('OggS')) return 'audio/ogg'
  if (prefix.startsWith('fLaC')) return 'audio/flac'
  const first = new Uint8Array(data)
  if (first[0] === 255 && (first[1] & 246) === 240) return 'audio/aac'
  return 'audio/mpeg'
}
