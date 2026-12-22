// An unfinished edit is recoverable only in its original signed-in session.
// The database contains no cookie, key, title, thumbnail or profile identifier.
export type Area = 'montage' | 'atelier'
export type Ticket = { scope: string; key: string }
export type Lock = { scope: string; key: CryptoKey }
type Identity = { id: string; rev: string; at: number }
export type Input<T> = { doc: T; parts?: (ArrayBuffer | Blob)[] }
export type Copy<T> = Identity & { doc: T; parts: ArrayBuffer[] }
export type Data = Identity & { scope: string; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer }
const enc = new TextEncoder()
const dec = new TextDecoder()
export const keepFor = 7 * 86400000
export async function makeLock({ scope, key }: Ticket): Promise<Lock> {
  const raw = Uint8Array.from(atob(key), (c) => c.charCodeAt(0))
  if (raw.byteLength !== 32 || atob(scope).length !== 16) throw Error()
  return { scope, key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']) }
}
function tag(row: Omit<Data, 'bytes'>) {
  return {
    name: 'AES-GCM',
    iv: row.iv,
    additionalData: enc.encode(JSON.stringify([1, row.scope, row.id, row.rev, row.at])),
  }
}
export async function sealNote<T>({ scope, key }: Lock, id: string, value: Input<T>): Promise<Data> {
  const info = {
    scope,
    id,
    rev: crypto.randomUUID(),
    at: Date.now(),
    iv: crypto.getRandomValues(new Uint8Array(12)),
  }
  const parts = value.parts || []
  const header = enc.encode(
    JSON.stringify([value.doc, parts.map((p) => (p instanceof Blob ? p.size : p.byteLength))]),
  )
  const len = new ArrayBuffer(4)
  new DataView(len).setUint32(0, header.byteLength)
  const input = await new Blob([len, header, ...parts]).arrayBuffer()
  const bytes = await crypto.subtle.encrypt(tag(info), key, input)
  return { ...info, bytes }
}
export async function readNote<T>(lock: Lock, data: Data): Promise<Copy<T>> {
  if (lock.scope !== data.scope || data.at < Date.now() - keepFor) throw Error()
  const buf = await crypto.subtle.decrypt(tag(data), lock.key, data.bytes)
  let pos = 4 + new DataView(buf).getUint32(0)
  const [doc, sizes] = JSON.parse(dec.decode(new Uint8Array(buf, 4, pos - 4))) as [T, number[]]
  const parts = sizes.map((n) => {
    const start = pos
    pos += n
    return buf.slice(start, pos)
  })
  if (pos !== buf.byteLength) throw Error()
  return { id: data.id, rev: data.rev, at: data.at, doc, parts }
}

const storeName = 'copies'
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('rayro-reprise', 1)
    let blocked = false
    req.onupgradeneeded = () => {
      const t = req.result.createObjectStore(storeName, { keyPath: 'id' })
      t.createIndex('scope', 'scope')
      t.createIndex('at', 'at')
    }
    req.onerror = req.onblocked = () => {
      blocked = true
      reject(Error())
    }
    req.onsuccess = () => {
      if (blocked) req.result.close()
      else resolve(req.result)
    }
  })
}
async function run<T>(fn: (table: IDBObjectStore, result: (r: T) => void) => void): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      let result: T
      const tx = db.transaction(storeName, 'readwrite')
      tx.oncomplete = () => resolve(result)
      tx.onabort = tx.onerror = () => reject(Error())
      fn(tx.objectStore(storeName), (r) => {
        result = r
      })
    })
  } finally {
    db.close()
  }
}
export function keep(data: Data) {
  return run<void>((t) => t.put(data))
}
// Another open tab may still be editing the same note. Never remove an edit
// that appeared after we displayed the list or started recovering the copy.
export function discard(scope: string, note: Pick<Identity, 'id' | 'rev'>) {
  return run<boolean>((t, result) => {
    const req = t.get(note.id)
    req.onsuccess = () => {
      const row = req.result as Data | undefined
      if (row && (row.scope !== scope || row.rev !== note.rev)) return result(false)
      if (row) t.delete(note.id)
      result(true)
    }
  })
}
export async function previous<T>(lock: Lock, skip: ReadonlySet<string>) {
  const rows = await run<Data[]>((t, result) => {
    const old = t.index('at').openKeyCursor(IDBKeyRange.upperBound(Date.now() - keepFor, true))
    old.onsuccess = () => {
      if (old.result) {
        t.delete(old.result.primaryKey)
        old.result.continue()
      } else {
        const req = t.index('scope').getAll(lock.scope)
        req.onsuccess = () => result(req.result)
      }
    }
  })
  const copies: Copy<T>[] = []
  let unreadable = 0
  for (const row of rows.sort((a, b) => b.at - a.at)) {
    if (skip.has(row.id)) continue
    try {
      copies.push(await readNote<T>(lock, row))
    } catch {
      unreadable++
    }
  }
  return { copies, unreadable }
}
