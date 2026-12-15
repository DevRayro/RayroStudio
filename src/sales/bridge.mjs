// A tab must be explicitly activated using Chrome's extension button.
export function requestExtension(op, input) {
  return new Promise((resolve,reject) => {
    const id = crypto.randomUUID()
    function finish(err,value) {
      clearTimeout(timer)
      window.removeEventListener('message',onMessage)
      if (err) reject(new Error(err))
      else resolve(value)
    }
    function onMessage({source,origin,data}) {
      if (source !== window || origin !== location.origin || data?.id !== id || data?.bridge !== 'rayro-response') return
      if (data.ack) {
        clearTimeout(timer)
        timer = setTimeout(()=>finish('Délai dépassé. Réessaie dans un instant.'),65000)
      } else finish(data.error,data.value)
    }
    let timer = setTimeout(()=>finish('Extension RayroStudio absente. Installe-la dans Chrome et recharge la page.'),1800)
    window.addEventListener('message',onMessage)
    window.postMessage({bridge:'rayro-request',id,op,input},location.origin)
  })
}
