import { parseJob } from './model.mjs'

export async function connect() {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open('RayroStudio-UGC',1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('jobs',{keyPath:'id'})
      req.result.createObjectStore('operations')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  function query(table, method, ...params) {
    return new Promise((resolve,reject) => {
      const tx = db.transaction(table,method.startsWith('get') ? 'readonly':'readwrite')
      const req = tx.objectStore(table)[method](...params)
      tx.oncomplete = () => resolve(req.result)
      tx.onabort = () => reject(tx.error || Error('Échec de l’écriture locale.'))
    })
  }
  return {
    list: () => query('jobs','getAll'),
    put: job => query('jobs','put',parseJob(job)),
    remove: id => query('jobs','delete',id),
    operation: id => query('operations','get',id),
    saveOperation: (id, info) => query('operations','put',info,id),
    clearOperation: id => query('operations','delete',id),
    close: () => db.close()
  }
}

export async function api(url, opts = {}) {
  const r = await fetch(url,{ credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(35000), ...opts })
  const data = await r.json().catch(() => null)
  if (!r.ok || !data) {
    const err = Error(data?.error || (r.status === 401 ? 'Connecte-toi au studio pour accéder à la file privée.' : 'Connexion au studio indisponible.'))
    err.status = r.status
    throw err
  }
  return data
}

export const shared = {
  async list() {
    const {jobs} = await api('/api/queue')
    if (!Array.isArray(jobs)) throw Error('File privée indisponible.')
    return jobs.map(parseJob)
  },
  put: job => api('/api/queue',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(parseJob(job)) }),
  remove: id => api('/api/queue/' + id, { method:'DELETE' })
}
