import { test, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes } from 'node:crypto'
import { mediaSpace, createRegistry, register, reuseMedia } from '../worker/space'
import { fileGrace } from '../shared/space'
function init() {
  const db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE docs(v TEXT);CREATE TABLE jobs(v TEXT);CREATE TABLE blobs(id TEXT PRIMARY KEY,kind TEXT,data BLOB);CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE blob_parts(id TEXT,n INTEGER,data BLOB);CREATE TABLE video_parts(sid TEXT,n INTEGER,data BLOB)',
  )
  const sql = {
    databaseSize: 32768,
    exec(query, ...args) {
      if (query.includes('CREATE TABLE')) {
        db.exec(query)
        return
      }
      const result = db.prepare(query).all(...args)
      result.one = () => result[0]
      result.toArray = () => [...result]
      return result
    },
  }
  createRegistry(sql)
  const store = {
    sql,
    transactionSync(work) {
      db.exec('BEGIN')
      try {
        work()
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  const now = 1700000000000
  const files = (g = '42', added = now - fileGrace - 1) => {
    const id = randomUUID(),
      key = randomBytes(32).toString('base64')
    register(sql, id, 'image', 7, { g, canonical: key, source: key }, added)
    sql.exec("INSERT INTO blobs VALUES(?,'image',X'')", id)
    sql.exec("INSERT INTO blob_parts VALUES(?,0,X'01020304050607')", id)
    sql.exec("INSERT INTO meta VALUES(?,'{}')", 'pixels:' + id)
    sql.exec("INSERT INTO meta VALUES(?,'{}')", 'png:' + id)
    return { id, key }
  }
  const state = (g = '42') => mediaSpace(store, g, undefined, now)
  const drop = (ids, g = '42') => mediaSpace(store, g, { confirm: g, remove: ids }, now)
  return { store, db, sql, now, files, state, drop }
}
test('cleanup skips old library files, pending uploads, saved work, history and running exports', () => {
  const { sql, db, now, files, state, drop } = init()
  try {
    const a = files(),
      b = files(),
      c = files(),
      d = files(),
      e = files(),
      f = files(),
      other = files('83')
    const fresh = files('42', now - fileGrace + 1)
    const legacy = randomUUID()
    sql.exec("INSERT INTO blobs VALUES(?,'image',X'01')", legacy)
    sql.exec("INSERT INTO blobs VALUES('texture-2','image',X'010203')")
    sql.exec("INSERT INTO video_parts VALUES('test',1,X'0102')")
    sql.exec('INSERT INTO docs VALUES(?)', JSON.stringify({ data: { audio: { file: a.id } } }))
    sql.exec('INSERT INTO jobs VALUES(?)', JSON.stringify({ step: 'cancelled', geometry: b.id }))
    expect(state().group.unlinked).toHaveLength(4)
    db.exec('CREATE TABLE project_history(v TEXT);CREATE TABLE video_tickets(spec TEXT)')
    sql.exec(
      'INSERT INTO project_history VALUES(?)',
      JSON.stringify({ data: { clips: [{ backdrop: { file: c.id } }] } }),
    )
    sql.exec('INSERT INTO video_tickets VALUES(?)', JSON.stringify({ inputs: ['/api/file/' + d.id] }))
    const info = state()
    expect(info).toMatchObject({
      files: 10,
      renders: 2,
      library: 3,
      media: 60,
      group: { pending: 7, waitingUntil: now + 1 },
    })
    expect(info.group.unlinked.map((r) => r.id).sort()).toEqual([e.id, f.id].sort())
    for (const id of ['texture-2', legacy, a.id, b.id, c.id, d.id, other.id, fresh.id]) {
      expect(() => drop([e.id, id])).toThrow()
      expect(state().files).toBe(10)
    }
    expect(() => drop([e.id, e.id])).toThrow()
    expect(reuseMedia(sql, '42', 'image', f.key, now)).toBe(f.id)
    expect(() => drop([e.id, f.id])).toThrow()
    expect(state().files).toBe(10)
    const after = drop([e.id])
    expect(after).toMatchObject({ files: 9, media: 53, renders: 2, group: { unlinked: [], pending: 14 } })
    expect(sql.exec('SELECT k FROM meta WHERE k LIKE ?', '%' + e.id).toArray()).toHaveLength(0)
    expect(sql.exec('SELECT id FROM blob_parts WHERE id=?', e.id).toArray()).toHaveLength(0)
    expect(state('83').group.unlinked).toHaveLength(1)
  } finally {
    db.close()
  }
})
test('concurrent use or an interrupted SQLite cleanup leaves the entire selection intact', () => {
  const { db, sql, files, state, drop } = init()
  try {
    const a = files(),
      b = files()
    expect(state().group.unlinked).toHaveLength(2)
    sql.exec(
      'INSERT INTO docs VALUES(?)',
      JSON.stringify({ data: { clips: [{ picture: '/api/file/' + b.id }] } }),
    )
    expect(() => drop([a.id, b.id])).toThrow()
    expect(state().files).toBe(2)
    sql.exec('DELETE FROM docs')
    db.exec(
      "CREATE TRIGGER reject BEFORE DELETE ON blobs WHEN old.id='" +
        b.id +
        "' BEGIN SELECT raise(ABORT,'test'); END;",
    )
    expect(() => drop([a.id, b.id])).toThrow()
    expect(state().group.unlinked).toHaveLength(2)
    expect(state().media).toBe(14)
    expect(sql.exec('SELECT count(*) AS n FROM meta').one().n).toBe(4)
  } finally {
    db.close()
  }
})
