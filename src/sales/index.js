import {date,day} from './core.mjs'
import {requestExtension} from './bridge.mjs'
import {exchange} from './sync.mjs'

const paths = {
  upload:'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 15V3m-5 5 5-5 5 5',
  download:'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 3v12m-5-5 5 5 5-5',
  refresh:'M20 5v5h-5M4 19v-5h5M4 9a8 8 0 0 1 15-1l1 2M4 14l1 2a8 8 0 0 0 15-1',
  options:'M4 7h6m4 0h6M4 17h10m4 0h2M14 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0m4 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  chart:'M4 3v17h17M9 15v-4m5 4V5m5 10V8',
  cross:'m6 6 12 12M6 18 18 6'
}
const icon = name => `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
const esc = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const number = new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1})
const fmt = v=>number.format(v)
const dt = new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'})
const monthLabel = new Intl.DateTimeFormat('fr-FR',{month:'short',year:'numeric',timeZone:'UTC'})
const clock = new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'})
const channel = value=>value==='Website' ? 'Site Roblox' : value==='Game' ? 'En jeu' : value
const types = value=>value==='FaceAccessory' ? 'Accessoires de visage' : value==='Shirt' ? 'Chemises' : value
const colors = ['#bba2ff','#80daba','#ffbe92','#86baff','#5a5965']
const tabs = (key,options,current) => `<div class="rs-tabs">${options.map(([id,label])=>`<button data-${key}="${id}" aria-pressed="${id===current}">${label}</button>`).join('')}</div>`
const options = (label,values,translate) => `<option value="">${label}</option>${values.map(v=>`<option value="${esc(v)}">${esc(translate(v))}</option>`).join('')}`
function save(blob,filename) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

function summary({total:t,previous:p,productCount}) {
  const metric = (label,k,unit,foot) => {
    const diff = p && p[k] > 0 ? (t[k]/p[k]-1)*100 : null
    return `<article class="rs-panel"><p>${label}</p><div class="rs-metric">${fmt(t[k])} <span>${unit}</span></div>
      <small>${diff===null ? foot : `<span class="${diff>=0?'rs-up':'rs-down'}">${diff>0?'+':''}${fmt(diff)} %</span> · période préc.`}</small></article>`
  }
  return metric('Revenus','net','R$', t.priced===t.sales && t.sales ? fmt(t.gross)+' R$ bruts' : 'Part du groupe')
    + metric('Ventes','sales','', fmt(productCount)+' articles distincts')
    + metric('Acheteurs distincts','buyers','', t.known===t.sales ? fmt(t.known-t.buyers)+' achats supplémentaires' : fmt(t.known)+' ventes identifiées')
    + metric('Revenu moyen','average','R$', 'Par vente')
}

function chart({series,activeDays,days},metric) {
  const unit = metric==='net' ? ' R$' : ' ventes'
  const max = Math.max(4,...series.map(p=>Math.abs(p[metric])))
  const step = Math.pow(10,Math.floor(Math.log10(max/4)))
  const ceiling = Math.ceil(max/4/step)*step*4
  const indices = new Set([0,.25,.5,.75,1].map(f=>Math.round((series.length-1)*f)))
  const hint = `${activeDays} / ${days} jours avec ventes importées · UTC`
  return `<div class="rs-between"><h2>Évolution</h2>${tabs('metric',[['net','Revenus'],['sales','Ventes']],metric)}</div>
  <div class="rs-chart"><div class="rs-scale">${[1,.75,.5,.25,0].map(v=>`<span>${fmt(v*ceiling)}</span>`).join('')}</div>
  <div class="rs-bars">${series.map(p=>{
    const title = dt.format(p.from)+(p.from===p.to?'':' – '+dt.format(p.to))+' · '+(p.covered ? fmt(p[metric])+unit : 'Aucune vente importée')
    return `<button type="button" class="rs-bar" data-point="${p.from}" title="${title}" aria-label="${title}"><i style="height:${Math.abs(p[metric])/ceiling*100}%;${p[metric]<0?'background:#ff988c;':''}"></i></button>`
  }).join('')}</div>
  <div></div><div class="rs-axis">${[...indices].map(i=>`<span>${dt.format(series[i].from)}</span>`).join('')}</div></div>
  <div class="rs-hint" data-default="${hint}">${hint}</div>`
}

function sources({leaders,total:t}) {
  const rows = [...leaders].sort((a,b)=>b.sales-a.sales)
  const rest = t.sales-rows.reduce((v,r)=>v+r.sales,0)
  if (rest) rows.push({name:'Autres',sales:rest})
  return `<h2>Origine des ventes</h2><p>Répartition par lieu d’achat</p>
  <div class="rs-stack">${rows.map((r,i)=>`<i style="background:${colors[i]};flex:${r.sales}"></i>`).join('')}</div>
  ${rows.map((r,i)=>`<div class="rs-source"><i class="rs-dot" style="background:${colors[i]}"></i><span title="${esc(r.name)}">${esc(r.name)}</span><b>${fmt(100*r.sales/t.sales)} %</b></div>`).join('') || '<p>Aucune vente dans la sélection.</p>'}`
}

function heat(hours) {
  const max = Math.max(...hours.flat())
  return `<div class="rs-heat"><span></span>${hours[0].map((_,h)=>`<span>${h%3===0?h+'h':''}</span>`).join('')}
  ${hours.map((row,i)=>{
    const label = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'][i]
    return `<span>${label}</span>${row.map((v,h)=>`<i title="${label} ${h} h · ${v} ventes" style="background:rgba(187,162,255,${.07+.93*v/(max||1)})"></i>`).join('')}`
  }).join('')}</div><small>Nombre de ventes par heure, du plus clair (maximum de ${fmt(max)}) au plus sombre. Heures UTC.</small>`
}

function table({rows,total},{kind,page,order,desc}) {
  const recent = kind==='recent'
  const cols = recent ? [['name','Article'],['time','Date UTC'],['','Lieu'],['price','Prix'],['net','Revenu']]
    : [['name',kind==='products'?'Article':'Lieu'],['sales','Ventes'],['buyers','Acheteurs'],['average','R$ / vente'],['net','Revenus']]
  if (!total) return '<p class="rs-emptycell">Aucune vente ne correspond à ces filtres.</p>'
  return `<div class="rs-table"><table><thead><tr>${cols.map(([k,label])=>`<th>${k ? `<button class="rs-sort" data-sort="${k}">${label} ${k===order?(desc?'↓':'↑'):''}</button>` : label}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r,i)=>`<tr><td><div class="rs-row"><span class="rs-n">${page*12+i+1}</span><div>
    ${r.asset?`<a class="rs-name" rel="noopener noreferrer" target="_blank" title="${esc(r.name)}" href="https://www.roblox.com/catalog/${r.asset}">${esc(r.name)} ↗</a><small><button class="rs-filter" data-filter="${r.asset}" title="Voir la courbe de cet article">${r.asset} · Analyser</button></small>`:`<span class="rs-name">${esc(r.name)}</span>`}
    </div></div></td>${recent ? `<td>${clock.format(r.time)}</td><td>${esc(r.place||channel(r.channel)||'—')}</td><td>${r.price===null?'—':fmt(r.price)+' R$'}</td>`
    : `<td>${fmt(r.sales)}</td><td>${fmt(r.buyers)}</td><td>${fmt(r.average)}</td>`}<td><b>${fmt(r.net)} R$</b></td></tr>`).join('')}</tbody></table></div>
  <div class="rs-between"><small>${page*12+1} – ${Math.min(total,(page+1)*12)} sur ${fmt(total)}</small><div class="rs-row">
  <button data-page="-1" ${page===0?'disabled':''}>Précédent</button><button data-page="1" ${(page+1)*12>=total?'disabled':''}>Suivant</button></div></div>`
}

const settings = `<dialog class="rs-modal">
<div class="rs-between"><h2>Accès et données</h2><button data-act="close" aria-label="Fermer">${icon('cross')}</button></div>
<h3>Connexion à Roblox</h3>
<p>Dans Chrome, décompresse l’extension. Ouvre <b>chrome://extensions</b>, active le mode développeur puis choisis « Charger l’extension non empaquetée ». Sélectionne le dossier contenant manifest.json.</p>
<p>Connecte-toi sur Roblox. Recharge cette page et clique sur l’extension RayroStudio dans cet onglet. Le badge ON autorise la lecture des ventes de japannn et des objets. Clique à nouveau pour couper l’accès.</p>
<a class="rs-btn" href="/RayroChrome.zip" download>${icon('download')} Extension Chrome</a>
<p><button data-act="history">Compléter l’historique</button></p><small>La première lecture complète peut prendre du temps. Arrête-la puis reprends ici si nécessaire. Pour les périodes déjà importées, le bouton Actualiser récupère les ventes récentes.</small>
<p><label class="rs-row"><input data-key="auto" type="checkbox"> Actualiser toutes les 5 minutes, onglet visible</label></p>
<div class="rs-divider"></div>
<h3>Transfert chiffré sur téléphone</h3>
<p>Utilise la même phrase secrète sur chaque appareil pour fusionner les ventes. Attends au moins une minute entre deux synchronisations. Sans la phrase, le coffre ne pourra pas être récupéré.</p>
<input data-key="password" type="password" autocomplete="off" placeholder="Phrase secrète · 12 caractères minimum" aria-label="Phrase secrète">
<div class="rs-row"><button data-act="exchange" class="rs-primary">Fusionner le coffre</button><button data-act="backup">Sauvegarder en fichier</button></div>
<p>Pour transférer sans serveur, envoie le fichier .rayro à ton appareil puis importe-le avec cette phrase.</p>
<button data-act="restore">Importer un fichier .rayro</button>
<div class="rs-status" data-key="private-status" role="status"></div>
<div class="rs-divider"></div>
<details><summary>Données de ce navigateur</summary>
<p>Les ventes et identifiants acheteurs sont conservés dans le navigateur. Les exports CSV d’analyse excluent les identifiants acheteurs. Le coffre chiffré inclut les identifiants pour dédoublonner les ventes et compter les acheteurs.</p>
<button class="rs-danger" data-act="reset">Effacer les ventes locales</button></details>
</dialog>`

const empty = `<div class="rs-empty"><div class="rs-drop"><div class="rs-drop-mark">${icon('chart')}</div>
<h2>Importe tes ventes Roblox</h2>
<p>Dépose tes relevés mensuels de japannn ici. Tu peux ajouter plusieurs mois à la fois, même si les périodes se chevauchent.</p>
<button data-act="file" class="rs-primary">${icon('upload')} Choisir mes relevés</button><small>CSV ou ZIP Roblox · 64 Mo par fichier</small></div>
<div class="rs-between"><div><b>Récupérer les dernières ventes</b><p>Une fois l’extension activée, clique sur Actualiser.</p></div><button data-act="settings">Configurer Chrome</button></div>
<div class="rs-between"><div><b>Déjà sur un autre appareil ?</b><p>Fusionne un coffre chiffré ou restaure une sauvegarde.</p></div><button data-act="transfer">Transférer mes ventes</button></div>
<a href="https://create.roblox.com/docs/production/analytics/analytics-dashboard#sales-data" target="_blank" rel="noopener noreferrer">Où trouver mes relevés Roblox ? ↗</a></div>`

const shell = `<div class="rs-wrap">
<div class="rs-between rs-title"><div><div class="rs-row"><h1>Ventes</h1><a href="https://www.roblox.com/communities/138785748/japannn" rel="noopener noreferrer" target="_blank">japannn ↗</a></div>
<p data-key="info">Lecture de l’historique local…</p></div>
<div class="rs-row rs-actions"><button data-act="settings" title="Accès et données" aria-label="Accès et données">${icon('options')}</button>
<button data-act="sync">${icon('refresh')} Actualiser</button>
<button class="rs-primary" data-act="file">${icon('upload')} Importer</button></div></div>
<div class="rs-status" data-key="status" role="status"></div>
<input data-key="files" type="file" multiple hidden accept=".csv,.zip,.rayro">
<input data-key="restore" type="file" hidden accept=".rayro">
<div data-key="empty" hidden>${empty}</div>
<div data-key="content" hidden>
<div class="rs-between">
<div class="rs-tools"><div data-key="presets"></div>
<select data-key="month" aria-label="Mois des ventes"></select>
<input class="rs-date" data-key="from" type="date" aria-label="Du"><span class="rs-muted">–</span>
<input class="rs-date" data-key="to" type="date" aria-label="Au"></div>
<div class="rs-tools"><select class="rs-select" data-key="channel" aria-label="Canal"></select>
<select class="rs-select" data-key="type" aria-label="Type d’article"></select>
<input class="rs-search" type="search" data-key="query" placeholder="Nom, ID, lieu…" aria-label="Rechercher un article">
<button class="rs-clear" data-act="clear">Réinitialiser</button></div></div>
<div class="rs-grid" data-key="summary"></div>
<div class="rs-middle"><div class="rs-panel" data-key="chart"></div><div class="rs-panel" data-key="sources"></div></div>
<section class="rs-panel"><div class="rs-between"><div data-key="tabs"></div><button data-act="csv">${icon('download')} Exporter le CSV</button></div><div data-key="table"></div>
<details><summary>Jours et heures de vente</summary><div data-key="heat"></div></details></section>
<details><summary>Comment lire ces chiffres ?</summary><p>Les revenus correspondent à la colonne Revenue ou au montant Roblox crédité au groupe, y compris les sommes en attente. Le prix brut est affiché uniquement si toutes les ventes indiquent un prix. Les acheteurs sans identifiant sont exclus du compte distinct.</p>
<p>Les périodes rapides se terminent à la dernière vente enregistrée. Clique sur l’identifiant d’un article pour isoler ses ventes, ou recherche son nom, son lieu d’achat ou son ID avec #. Les jours sans ligne peuvent signaler un relevé manquant. Les variations comparent la période sélectionnée à la précédente de même durée uniquement lorsque chaque jour des deux périodes présente au moins une vente importée. Une journée en cours peut être partielle.</p></details>
</div>${settings}</div>`

export async function mount(root) {
  const panel = document.createElement('section')
  panel.className = 'ray-sales'
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = new URL('./style.css',import.meta.url)
  panel.innerHTML = shell
  panel.prepend(style)
  root.replaceChildren(panel)
  const get = key=>panel.querySelector('[data-key="'+key+'"]')
  const action = key=>panel.querySelector('[data-act="'+key+'"]')
  const dialog = panel.querySelector('dialog')
  const worker = new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
  let serial=0, stats, data, preset='30', metric='net', filterEpoch=0, pageEpoch=0, busy=false, closed=false
  let list = {kind:'products',order:'net',desc:true,page:0}
  const pending = new Map()
  function note(message='',error=false,modal=false) {
    const target = get(modal && dialog.open ? 'private-status' : 'status')
    target.textContent = message
    target.classList.toggle('rs-err',error)
  }
  function call(type,input) {
    if (closed) return Promise.reject(Error('Vue fermée.'))
    return new Promise((resolve,reject)=>{
      const id = ++serial
      pending.set(id,{resolve,reject})
      worker.postMessage({id,type,input})
    })
  }
  worker.onmessage = ({data:{value,id,error,progress}})=>{
    if (progress) return note(progress,false,dialog.open)
    const req = pending.get(id)
    pending.delete(id)
    if (error) req?.reject(Error(error))
    else req?.resolve(value)
  }
  worker.onerror = () => {
    for (const req of pending.values()) req.reject(Error('Impossible de charger le moteur de ventes. Recharge la page.'))
    pending.clear()
  }
  const filters = ['from','to','channel','type','query']
  const updatePresets = ()=>get('presets').innerHTML = tabs('days',[['7','7 j'],['30','30 j'],['90','90 j'],['all','Tout']],preset)
  function dates() {
    get('month').value=preset.includes('-') ? preset : ''
    if (preset.includes('-')) {
      const [year,month]=preset.split('-').map(Number)
      get('from').value=preset+'-01'
      get('to').value=date(Math.min(stats.last,Date.UTC(year,month,0)))
    } else if (preset && stats?.count) {
      get('from').value = date(preset==='all' ? stats.first : stats.last-(Number(preset)-1)*day)
      get('to').value = date(stats.last)
    }
    updatePresets()
  }
  async function renderList() {
    const id = ++pageEpoch
    const records = await call('list',list)
    if (id!==pageEpoch) return
    get('tabs').innerHTML = tabs('kind',[['products','Articles'],['places','Lieux'],['recent','Transactions']],list.kind)
    get('table').innerHTML = table(records,list)
  }
  async function query() {
    const id = ++filterEpoch
    if (!stats?.count) return
    const f = Object.fromEntries(filters.map(k=>[k,get(k).value]))
    if (!f.from || !f.to || f.from>f.to) {
      note('Choisis une date de début antérieure ou égale à la date de fin.',true)
      return
    }
    const result = await call('query',f)
    if (id!==filterEpoch) return
    data = result
    get('summary').innerHTML = summary(data)
    get('chart').innerHTML = chart(data,metric)
    get('sources').innerHTML = sources(data)
    get('heat').innerHTML = heat(data.hours)
    list.page = 0
    await renderList()
  }
  async function show(next) {
    stats = next
    if (!stats.count) {
      preset='30'
      get('query').value=''
    }
    get('empty').hidden = !!stats.count
    get('content').hidden = !stats.count
    get('info').textContent = stats.count
      ? fmt(stats.count)+' ventes locales · Dernière vente le '+clock.format(stats.last)+' UTC'
      : 'Historique enregistré dans ce navigateur'
    action('backup').disabled = !stats.count
    get('month').innerHTML=options('Par mois',stats.months,v=>monthLabel.format(Date.parse(v+'-01')))
    for (const key of ['channel','type']) {
      const current = get(key).value
      const vals = stats[key+'s']
      get(key).innerHTML = key==='type' ? options('Tous les types', vals,types) : options('Tous les canaux',vals,channel)
      if (vals.includes(current)) get(key).value = current
    }
    dates()
    await query()
  }
  function reportText(report) {
    return fmt(report.added)+' nouvelles ventes · '+fmt(report.updated)+' enrichies · '+fmt(report.duplicates)+' doublons ignorés'+
      (report.invalid?' · '+fmt(report.invalid)+' lignes invalides':'')+(report.errors.length?' · '+report.errors.join(' · '):'')
  }
  let waitingFile
  async function importFiles(files) {
    if (!files.length) return
    if (files.some(f=>/\.rayro$/i.test(f.name)) && !get('password').value) {
      waitingFile = files
      openSettings(true)
      action('restore').textContent='Déchiffrer et importer'
      note('Saisis la phrase secrète de la sauvegarde, puis clique sur Déchiffrer et importer.',false,true)
      return
    }
    const {stats:next,report} = await call('import',{files,password:get('password').value})
    if (report.errors.length && files.some(f=>/\.rayro$/i.test(f.name))) {
      waitingFile=files
      action('restore').textContent='Déchiffrer et importer'
    } else {
      action('restore').textContent='Importer un fichier .rayro'
      waitingFile=null
    }
    get('password').value=''
    await show(next)
    note(reportText(report),report.errors.length>0,dialog.open)
  }
  const cursorKey = 'rayro-sales-history-v1'
  let stop = false, release, interval, searchTimer
  const pause = ms => new Promise(resolve=>{
    const timeout=setTimeout(resolve,ms)
    release=()=>{clearTimeout(timeout);resolve()}
  })
  async function sync(auto=false,complete=false) {
    if (closed) return
    if (auto && (document.hidden || dialog.open || !get('auto').checked)) return
    stop = false
    const btn = action('sync')
    const original = btn.innerHTML
    btn.textContent='Arrêter'
    btn.dataset.act='stop'
    const history = complete || !stats?.count
    let count=0, pages=0, retries=0, cursor=complete && localStorage.getItem(cursorKey) || '', next = stats
    try {
      note('Connexion à Roblox…')
      const state=await requestExtension('status')
      if (!state?.enabled) throw Error('Clique sur l’extension RayroStudio dans cet onglet pour autoriser Roblox.')
      const seen = new Set()
      do {
        if (closed || stop || (auto && document.hidden)) break
        const batch = await requestExtension('sales',{cursor})
        if (batch.wait) {
          if (batch.limited && ++retries>3) throw Error('Roblox limite les demandes. Réessaie plus tard, les ventes reçues sont conservées.')
          note('Pause Roblox · reprise dans '+Math.ceil(batch.wait/1000)+' s · '+fmt(count)+' ventes ajoutées')
          await pause(Math.min(2147483647,batch.wait))
          continue
        }
        if (!batch.rows?.length) {
          if (history) localStorage.removeItem(cursorKey)
          break
        }
        const result = await call('api',batch.rows)
        next=result.stats
        count+=result.report.added
        pages++
        if (pages===1 || pages%5===0) await show(next)
        note('Lecture des ventes · '+fmt(count)+' ajoutées · page '+pages)
        if (history) {
          if (batch.cursor) localStorage.setItem(cursorKey,batch.cursor)
          else localStorage.removeItem(cursorKey)
        }
        if ((!history && !result.report.added) || !batch.cursor || seen.has(batch.cursor)) break
        cursor=batch.cursor
        seen.add(cursor)
        await pause(2250)
      } while (!stop)
      note((stop?'Arrêt demandé':'Actualisation terminée')+' · '+fmt(count)+' nouvelles ventes · '+new Date().toLocaleTimeString('fr-FR'))
    } finally {
      btn.innerHTML=original
      btn.dataset.act='sync'
      if (!closed && next) {
        action('history').textContent=localStorage.getItem(cursorKey) ? 'Reprendre l’historique' : 'Compléter l’historique'
        await show(next)
      }
    }
  }
  const autoKey = 'rayro-sales-auto-v1'
  function openSettings(transfer) {
    if (!dialog.open) dialog.showModal()
    if (transfer) get('password').focus()
    else dialog.scrollTop=0
  }
  dialog.onclose=()=>{
    waitingFile=null
    get('password').value=''
    action('restore').textContent='Importer un fichier .rayro'
    get('private-status').textContent=''
  }
  async function run(task,lock=false) {
    if (busy && lock) return
    if (lock) {
      busy=true
      panel.querySelectorAll('[data-act="file"],[data-act="backup"],[data-act="exchange"],[data-act="restore"],[data-act="reset"]').forEach(el=>el.disabled=true)
    }
    try { await task() }
    catch (e) { if (!closed) note(e.message,true,dialog.open) }
    finally {
      if (lock) {
        busy=false
        panel.querySelectorAll('[data-act="file"],[data-act="backup"],[data-act="exchange"],[data-act="restore"],[data-act="reset"]').forEach(el=>el.disabled=false)
        action('backup').disabled = !stats?.count
      }
    }
  }
  async function transfer(operation) {
    const password=get('password').value
    get('password').value=''
    if (password.length<12) throw Error('Saisis une phrase secrète de 12 caractères minimum.')
    note('Chiffrement en cours…',false,true)
    if (operation==='backup') {
      save(await call('backup',{password}),'japannn-'+date(Date.now())+'.rayro')
      note('Sauvegarde chiffrée prête.',false,true)
    } else {
      let outcome
      try { outcome=await exchange(call,password) }
      finally { if(!closed) await show(await call('meta')) }
      const {uploaded,added}=outcome
      note((uploaded?'Coffre mis à jour':'Coffre à jour')+' · '+fmt(added)+' ventes reçues.',false,true)
    }
  }
  function resetFilters() {
    preset='30'
    dates()
    for (const k of ['type','channel','query']) get(k).value=''
    return query()
  }
  function highlight(event) {
    if (event.target.closest('.rs-bar')) {
      const hint = panel.querySelector('.rs-hint')
      hint.textContent = event.target.closest('.rs-bar').title
    }
  }
  panel.addEventListener('focusin',highlight)
  panel.addEventListener('pointerover',highlight)
  panel.addEventListener('pointerout',e=>{
    if (e.target.closest('.rs-bar')) {
      const hint=panel.querySelector('.rs-hint')
      hint.textContent=hint.dataset.default
    }
  })
  panel.addEventListener('click',e=>{
    const button=e.target.closest('button')
    if (!button || button.disabled) return
    const {act,days,kind,sort,page,metric:m}=button.dataset
    if (act==='stop') { stop=true;release?.();return }
    if (act==='sync' || act==='history') {
      if (act==='history') dialog.close()
      run(()=>sync(false,act==='history'),true)
      return
    }
    if (act==='settings' || act==='transfer') {openSettings(act==='transfer');return}
    if (act==='close') {dialog.close();return}
    if (act==='file') {get('files').click();return}
    if (act==='restore') {
      if (waitingFile) run(()=>importFiles(waitingFile),true)
      else get('restore').click()
      return
    }
    run(async()=>{
      if (act==='clear') return resetFilters()
      if (button.dataset.filter) {
        get('query').value='#'+button.dataset.filter
        panel.scrollTo({top:0,behavior:'smooth'})
        return query()
      }
      if (act==='backup' || act==='exchange') return transfer(act)
      if (act==='reset' && confirm('Effacer les ventes de ce navigateur ? Le coffre distant sera conservé.')) {
        await show(await call('reset'))
        localStorage.removeItem(cursorKey)
        localStorage.removeItem(autoKey)
        get('auto').checked=false
        dialog.close()
        note('Données locales effacées.')
        return
      }
      if (act==='csv') return save(await call('csv',list),'japannn-'+list.kind+'-'+get('from').value+'-'+get('to').value+'.csv')
      if (days) { preset=days;dates();return query() }
      if (m) { metric=m;get('chart').innerHTML=chart(data,metric);return }
      if (kind) list={kind,order:kind==='recent'?'time':'net',desc:true,page:0}
      if (sort) {list.desc=list.order===sort ? !list.desc : sort!=='name';list.order=sort;list.page=0}
      if (page) list.page+=Number(page)
      if (kind || sort || page) return renderList()
    },['backup','exchange','reset'].includes(act))
  })
  panel.onchange=e=>{
    const {key}=e.target.dataset
    if (key==='auto') {localStorage.setItem(autoKey,String(e.target.checked));return}
    if (key==='files'||key==='restore') {
      const files = Array.from(e.target.files)
      e.target.value=''
      run(()=>importFiles(files),true)
    }
    if (key==='month') {preset=e.target.value || '30';dates();run(query);return}
    if (!filters.includes(key) || key==='query') return
    if (key==='from'||key==='to') {preset='';dates()}
    if (!busy) note()
    run(query)
  }
  get('query').oninput=()=>{
    clearTimeout(searchTimer)
    searchTimer=setTimeout(()=>run(query),180)
  }
  panel.ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}
  panel.ondrop=e=>{e.preventDefault();run(()=>importFiles(Array.from(e.dataTransfer.files)),true)}
  get('auto').checked = localStorage.getItem(autoKey)==='true'
  if(localStorage.getItem(cursorKey)) action('history').textContent='Reprendre l’historique'
  run(async()=>{
    await show(await call('load'))
    if (closed) return
    interval=setInterval(()=>run(()=>sync(true),true),300000)
    if (get('auto').checked) run(()=>sync(true),true)
  })
  return ()=>{
    closed=true;stop=true;release?.()
    clearInterval(interval)
    clearTimeout(searchTimer)
    for (const req of pending.values()) req.reject(Error('Vue fermée.'))
    pending.clear()
    worker.terminate()
    panel.remove()
  }
}
