import {page} from './transactions.mjs'
import {handleAsset} from './assets.mjs'

const key = id => 'allowed-tab-'+id
function valid(url) {
  try {
    const {origin,protocol,hostname,port} = new URL(url)
    return origin === 'https://studio.rayro.moe' || (port === '4173' && protocol === 'http:' && ['localhost','127.0.0.1'].includes(hostname))
  } catch {return false}
}
const revoke = async tabId => {
  await chrome.storage.session.remove(key(tabId))
  await chrome.action.setBadgeText({tabId,text:''}).catch(()=>{})
}
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(key(id)))
chrome.tabs.onUpdated.addListener((id,changes)=>{
  if (changes.url) chrome.storage.session.get(key(id)).then(enabled=>{
    if (enabled[key(id)] && (!valid(changes.url) || new URL(changes.url).origin !== enabled[key(id)])) void revoke(id)
  })
})
chrome.action.onClicked.addListener(async tab=>{
  const tabId = tab.id
  if (!valid(tab.url)) {
    await chrome.action.setBadgeText({tabId,text:'×'})
    return
  }
  const id = key(tabId)
  if ((await chrome.storage.session.get(id))[id]) return revoke(tabId)
  await chrome.storage.session.set({[id]:new URL(tab.url).origin})
  await chrome.action.setBadgeBackgroundColor({tabId,color:'#8560CF'})
  await chrome.action.setBadgeText({tabId,text:'ON'})
})
chrome.runtime.onMessage.addListener(({op,input},sender,send)=>{
  if (!sender.tab || sender.frameId !== 0 || !valid(sender.url) || sender.id !== chrome.runtime.id) return false
  const run = async () => {
    const id = key(sender.tab.id)
    const enabled = (await chrome.storage.session.get(id))[id] === new URL(sender.url).origin
    if (op === 'status') return {enabled}
    if (!enabled) throw Error('Dans les extensions de Chrome, clique sur RayroStudio pour autoriser cet onglet.')
    if (op === 'sales') return page(input)
    if (op === 'asset') return handleAsset(input)
    throw Error('Commande inconnue.')
  }
  run().then(value=>send({value}),err=>send({error:err.message}))
  return true
})
