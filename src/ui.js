const paths={
 video:'M3 5h12v14H3z M15 10l6-4v12l-6-4',
 chart:'M4 20V4m0 16h17 M9 15v-4m5 4V5m5 10V8',
 box:'M12 2 2.8 7v10l9.2 5 9.2-5V7z M3 7l9 5 9-5M12 22V12M7.5 4.5l9 5',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.6 2.5q-1.6.7-1.6 2.5m0 3h.01',
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 key:'M21 7a5 5 0 0 1-6.5 4.8L11 15v3H8v3H3v-4l8.4-8.5A5 5 0 1 1 21 7zM17 6h.01',
 check:'M4 12l5 5L20 6', close:'M6 6l12 12M6 18 18 6',
 plus:'M5 12h14M12 5v14', copy:'M9 9h12v12H9zM15 5V3H3v12h2',
 trash:'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
 play:'M7 4v16l13-8z',pause:'M8 5v14m8-14v14',back:'M5 5v14m14 0L8 12l11-7z',
 more:'M5 12h.2M12 12h.2M19 12h.2',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 upload:'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
 sound:'M4 10v4h4l5 5V5l-5 5zM16 9a4 4 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
 mute:'M4 10v4h4l5 5V5l-5 5zM17 10l5 5m0-5-5 5',
 music:'M9 17V6l12-3v12M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0m12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 shirt:'M9 4a3 3 0 0 0 6 0l7 3-2 5-3-1v9H7v-9l-3 1-2-5z',
 film:'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4',
 image:'M3 4h18v16H3zM3 16l5-5 4 4 4-5 5 5M15 8h.1',
 down:'M6 9l6 6 6-6',up:'M6 15l6-6 6 6',
 next:'M9 5l7 7-7 7', edit:'M4 16 16 4l4 4L8 20H4zM13 7l4 4',
 layers:'M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5',
 settings:'M3 6h9m4 0h5M3 12h3m4 0h11M3 18h10m4 0h4M16 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 folder:'M3 5h7l2 3h9v12H3z',
 phone:'M6 3h12v18H6zM11 18h2', cycle:'M20 6v5h-5M4 18v-5h5m-5 0a8 8 0 0 0 15 3M5 8a8 8 0 0 1 15 3',
}
export const icon=(name,size=17)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="${['pause','more'].includes(name)?3.2:1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
export const esc=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]))
export const $=(s,p=document)=>p.querySelector(s)
export const $$=(s,p=document)=>[...p.querySelectorAll(s)]
export function notify(message,ms=5200){
 const el=document.createElement('div')
 el.textContent=message
 $('#notices').append(el)
 setTimeout(()=>el.remove(),ms)
}
export function modal(title,html){
 const el=$('#modal')
 if(el.open)el.close()
 el.innerHTML=`<div class="dhead"><h2>${esc(title)}</h2><button class="ic" aria-label="Fermer">${icon('close')}</button></div><div class="dbody">${html}</div>`
 $('.dhead button',el).onclick=()=>el.close()
 el.showModal()
 return el
}
export function download(blob,name){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob)
 link.download=name
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),120000)
}
export const extensions=`<p>Décompresse <a href="/RayroChrome.zip" download>RayroChrome.zip</a>. Dans <b>chrome://extensions</b>, active le mode développeur puis charge le dossier non empaqueté. Recharge le studio et clique sur l’extension dans cet onglet pour autoriser les lectures Roblox.</p>`
