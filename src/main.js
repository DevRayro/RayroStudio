import {$,$$,icon,esc,modal,notify,extensions} from './ui.js'
for(const el of $$('[data-icon]'))el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon))
const menu={video:()=>import('./editor.js'),sales:()=>import('./sales/index.js'),ugc:()=>import('./ugc/index.js')}
const names={video:'Vidéo',sales:'Ventes',ugc:'Atelier UGC'}
const root=$('#app')
let cleanup,route,nav=Promise.resolve()
async function open(){
 const page=Object.hasOwn(menu,location.hash.slice(1)) ? location.hash.slice(1) : 'video'
 if(route===page)return
 await cleanup?.()
 cleanup=null
 route=page
 for(const el of $$('.topbar nav a'))el.classList.toggle('chosen',el.hash==='#'+page)
 document.title=names[page]+' · RayroStudio'
 root.className=page
 root.innerHTML='<div class="opening">Ouverture…</div>'
 const app=await menu[page]()
 root.replaceChildren()
 cleanup=await app.mount(root)
}
function navigate(){
 nav=nav.then(open).catch(e=>{route=null;root.innerHTML=`<div class="opening">${esc(e.message)}<br>Recharge la page pour réessayer.</div>`;console.error(e)})
}
window.addEventListener('hashchange',navigate)
navigate()
$('#guide').onclick=()=>modal('Guide du studio',`<h3>01　Préparer une vidéo</h3>
<p>Charge le fichier Rayro-R6.json du Mac une seule fois par navigateur. Chaque tenue a ses propres couleurs, objets, code et rotation. Fais glisser le personnage pour choisir son angle de départ. La barre d’espace lance la lecture.</p>
<p>Colle un ou plusieurs ID du catalogue, un lien de profil, ou <b>outfit:123456</b> pour une tenue Roblox. Le code CAC reste un texte à afficher. Si Roblox refuse un fichier, utilise l’extension ou l’import OBJ de Studio.</p>
<h3>02　Connecter Roblox</h3>${extensions}
<p>Les projets, le rig et les relevés restent dans ce navigateur. Dans Ventes, importe les rapports CSV ou ZIP du groupe. Les actualisations suivantes complètent l’historique.</p>
<h3>03　Préparer un UGC</h3><p>Ajoute un PNG dans UGC puis suis les étapes du plugin dans la place UGC. Vérifie la caméra et le résultat dans Studio avant de confirmer l’envoi à Roblox. Confirme la programmation dans le plugin et laisse Studio ouvert. Il prépare une copie à l’heure prévue. La soumission et la vente restent manuelles.</p>`)
const account=$('#account')
let state={}
async function refresh(){
 try{state=await fetch('/api/session',{cache:'no-store'}).then(r=>r.json())}catch{state={}}
 account.innerHTML=icon(state.authenticated?'check':'lock')+(state.authenticated?'Connecté':'Accès privé')
}
refresh()
account.onclick=async()=>{
 await refresh()
 const d=modal('Accès privé',state.authenticated?
 `<p>Session ouverte sur cet appareil. ${state.queue?'Le stockage privé est disponible.':'Stockage Cloudflare non lié.'} ${state.uploads?'Envoi de textures activé.':'Envoi Open Cloud non configuré.'}</p><button id="leave">Déconnexion</button>`:
 `<p>Pour synchroniser les ventes et les créations entre appareils, ouvre ta session avec la clé personnelle du studio.</p>
 <form><label class="stack">Clé de RayroStudio<input type="password" maxlength="256" autocomplete="current-password" required></label>
 <div class="row"><label class="btn">${icon('upload')} Fichier .key<input hidden type="file" accept=".key,.txt"></label><button class="primary">Se connecter</button></div></form>
 <p>Ne saisis jamais ton mot de passe ou ton cookie Roblox ici.</p>`)
 async function session(password){
  try{
   const r=await fetch('/api/session',{method:password?'POST':'DELETE',headers:{'Content-Type':'application/json'},body:password?JSON.stringify({password}):undefined})
   if(!r.ok)throw Error((await r.json()).error||'Accès impossible')
   d.close()
   await refresh()
   if(route!=='video'){route=null;navigate()}
  }catch(e){notify(e.message)}
 }
 if(state.authenticated)$('#leave',d).onclick=()=>session()
 else{
  const field=$('input[type=password]',d)
  $('input[type=file]',d).onchange=async e=>{const f=e.target.files[0];if(f&&f.size<300)field.value=(await f.text()).trim()}
  $('form',d).onsubmit=e=>{e.preventDefault();session(field.value)}
 }
}
