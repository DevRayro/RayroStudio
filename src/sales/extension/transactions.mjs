export const api = 'https://economy.roblox.com/v2/groups/138785748/transactions'
export function normalizeTransaction(t) {
  const d = t.details || {}
  // Never send Roblox credentials, usernames, purchase tokens or unrelated fields.
  return {
    id:t.idHash || (Number.isSafeInteger(t.id) ? String(t.id) : ''),
    asset:d.id, buyer:t.agent?.id, time:t.created, net:t.currency?.amount ?? d.currency?.amount,
    name:d.name, type:d.type === 'Asset' ? '' : d.type,
    place:d.place?.name, location:d.place?.placeId, channel:d.place ? 'Game' : ''
  }
}

export function backoff(retryAfter,failures,now=Date.now()) {
  const hint = retryAfter && !/^\d+$/.test(retryAfter) ? Date.parse(retryAfter)-now : Number(retryAfter)*1000
  return Math.max(Number.isFinite(hint) ? hint : 0, Math.min(600000,15000*2**Math.min(6,failures)))
}

let locked = false
export async function page({cursor=''} = {}) {
  if (typeof cursor !== 'string' || cursor.length > 4096) throw Error('Curseur Roblox invalide.')
  if (locked) return {wait:2500}
  locked = true
  try {
    const store = chrome.storage.session
    const {nextAt=0, failures=0} = await store.get(['nextAt','failures'])
    if (Date.now() < nextAt) return {wait:nextAt-Date.now()}
    const url = new URL(api)
    url.search = new URLSearchParams({limit:100,transactionType:'Sale',cursor})
    let response
    try {
      response = await fetch(url,{method:'GET',credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
    } catch { throw Error('Roblox est injoignable. Vérifie le réseau ou importe ton CSV.') }
    if (response.status === 429 || response.status >= 500) {
      const wait = backoff(response.headers.get('Retry-After'),failures)
      await store.set({nextAt:Date.now()+wait,failures:failures+1})
      return {wait, limited:true}
    }
    if (response.status===401 || response.status===403) throw Error('Connecte-toi sur Roblox dans ce profil Chrome et vérifie ton accès aux revenus de japannn.')
    if (!response.ok) throw Error('Roblox a refusé la lecture des ventes ('+response.status+').')
    const body = await response.json()
    if (!Array.isArray(body.data)) throw Error('Format Roblox inattendu.')
    await store.set({nextAt:Date.now()+2200,failures:0})
    return {rows:body.data.map(normalizeTransaction),cursor:body.nextPageCursor || ''}
  } finally { locked = false }
}
