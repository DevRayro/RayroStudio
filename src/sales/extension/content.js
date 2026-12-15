if (location.origin === 'https://studio.rayro.moe' || location.port === '4173') window.addEventListener('message', async ({source,origin,data}) => {
  if (source !== window || origin !== location.origin || data?.bridge !== 'rayro-request' ||
      !['status','sales','asset'].includes(data.op) || typeof data.id !== 'string' || data.id.length > 64) return
  const send = payload => window.postMessage({bridge:'rayro-response',id:data.id,...payload}, origin)
  send({ack:true})
  try { send(await chrome.runtime.sendMessage({op:data.op,input:data.input})) }
  catch { send({error:'Extension indisponible. Recharge la page puis clique sur RayroStudio dans Chrome.'}) }
})
