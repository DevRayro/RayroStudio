// An unfinished edit is recoverable only in its original signed-in session.
// The database contains no cookie, key, title, thumbnail or profile identifier.
export type Area = 'montage' | 'atelier' | 'serie'
export type Ticket = { scope: string; key: string }
export type Lock = { scope: string; key: CryptoKey }
type Identity = { id: string; rev: string; at: number }
type Picture = { id: string; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer }
export type Input<T> = { doc: T; parts?: (ArrayBuffer | Blob)[]; photos?: Blob[] }
export type Copy<T> = Identity & { doc: T; parts: ArrayBuffer[]; photos?: (() => Promise<Blob>)[] }
export type Data = Identity & {
  scope: string
  iv: Uint8Array<ArrayBuffer>
  bytes: ArrayBuffer
  photos?: Picture[]
  refs?: string[]
}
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
// A batch contains up to 12 full-size textures. Reuse the encrypted immutable
// blobs while typing and read only the manifest when listing local drafts.
const cached = new WeakMap<CryptoKey, WeakMap<Blob, Picture>>()
function images(key: CryptoKey) {
  let box = cached.get(key)
  if (!box) cached.set(key, (box = new WeakMap()))
  return box
}
function imageTag(scope: string, picture: Omit<Picture, 'bytes'>) {
  return {
    name: 'AES-GCM',
    iv: picture.iv,
    additionalData: enc.encode(JSON.stringify(['png', scope, picture.id])),
  }
}
async function encryptPicture({ scope, key }: Lock, photo: Blob): Promise<Picture> {
  const map = images(key)
  const existing = map.get(photo)
  if (existing) return existing
  const info = { id: crypto.randomUUID(), iv: crypto.getRandomValues(new Uint8Array(12)) }
  const bytes = await crypto.subtle.encrypt(imageTag(scope, info), key, await photo.arrayBuffer())
  const encrypted = { ...info, bytes }
  map.set(photo, encrypted)
  return encrypted
}
async function openPicture({ scope, key }: Lock, picture: Picture) {
  const plain = await crypto.subtle.decrypt(imageTag(scope, picture), key, picture.bytes)
  const blob = new Blob([plain], { type: 'image/png' })
  images(key).set(blob, picture)
  return blob
}
export async function sealNote<T>(lock: Lock, id: string, value: Input<T>): Promise<Data> {
  const { scope, key } = lock
  const info = {
    scope,
    id,
    rev: crypto.randomUUID(),
    at: Date.now(),
    iv: crypto.getRandomValues(new Uint8Array(12)),
  }
  const parts = value.parts || []
  const photos: Picture[] = []
  for (const photo of value.photos || []) photos.push(await encryptPicture(lock, photo))
  const header = enc.encode(
    JSON.stringify([
      value.doc,
      parts.map((p) => (p instanceof Blob ? p.size : p.byteLength)),
      photos.map((p) => p.id),
    ]),
  )
  const len = new ArrayBuffer(4)
  new DataView(len).setUint32(0, header.byteLength)
  const input = await new Blob([len, header, ...parts]).arrayBuffer()
  const bytes = await crypto.subtle.encrypt(tag(info), key, input)
  return photos.length ? { ...info, bytes, photos } : { ...info, bytes }
}
export async function readNote<T>(lock: Lock, data: Data): Promise<Copy<T>> {
  if (lock.scope !== data.scope || data.at < Date.now() - keepFor) throw Error()
  const buf = await crypto.subtle.decrypt(tag(data), lock.key, data.bytes)
  let pos = 4 + new DataView(buf).getUint32(0)
  const [doc, sizes, ids = []] = JSON.parse(dec.decode(new Uint8Array(buf, 4, pos - 4))) as [
    T,
    number[],
    string[]?,
  ]
  const parts = sizes.map((n) => {
    const start = pos
    pos += n
    return buf.slice(start, pos)
  })
  if (pos !== buf.byteLength) throw Error()
  const refs = data.photos?.map((p) => p.id) || data.refs || []
  if (refs.length !== ids.length || refs.some((ref, i) => ref !== ids[i])) throw Error()
  const photos = ids.map(
    (id, i) => async () => openPicture(lock, data.photos?.[i] || (await loadPicture(data.id, id))),
  )
  return { id: data.id, rev: data.rev, at: data.at, doc, parts, photos }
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
// A Blob inside a structured clone can be rejected by WebKit in a private
// session. Keep each encrypted ArrayBuffer separate. Only the header has
// scope/time indexes. All additions, removals and the manifest commit together.
const imageKey = (owner: string, id: string) => 'photo:' + owner + ':' + id
function loadPicture(owner: string, id: string) {
  return run<Picture>((t, result) => {
    const req = t.get(imageKey(owner, id))
    req.onsuccess = () => {
      if (!req.result) return t.transaction.abort()
      result({ id, iv: req.result.iv, bytes: req.result.bytes })
    }
  })
}
function erase(t: IDBObjectStore, row: Data) {
  for (const id of row.refs || []) t.delete(imageKey(row.id, id))
  t.delete(row.id)
}
export function keep(data: Data) {
  return run<void>((t) => {
    if (!data.photos?.length) {
      t.put(data)
      return
    }
    const { photos, ...header } = data
    const refs = photos.map((p) => p.id)
    const req = t.get(data.id)
    req.onsuccess = () => {
      const before: string[] = req.result?.refs || []
      for (const p of photos)
        if (!before.includes(p.id)) t.put({ id: imageKey(data.id, p.id), iv: p.iv, bytes: p.bytes })
      for (const id of before) if (!refs.includes(id)) t.delete(imageKey(data.id, id))
      t.put({ ...header, refs })
    }
  })
}
// Another open tab may still be editing the same note. Never remove an edit
// that appeared after we displayed the list or started recovering the copy.
export function discard(scope: string, note: Pick<Identity, 'id' | 'rev'>) {
  return run<boolean>((t, result) => {
    const req = t.get(note.id)
    req.onsuccess = () => {
      const row = req.result as Data | undefined
      if (row && (row.scope !== scope || row.rev !== note.rev)) return result(false)
      if (row) erase(t, row)
      result(true)
    }
  })
}
export async function previous<T>(lock: Lock, skip: ReadonlySet<string>) {
  const rows = await run<Data[]>((t, result) => {
    const old = t.index('at').openCursor(IDBKeyRange.upperBound(Date.now() - keepFor, true))
    old.onsuccess = () => {
      if (old.result) {
        erase(t, old.result.value)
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
