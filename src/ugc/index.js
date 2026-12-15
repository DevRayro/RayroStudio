import { DEFAULT_GROUP, MAX_PNG, parseJob, pngInfo, packageJob, localTime, timeValue, scheduleLabel, fileBase, calendarEvent } from './model.mjs'
import { connect, shared, api } from './storage.mjs'

const paths = {
  upload:'M12 16V3m-5 5 5-5 5 5M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6',
  download:'M12 3v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  plus:'M12 5v14M5 12h14', refresh:'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-15-3M4 13a8 8 0 0 0 15 3',
  cube:'M12 2 2.8 7v10l9.2 5 9.2-5V7L12 2m0 20V12m-9-5 9 5 9-5M7.5 4.5l9 5',
  image:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M3 16l4-4 4 4 5-6 5 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18',
  edit:'M16 4l4 4m-2-6 4 4L8 20l-5 1 1-5z', trash:'M3 6h18m-14 0-1 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  cloud:'M7 18H6a5 5 0 0 1-.2-10 6.5 6.5 0 0 1 12.5 1.5A4.3 4.3 0 0 1 18 18h-1m-5 3V10m-4 4 4-4 4 4',
  copy:'M5 15H3V3h12v2M8 8h13v13H8z',
  arrow:'M9 6l6 6-6 6'
}
const icon = name => `<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
const escape = s => String(s).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const formatTime = new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const pluginURL = new URL('./RayroUGC.lua',import.meta.url)
function linkPrefix() {
  if (location.origin === 'https://studio.rayro.moe') return 'R-'
  if (['http://127.0.0.1:4173','http://localhost:4173'].includes(location.origin)) return 'L-'
  return ''
}
function download(blob,filename) {
  const link = document.createElement('a')
  link.download = filename
  link.href = URL.createObjectURL(blob)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href),30000)
}
async function loadPNG(file) {
  if (!file || file.size > MAX_PNG) throw Error('Sélectionne un PNG de 5 Mo maximum.')
  const dimensions = pngInfo(new Uint8Array(await file.arrayBuffer()))
  const png = await new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(new Blob([file],{type:'image/png'}))
  })
  await decodePNG({ ...dimensions, png })
  return { ...dimensions, png }
}
async function decodePNG(job) {
  const image = new Image()
  image.src = job.png
  await image.decode()
  if (image.naturalWidth !== job.width || image.naturalHeight !== job.height) throw Error('Vérifie les dimensions du PNG.')
  const canvas = document.createElement('canvas')
  canvas.width = job.width
  canvas.height = job.height
  const ctx = canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0)
  return ctx.getImageData(0,0,job.width,job.height).data
}
async function pngBlob(job) {
  const blob = await (await fetch(job.png)).blob()
  const {width,height} = pngInfo(new Uint8Array(await blob.arrayBuffer()))
  if (width !== job.width || height !== job.height) throw Error('Texture incorrecte.')
  return blob
}

function page() {
  return `<section class="rr-ugc" aria-label="Accessoires UGC">
    <div class="u-content">
      <div class="u-top">
        <div><h1>Atelier UGC</h1><p>Prépare tes masques pour la place UGC dans Roblox Studio.</p></div>
        <a class="u-btn" download="RayroUGC.lua" href="${pluginURL.href}">${icon('download')} Plugin Studio</a>
      </div>
      <details class="u-guide">
        <summary>${icon('cube')} <span>Installer le plugin et vérifier la miniature</span> ${icon('arrow')}</summary>
        <ol>
          <li>Télécharge le plugin et place le fichier <strong>RayroUGC.lua</strong> dans le dossier local Plugins de Studio. Relance Studio. Tu peux aussi coller son contenu dans un Script de ServerStorage et choisir <strong>Save as Local Plugin</strong>, puis retirer ce script temporaire.</li>
          <li>Ajoute une texture à ta file. Dans la place UGC, ouvre <strong>Plugins → Masques</strong> puis importe son fichier <strong>.rayro</strong>. Si ta session privée est connectée, tu peux aussi générer un <strong>Code Studio</strong> et le coller dans le plugin.</li>
          <li>Le plugin propose le masque le plus à droite (+Z) avec la nouvelle caméra, hors du dossier old. En l’absence de masque indépendant, il duplique le visage de RIG et détache uniquement la copie. Si besoin, sélectionne un autre masque récent. Vérifie le groupe, puis confirme. Le plugin conserve le mesh et la miniature. Avec un PNG, il envoie l’image au groupe. Avec un ID Image, il la réutilise.</li>
          <li>Vérifie la copie sélectionnée et sa miniature dans <strong>Save to Roblox → Avatar Asset</strong>. Confirme le groupe et les frais sur Roblox, puis la vente après modération depuis le <a href="https://create.roblox.com/dashboard/creations" target="_blank" rel="noopener noreferrer">Creator Hub</a>.</li>
        </ol>
        <p>Si la création d’images est indisponible dans Studio, vérifie l’option CreateAssetAsync dans les fonctions bêta ou indique un ID Image existant. Une programmation nécessite de garder Studio ouvert en mode édition. Le plugin attend une préparation à la fois.</p>
      </details>
      <dialog class="u-transfer">
        <h2>Code Studio</h2>
        <p>Dans la place UGC, colle ce code dans le plugin Masques. Vérifie la texture et le groupe avant de confirmer.</p>
        <input aria-label="Code temporaire à copier" type="text" readonly autocomplete="off" spellcheck="false">
        <small></small>
        <div class="u-line">
          <button type="button" class="u-btn" data-close>Fermer</button>
          <button type="button" class="u-btn u-primary" data-copy>${icon('copy')} Copier le code</button>
        </div>
      </dialog>
      <div role="status" class="u-notice" hidden></div>
      <div class="u-columns">
        <form class="u-panel u-compose">
          <div class="u-line"><h2>Nouvel accessoire</h2><button class="u-link" type="button" data-action="reset" hidden>Annuler</button></div>
          <div class="u-toggle" aria-label="Source de la texture">
            <button type="button" data-mode="png" aria-pressed="true">Fichier PNG</button>
            <button type="button" data-mode="id" aria-pressed="false">ID Roblox</button>
          </div>
          <input type="file" accept=".png,image/png" hidden>
          <button type="button" class="u-drop" aria-label="Choisir la texture PNG"></button>
          <label class="u-image-id" hidden>ID de l’image
            <input name="textureId" inputmode="numeric" pattern="[1-9][0-9]{0,15}" placeholder="Ex. 123456789" autocomplete="off">
            <small>Utilise l’ID Image associé à la texture, différent de celui du décalque.</small>
          </label>
          <label>Nom du masque<input name="title" maxlength="50" placeholder="Nom de l’accessoire" required></label>
          <div class="u-pair">
            <label>ID du groupe<input name="groupId" inputmode="numeric" value="${DEFAULT_GROUP}" pattern="[1-9][0-9]{0,15}" required></label>
            <label>Prix en Robux<input name="price" type="number" step="1" min="1" max="999999999" placeholder="Facultatif"></label>
          </div>
          <label>Description<textarea name="description" rows="2" placeholder="Description à copier dans Roblox" maxlength="1000"></textarea></label>
          <label>Préparation dans Studio<input type="datetime-local" name="date" max="9999-12-31T23:59"></label>
          <small class="u-hint">Laisse la date vide pour préparer le masque dès l’import. Pour une date future, confirme la tâche dans le plugin et laisse Studio ouvert. La vente reste manuelle.</small>
          <button type="submit" class="u-btn u-primary">${icon('plus')} Ajouter à la file</button>
        </form>
        <section class="u-panel u-queue">
          <div class="u-line">
            <h2>File de préparation <span class="u-count">0</span></h2>
            <button type="button" class="u-btn u-icon" data-action="refresh" title="Actualiser" aria-label="Actualiser la file">${icon('refresh')}</button>
          </div>
          <div class="u-scope">
            <select aria-label="Emplacement des brouillons">
              <option value="local">Sur cet appareil</option><option value="remote" hidden>File privée en ligne</option>
            </select>
            <select aria-label="Filtrer par date">
              <option value="">Tous les masques</option><option>Prêt</option><option>Prévu</option>
            </select>
          </div>
          <p class="u-storage"></p>
          <div class="u-list" aria-live="polite"></div>
        </section>
      </div>
    </div>
  </section>`
}

const action = (id,name,glyph,large=false) => `<button type="button" class="u-btn ${large ? '' : 'u-icon'}" title="${name}" aria-label="${name}" data-action="${id}">${icon(glyph)}${large ? ' '+name : ''}</button>`
function card(job, remote, session, operation) {
  const status = scheduleLabel(job)
  const date = job.scheduledAt ? formatTime.format(job.scheduledAt) : 'À l’import'
  const asset = job.textureId ? 'Image '+job.textureId : job.width+' × '+job.height
  const cloud = (operation || (session.authenticated && session.uploads)) && !job.textureId
  return `<article data-job="${job.id}">
    <div class="u-row">
      <div class="u-thumb">${job.png ? `<img alt="" src="${job.png}">` : icon('image')}</div>
      <div class="u-data"><h3>${escape(job.name)}</h3>
        <p>${asset}${job.price ? ' · '+job.price.toLocaleString('fr-FR')+' R$' : ''}</p>
        <small>${icon('time')} ${date} · Groupe ${job.groupId}</small>
      </div>
      <span class="u-badge ${status === 'Prêt' ? 'u-ready' : ''}">${status}</span>
    </div>
    ${operation && !job.textureId ? '<p class="u-pending">Envoi à vérifier sur cet appareil avant de poursuivre.</p>' : ''}
    <div class="u-actions">
      ${session.authenticated && session.queue && linkPrefix() ? action('link','Code Studio','cube',true) : ''}
      ${action('export','Fichier .rayro','download',true)}
      ${action('edit','Modifier','edit')}
      ${job.description ? action('copy','Copier la description','copy') : ''}
      ${job.scheduledAt ? action('calendar','Rappel calendrier','calendar') : ''}
      ${job.png ? action('png','Télécharger le PNG','image') : ''}
      ${remote ? action('transfer','Copier sur cet appareil','copy') : (session.authenticated && session.queue ? action('transfer','Copier en ligne','cloud',true) : '')}
      ${cloud ? action('upload',operation ? 'Vérifier l’envoi' : 'Envoyer l’image à Roblox','upload',true) : ''}
      ${action('remove','Supprimer','trash')}
    </div>
  </article>`
}

export async function mount(root) {
  if (!document.getElementById('rr-ugc-style')) {
    const link = document.createElement('link')
    link.id = 'rr-ugc-style'
    link.rel = 'stylesheet'
    link.href = new URL('./style.css',import.meta.url).href
    document.head.append(link)
  }
  root.innerHTML = page()
  const box = root.querySelector('.rr-ugc')
  const $ = sel => box.querySelector(sel)
  const form = $('form'), field = form.elements, drop = $('.u-drop'), file = $('[type=file]')
  const scope = $('.u-scope select'), filter = $('.u-scope select:last-child')
  const notice = $('.u-notice')
  let session = {}, remote = false, store, jobs = [], pending = new Map(), active = null
  let mode = 'png', texture = null, loading = false, disposed = false, volatile = false
  let serial = 0, running = false, expiration
  const transfer = $('.u-transfer'), code = $('.u-transfer input')
  transfer.onclose = () => { clearTimeout(expiration); code.value = '' }
  $('[data-close]').onclick = () => transfer.close()
  code.onclick = () => code.select()
  $('[data-copy]').onclick = async () => {
    code.select()
    try { await navigator.clipboard.writeText(code.value); $('[data-copy]').textContent = 'Code copié' }
    catch { $('[data-copy]').textContent = 'Copie le texte sélectionné' }
  }
  async function sendToStudio(job) {
    const prefix = linkPrefix()
    if (!prefix) throw Error('Utilise le fichier .rayro sur cet hébergement.')
    if (!confirm('Créer une copie de « '+job.name+' » pendant dix minutes pour le plugin ? Toute personne disposant du code pourra lire ce masque.')) return
    const pixels = job.textureId ? null : await decodePNG(job)
    const result = await api('/api/ugc/transfer',{method:'POST',body:packageJob(job,pixels)})
    if (disposed) return
    if (!/^[a-f0-9]{32}$/.test(result.code) || !Number.isSafeInteger(result.expires)) throw Error('Transfert non confirmé.')
    code.value = prefix+result.code.match(/.{8}/g).join('-')
    $('[data-copy]').innerHTML = icon('copy')+' Copier le code'
    $('.u-transfer small').textContent = 'Code privé valable dix minutes. '+(prefix === 'L-' ? 'Le serveur local doit rester ouvert sur le même Mac.' : 'Autorise le plugin à joindre studio.rayro.moe si Studio te le demande.')
    transfer.showModal()
    code.select()
    expiration = setTimeout(() => transfer.close(),600000)
  }
  const target = () => remote ? shared : store
  function notify(s, error = false) {
    if (disposed) return
    notice.hidden = !s
    notice.textContent = s
    notice.classList.toggle('u-error',error)
    if (s && notice.getBoundingClientRect().top < 60) notice.scrollIntoView({block:'nearest'})
  }
  function preview() {
    drop.classList.toggle('u-full', Boolean(texture))
    drop.innerHTML = texture ?
      `<img src="${texture.png}" alt="Aperçu de la texture"><span>Changer · ${texture.width} × ${texture.height}</span>` :
      `<span class="u-upload">${icon('upload')}</span><strong>Dépose ta texture ici</strong><small>ou choisis un PNG · 1 024 × 1 024 px max.</small>`
  }
  function setMode(value) {
    mode = value
    for (const b of box.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(b.dataset.mode === mode))
    $('.u-image-id').hidden = mode !== 'id'
    field.textureId.disabled = mode !== 'id'
    field.textureId.required = mode === 'id'
    drop.hidden = mode !== 'png'
  }
  function edit(job) {
    ++serial
    loading = false
    active = job || null
    form.reset()
    texture = job?.png ? { png:job.png, width:job.width, height:job.height } : null
    field.title.value = job?.name || ''
    field.price.value = job?.price || ''
    field.groupId.value = job?.groupId || DEFAULT_GROUP
    field.description.value = job?.description || ''
    field.textureId.value = job?.textureId || ''
    field.date.value = localTime(job?.scheduledAt)
    setMode(job?.textureId ? 'id':'png')
    preview()
    $('form h2').textContent = job ? 'Modifier le masque' : 'Nouvel accessoire'
    $('[data-action=reset]').hidden = !job
    $('[type=submit]').innerHTML = job ? 'Enregistrer' : icon('plus')+' Ajouter à la file'
    if (job) { form.scrollIntoView({block:'nearest'}); field.title.focus() }
  }
  async function pick(f) {
    if (!f || running) return
    const n = ++serial
    loading = true
    try {
      const t = await loadPNG(f)
      if (n !== serial) return
      texture = t
      if (!field.title.value.trim()) field.title.value = f.name.replace(/\.png$/i,'').replace(/_/g,' ').slice(0,50)
      preview()
      notify('')
    } catch (e) { if (n === serial) notify(e.message,true) }
    finally { if (n === serial) loading = false }
  }
  function render() {
    const visible = jobs.filter(j => !filter.value || scheduleLabel(j) === filter.value)
    $('.u-count').textContent = visible.length
    $('.u-storage').textContent = remote ? 'Les brouillons de cette file sont accessibles sur tes appareils connectés.' :
      volatile ? 'Stockage temporaire. Exporte tes fichiers avant de quitter cette page.' :
      session.authenticated && session.queue ? 'Stockage local. Copie les masques de ton choix dans la file privée en ligne.' : 'Les brouillons restent dans ce navigateur.'
    $('.u-list').innerHTML = visible.length ? visible.map(j => card(j,remote,session,pending.get(j.id))).join('') :
      `<div class="u-empty"><div>${icon('cube')}</div><h3>${jobs.length ? 'Aucun résultat' : 'Ta file est vide'}</h3>
      <p>${jobs.length ? 'Change le filtre de date.' : 'Ajoute une texture pour créer ton premier fichier Studio avec le nom, le prix et la date de préparation.'}</p></div>`
  }
  async function refresh(nextRemote=remote) {
    const data = await (nextRemote ? shared : store).list()
    const operations = await Promise.all(data.map(async j => [j.id, await store.operation(j.id)]))
    pending = new Map(operations)
    remote = nextRemote
    jobs = data.sort((a,b) => a.scheduledAt-b.scheduledAt || b.createdAt-a.createdAt)
    scope.value = remote ? 'remote':'local'
    render()
  }
  async function updateSession() {
    session = await api('/api/session').catch(() => ({}))
    scope.options[1].hidden = !(session.authenticated && session.queue)
    scope.disabled = scope.options[1].hidden
    if (!session.authenticated || !session.queue) {
      if (remote) { edit(); await refresh(false) }
    }
    render()
  }
  async function guarded(fn) {
    if (running || disposed) return
    running = true
    box.setAttribute('aria-busy','true')
    $('.u-columns').inert = true
    try { notify(''); await fn() }
    catch (e) { notify(e.name === 'QuotaExceededError' ? 'Stockage plein. Libère de la place dans ce navigateur.' : e.message, true) }
    finally {
      running = false
      if (disposed) store.close()
      $('.u-columns').inert = false
      scope.value = remote ? 'remote':'local'
      box.removeAttribute('aria-busy')
    }
  }
  async function submit() {
    if (loading) throw Error('Décodage de la texture en cours.')
    if (mode === 'png' && !texture) throw Error('Sélectionne un PNG ou saisis un ID Image.')
    const textureId = mode === 'id' ? field.textureId.value.trim() : ''
    const selected = mode === 'png' || (active && textureId === active.textureId) ? texture : null
    const job = parseJob({
      id:active?.id || crypto.randomUUID(), createdAt:active?.createdAt || Date.now(),
      scheduledAt:timeValue(field.date.value), name:field.title.value.trim(),
      price:field.price.value ? Number(field.price.value) : null,
      description:field.description.value.trim(), groupId:field.groupId.value.trim(),
      textureId, ...(selected || {png:'',width:0,height:0})
    })
    if (remote && !active && jobs.length >= 40) throw Error('La file privée contient déjà 40 masques.')
    if (active && pending.get(job.id)) throw Error('Vérifie l’envoi de l’image avant de modifier ce masque.')
    await target().put(job)
    edit()
    filter.value = ''
    await refresh()
    if (matchMedia('(max-width: 850px)').matches) $('.u-queue').scrollIntoView({block:'start'})
    else notify(remote ? 'Brouillon enregistré dans la file privée.' : volatile ? 'Brouillon temporaire. Exporte-le avant de quitter.' : 'Brouillon enregistré sur cet appareil.')
  }
  async function upload(job) {
    // Une même création peut avoir une copie locale et une copie privée.
    // Ne jamais appliquer le résultat d'une requête à une texture modifiée.
    const stamp = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(job.groupId+'|'+job.png)))).join('.')
    let info = await store.operation(job.id)
    if (info && info.stamp !== stamp) throw Error('Cette opération concerne une autre version du masque. Termine-la dans la file d’origine.')
    const save = data => store.saveOperation(job.id,{...data,stamp})
    if (!info) {
      if (!confirm('Envoyer la texture « '+job.name+' » au groupe '+job.groupId+' sur Roblox ? Seule une image sera créée.')) return
      const body = new FormData()
      body.set('file',await pngBlob(job),'texture.png')
      body.set('groupId',job.groupId)
      body.set('name',job.name)
      notify('Envoi de la texture à Roblox…')
      await save({uncertain:true})
      try {
        info = await api('/api/ugc/texture',{method:'POST',body})
        await save(info)
      } catch (e) {
        if (e.status >= 400 && e.status < 500) await store.clearOperation(job.id)
        throw e
      }
    }
    if (info.uncertain) {
      if (confirm('Réponse incertaine. Vérifie d’abord ton inventaire Roblox pour éviter un doublon. Effacer l’alerte et reprendre la main ?')) await store.clearOperation(job.id)
      return
    }
    for (let i=0; info.operation && i < 7; ++i) {
      notify('Roblox traite la texture…')
      await new Promise(resolve => setTimeout(resolve,Math.min(7000,1250*(i+1))))
      if (disposed) return
      try {
        info = await api('/api/ugc/texture/'+encodeURIComponent(info.operation))
        await save(info)
      } catch (e) {
        if ([404,422].includes(e.status)) await store.clearOperation(job.id)
        throw e
      }
    }
    if (!info.textureId) return notify('Traitement en cours. Utilise « Vérifier l’envoi » pour reprendre.')
    await target().put(parseJob({...job,textureId:info.textureId}))
    await store.clearOperation(job.id)
    if (active?.id === job.id) edit()
    notify('Image '+info.textureId+' créée. Télécharge de nouveau le fichier .rayro pour utiliser cet ID. Vérifie la modération chez Roblox.')
  }
  async function act(type, job) {
    if (type === 'refresh') { await updateSession(); return refresh() }
    if (type === 'reset') return edit()
    if (!job) return
    if (type === 'edit') {
      if (pending.get(job.id)) throw Error('Vérifie l’envoi de l’image avant de modifier ce masque.')
      return edit(job)
    }
    if (type === 'remove') {
      if (pending.get(job.id)) throw Error('Vérifie l’envoi avant de supprimer ce brouillon.')
      if (!confirm('Supprimer ce brouillon '+(remote ? 'de la file privée' : 'sur cet appareil')+' ? Les tâches déjà importées dans Studio et les images Roblox sont conservées.')) return
      await target().remove(job.id)
      if (active?.id === job.id) edit()
      return refresh()
    }
    if (type === 'upload') {
      try { await upload(job) }
      finally { if (!disposed) await refresh() }
      return
    }
    if (type === 'copy') {
      await navigator.clipboard.writeText(job.description)
      return notify('Description copiée.')
    }
    if (pending.get(job.id)) throw Error('Vérifie l’envoi de l’image avant de poursuivre.')
    if (type === 'transfer') {
      const destination = remote ? store : shared
      const existing = (await destination.list()).some(j => j.id === job.id)
      if (existing && !confirm('Remplacer la copie existante à destination ?')) return
      await destination.put(job)
      return notify(remote ? 'Copie enregistrée sur cet appareil.' : 'Copie enregistrée dans la file privée en ligne.')
    }
    if (type === 'link') return sendToStudio(job)
    if (type === 'export') {
      const pixels = job.textureId ? null : await decodePNG(job)
      download(packageJob(job,pixels),fileBase(job)+'.rayro')
      return notify('Ouvre le fichier .rayro dans le plugin Masques de la place UGC. Vérifie le modèle avant de confirmer.')
    }
    if (type === 'calendar') download(new Blob([calendarEvent(job)],{type:'text/calendar;charset=utf-8'}),fileBase(job)+'.ics')
    if (type === 'png') download(await pngBlob(job),fileBase(job)+'.png')
  }
  edit()
  try { store = await connect(); await refresh() }
  catch {
    volatile = true
    const local = new Map(), operations = new Map()
    store = { list:()=>[...local.values()], put:j=>local.set(j.id,j), remove:id=>local.delete(id), operation:id=>operations.get(id),
      saveOperation:(id,info)=>operations.set(id,info), clearOperation:id=>operations.delete(id), close(){} }
    notify('Le stockage local est bloqué. Exporte tes fichiers avant de quitter cette page.',true)
    render()
  }
  void updateSession()
  drop.onclick = () => file.click()
  file.onchange = () => { pick(file.files[0]); file.value = '' }
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('u-over') }
  drop.ondragleave = () => drop.classList.remove('u-over')
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('u-over'); pick(e.dataTransfer.files[0]) }
  form.onsubmit = e => { e.preventDefault(); guarded(submit) }
  box.onclick = e => {
    const b = e.target.closest('button')
    if (b?.dataset.mode) setMode(b.dataset.mode)
    if (b?.dataset.action) {
      const job = jobs.find(j => j.id === b.closest('[data-job]')?.dataset.job)
      guarded(() => act(b.dataset.action,job))
    }
  }
  filter.onchange = render
  scope.onchange = () => guarded(async () => {
    if (active && !confirm('Abandonner les modifications en cours ?')) return
    await refresh(scope.value === 'remote')
    if (active) edit()
  })
  const timer = setInterval(() => {
    if (!running && jobs.some(j => j.scheduledAt && Math.abs(j.scheduledAt-Date.now()) < 65000)) render()
  },30000)
  return () => { disposed = true; clearInterval(timer); clearTimeout(expiration); transfer.close(); if (!running) store.close() }
}
