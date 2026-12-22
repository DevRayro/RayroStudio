import { check } from './roblox'
import {
  fileGrace,
  mediaTypes,
  releaseLimit,
  type MediaType,
  type SpaceInfo,
  type FileInfo,
} from '../shared/space'
import { fileId } from './project'
type Row = FileInfo & { g: string; reuses: number }
export const contentKey = async (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))))
export type Fingerprint = { g: string; canonical: string; source: string }
const validHash = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9+/]{43}=$/.test(s)
export function createRegistry(sql: SqlStorage) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS media_registry(id TEXT PRIMARY KEY,g TEXT NOT NULL,kind TEXT NOT NULL,bytes INTEGER NOT NULL,canonical TEXT NOT NULL,source TEXT NOT NULL,added INTEGER NOT NULL,touched INTEGER NOT NULL,reuses INTEGER NOT NULL DEFAULT 0);' +
      'CREATE INDEX IF NOT EXISTS media_fingerprints ON media_registry(g,kind,canonical);' +
      'CREATE INDEX IF NOT EXISTS media_original ON media_registry(g,kind,source)',
  )
}
export function register(
  sql: SqlStorage,
  id: string,
  kind: string,
  bytes: number,
  stamp: Fingerprint,
  now = Date.now(),
) {
  sql.exec(
    'INSERT INTO media_registry(id,g,kind,bytes,canonical,source,added,touched) VALUES(?,?,?,?,?,?,?,?)',
    id,
    stamp.g,
    kind,
    bytes,
    stamp.canonical,
    stamp.source,
    now,
    now,
  )
}
export function reuseMedia(
  sql: SqlStorage,
  group: string,
  kind: unknown,
  fingerprint: unknown,
  now = Date.now(),
) {
  check(validHash(fingerprint) && mediaTypes.includes(kind as MediaType), 'Vérifie le type de fichier.')
  const old = sql
    .exec<{ id: string }>(
      'SELECT m.id FROM media_registry m JOIN blobs b ON b.id=m.id AND b.kind=m.kind WHERE m.g=? AND m.kind=? AND (m.canonical=? OR m.source=?) ORDER BY m.touched DESC LIMIT 1',
      group,
      kind,
      fingerprint,
      fingerprint,
    )
    .toArray()[0]
  if (!old) return null
  sql.exec('UPDATE media_registry SET touched=?,reuses=reuses+1 WHERE id=?', now, old.id)
  return old.id
}
// UUIDs mentioned anywhere in any saved film, version, submission or live
// export stay protected. Err on the side of keeping a file if in doubt.
function references(sql: SqlStorage) {
  const used = new Set<string>()
  const tables = sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('project_history','video_tickets')",
    )
    .toArray()
  let query = 'SELECT v FROM docs UNION ALL SELECT v FROM jobs'
  if (tables.some((x) => x.name === 'project_history')) query += ' UNION ALL SELECT v FROM project_history'
  if (tables.some((x) => x.name === 'video_tickets'))
    query += ' UNION ALL SELECT spec AS v FROM video_tickets WHERE spec IS NOT NULL'
  for (const { v } of sql.exec<{ v: string }>(query)) {
    for (const hit of v.matchAll(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g)) used.add(hit[0])
  }
  return used
}
function inventory(sql: SqlStorage, group: string, now: number) {
  const types = Object.fromEntries(
    mediaTypes.map((k) => [k, { count: 0, bytes: 0 }]),
  ) as SpaceInfo['group']['types']
  const result: SpaceInfo['group'] = { types, saved: 0, reuses: 0, waitingUntil: 0, pending: 0, unlinked: [] }
  let protectedIds: Set<string> | undefined
  for (const x of sql.exec<Row>(
    'SELECT id,kind,bytes,added,touched,reuses FROM media_registry WHERE g=? ORDER BY bytes DESC,id',
    group,
  )) {
    const category = types[x.kind]
    category.count++
    category.bytes += x.bytes
    result.saved += x.reuses * x.bytes
    result.reuses += x.reuses
    protectedIds ??= references(sql)
    if (protectedIds.has(x.id)) continue
    const until = x.touched + fileGrace
    if (until > now) {
      result.pending += x.bytes
      result.waitingUntil = Math.min(until, result.waitingUntil || Infinity)
      continue
    }
    result.unlinked.push({ id: x.id, kind: x.kind, bytes: x.bytes, added: x.added, touched: x.touched })
  }
  return result
}
function overview(sql: SqlStorage, group: string, now: number): SpaceInfo {
  // length(blob) reads the number of bytes, not the contents of the media.
  const info = sql
    .exec<{ files: number; media: number; library: number }>(
      `
  WITH sizes AS (
    SELECT id, length(data) AS n FROM blobs
    UNION ALL SELECT id,length(data) AS n FROM blob_parts)
  SELECT (SELECT count(*) FROM blobs) AS files,
   coalesce(sum(n),0) AS media,
   coalesce(sum(CASE WHEN id LIKE 'texture-%' OR id='r6-studio' OR id='template-mesh' THEN n ELSE 0 END),0) AS library FROM sizes`,
    )
    .one()
  const renders = sql
    .exec<{ n: number }>('SELECT coalesce(sum(length(data)),0) AS n FROM video_parts')
    .one().n
  return { ...info, renders, database: sql.databaseSize, group: inventory(sql, group, now) }
}
export function mediaSpace(store: DurableObjectStorage, group: string, action?: unknown, now = Date.now()) {
  const { sql } = store
  if (action !== undefined) {
    const b = action as { confirm?: string; remove?: string[] }
    check(
      b?.confirm === group &&
        Array.isArray(b.remove) &&
        b.remove.length >= 1 &&
        b.remove.length <= releaseLimit,
      'Vérifie le groupe et les fichiers à retirer.',
    )
    const ids = new Set(b.remove)
    check(ids.size === b.remove.length && [...ids].every((id) => typeof id === 'string' && fileId.test(id)))
    const processable = inventory(sql, group, now).unlinked
    check(
      processable.filter((x) => ids.has(x.id)).length === ids.size,
      'Un fichier a été repris ou retiré. Actualise la liste. Aucun fichier supprimé.',
      409,
    )
    // No await between reference check and commit, including the full batch.
    store.transactionSync(() => {
      for (const id of ids) {
        sql.exec('DELETE FROM media_registry WHERE id=? AND g=?', id, group)
        sql.exec('DELETE FROM blob_parts WHERE id=?', id)
        sql.exec('DELETE FROM blobs WHERE id=?', id)
        sql.exec('DELETE FROM meta WHERE k IN (?,?)', 'pixels:' + id, 'png:' + id)
      }
    })
  }
  return overview(sql, group, now)
}
