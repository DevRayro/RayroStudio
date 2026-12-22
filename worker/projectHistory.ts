import { discarded, changedStructure, summarizeVersion } from '../shared/projectHistory'
import type { DocumentItem } from '../shared/model'
import { fileId, requireFilmFiles, validateFilm } from './project'
import { check, limited } from './roblox'
import type { Film } from '../app/film'

const stale = 'Ce montage a changé sur un autre appareil. Recharge ou enregistre une copie.'
const missing = 'Cette version n’est plus disponible. Recharge l’historique.'
function ensure(sql: SqlStorage) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS project_history(g TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,modified INTEGER NOT NULL,prioritized INTEGER NOT NULL,v TEXT NOT NULL,PRIMARY KEY(g,id,version))',
  )
}
function current(sql: SqlStorage, group: string, id: string): DocumentItem | undefined {
  const prev = sql.exec<{ v: string }>('SELECT v FROM docs WHERE g=? AND id=?', group, id).toArray()[0]
  if (prev) return JSON.parse(prev.v)
}
function archive(sql: SqlStorage, group: string, old: DocumentItem, doc: DocumentItem) {
  const key = [group, old.id]
  sql.exec(
    'INSERT INTO project_history VALUES(?,?,?,?,?,?)',
    ...key,
    old.version,
    old.modified,
    changedStructure(old.data, doc.data) ? 1 : 0,
    JSON.stringify(old),
  )
  const meta = sql
    .exec<{ version: number; modified: number; bytes: number; prioritized: number }>(
      'SELECT version,modified,length(CAST(v AS BLOB)) AS bytes,prioritized FROM project_history WHERE g=? AND id=? ORDER BY version DESC',
      ...key,
    )
    .toArray()
  for (const version of discarded(meta))
    sql.exec('DELETE FROM project_history WHERE g=? AND id=? AND version=?', ...key, version)
}
export function projectHistory(sql: SqlStorage, group: string, q: URLSearchParams) {
  const id = q.get('id') || '',
    wanted = q.get('version')
  check(fileId.test(id))
  const doc = current(sql, group, id)
  check(doc, missing, 404)
  ensure(sql)
  if (wanted !== null) {
    check(/^[1-9]\d{0,14}$/.test(wanted))
    const row = sql
      .exec<{ v: string }>(
        'SELECT v FROM project_history WHERE g=? AND id=? AND version=?',
        group,
        id,
        Number(wanted),
      )
      .toArray()[0]
    check(row, missing, 404)
    return JSON.parse(row.v)
  }
  const clips = new Set((doc.data as Film).clips.map((c) => c.id))
  const versions = []
  for (const row of sql.exec<{ v: string }>(
    'SELECT v FROM project_history WHERE g=? AND id=? ORDER BY version DESC',
    group,
    id,
  ))
    versions.push(summarizeVersion(JSON.parse(row.v), clips))
  return { current: summarizeVersion(doc, clips), versions }
}
export function saveProject(
  store: DurableObjectStorage,
  group: string,
  b: Record<string, unknown>,
  now: number,
) {
  const sql = store.sql
  check(typeof b.id === 'string' && fileId.test(b.id))
  const id = b.id
  const previous = current(sql, group, id)
  const version = previous?.version ?? 0
  const removed = 'project-removed:' + group + ':' + id
  ensure(sql)
  if (b.remove) {
    if (!previous && b.safeRetry === true) return { ok: true }
    check((b.version ?? 0) === version, stale, 409)
    store.transactionSync(() => {
      sql.exec('DELETE FROM docs WHERE g=? AND id=?', group, id)
      sql.exec('DELETE FROM project_history WHERE g=? AND id=?', group, id)
      // Remember only the spent ID. A delayed retry of the original creation
      // must not bring an explicitly deleted project back.
      if (previous) sql.exec("INSERT OR REPLACE INTO meta VALUES(?, '1')", removed)
    })
    return { ok: true }
  }
  const name = limited(b.name, 70, 1)
  if (!previous)
    check(
      !sql.exec('SELECT k FROM meta WHERE k=?', removed).toArray().length,
      'Ce montage a été supprimé. Tu peux conserver ta saisie dans une copie.',
      409,
    )
  const base = b.version ?? 0
  if (
    previous &&
    b.safeRetry === true &&
    (base === version || base === version - 1) &&
    name === previous.name &&
    JSON.stringify(b.data) === JSON.stringify(previous.data)
  )
    return previous
  check(base === version, stale, 409)
  validateFilm(b.data)
  requireFilmFiles(b.data, sql, group)
  const doc = { id, name, version: version + 1, modified: now, data: b.data }
  store.transactionSync(() => {
    if (previous) archive(sql, group, previous, doc)
    sql.exec('INSERT OR REPLACE INTO docs VALUES(?,?,?)', group, id, JSON.stringify(doc))
  })
  return doc
}
