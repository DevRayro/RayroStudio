import {$,$$,icon,esc,download,modal,notify,extensions} from './ui.js'
import {createRig,loadItem,loadClothing,loadModel} from './rig/index.js'
import {fetchOutfit} from './catalog-client.js'
import {exportVideo} from './export.js'
import {readMasks,addMask,ddlcPreset} from './masks.js'
import {projects} from './projects.js'
import {project,look,timeline,createCompositor,findClip,bound,palette,parseIds,equip,totalPrice} from './composition.js'

const btn=(a,ic,title,cls='ic')=>`<button data-do="${a}" class="${cls}" aria-label="${title}" title="${title}">${icon(ic)}</button>`
const digit=n=>String(Math.floor(n)).padStart(2,'0')
const timecode=s=>digit(s/60)+':'+digit(s%60)+'.'+Math.floor(s*10+1e-5)%10
const files=(key,label,accept,multiple=false,ic='upload')=>`<label class="btn file">${icon(ic)}<span>${esc(label)}</span><input type="file" data-file="${key}" ${multiple?'multiple':''} accept="${accept}" hidden></label>`
const text=(key,title,val,max=35,ph='')=>`<label class="stack">${title}<input type="text" data-p="${key}" value="${esc(val)}" maxlength="${max}" placeholder="${ph}"></label>`
const range=(key,title,val,min,max,step,suffix='')=>`<label class="stack slider"><span class="row">${title}<output>${val}${suffix}</output></span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-p="${key}" data-suffix="${suffix}"></label>`
const colors=(key,title,v,options)=>`<div class="stack"><div class="row"><label for="${key}hex">${title}</label>
<div class="picker"><input type="color" aria-label="${title}" data-p="${key}" value="${v}"><input type="text" id="${key}hex" data-hex="${key}" value="${v.toUpperCase()}" maxlength="7" spellcheck="false"></div></div>
<div class="swatches">${options.map(c=>`<button class="swatch" aria-label="${c}" data-color="${c}" data-key="${key}" style="background:${c}" aria-pressed="${v===c}"></button>`).join('')}</div></div>`
const toggle=(key,title,checked)=>`<label class="row togg"><b>${title}</b><input type="checkbox" data-p="${key}" ${checked?'checked':''}></label>`
const options=(key,title,val,values)=>`<label class="stack">${title}<select data-p="${key}">${Object.entries(values).map(([v,n])=>`<option value="${v}" ${v===String(val)?'selected':''}>${n}</option>`).join('')}</select></label>`
const slots={shirt:'Chemise',pants:'Pantalon',tshirt:'T-shirt',face:'Visage',model:'Modèle 3D',accessory:'Accessoire',torso:'Torse',head:'Tête',leftarm:'Bras gauche',rightarm:'Bras droit',leftleg:'Jambe gauche',rightleg:'Jambe droite'}
const skinPalette=['#fff2e4','#ffdfc8','#f1c19d','#cc9169','#a76a46','#744634','#452d27']
const error=e=>notify(e.message||'Action impossible.',7500)
export async function mount(root){
 let db,p,rig,masks,paint,seq,i=0,t=0,playing=false,manual=true,tab='look',saving,anim,base,audioURL,muted=false,busy=false,closed=false,exporting
 const audio=new Audio()
 try{masks=await readMasks()}catch(e){error(e)}
 audio.loop=true
 try{
  db=await projects()
  const [last]=await db.list()
  if(last)p=await db.get(last.id)
 }catch{notify('Stockage local inaccessible. Ce projet ne pourra pas être conservé.')}
 p??=project()
 const b=()=>p.looks[i]
 root.innerHTML=`<div class="projectbar">
  <div class="pname">${btn('projects','folder','Mes projets')}<input maxlength="55" id="name" aria-label="Nom de la vidéo" placeholder="Nom de la vidéo" value="${esc(p.name)}">${icon('edit',14)}<span class="save"></span></div>
  <div class="actions"><span id="quality"></span><button class="primary" data-do="export">${icon('download')}Exporter</button></div>
 </div>
 <div class="workspace">
  <aside class="looks"><div class="row section-heading"><h2>Tenues <span id="count"></span></h2>${btn('add','plus','Ajouter une tenue')}</div>
  <div id="looks"></div>
  <button class="outline" data-do="add">${icon('plus')}Ajouter une tenue</button>
  <div class="listfoot"><button data-do="montage">${icon('film')}Montage et musique ${icon('next',14)}</button></div>
  </aside>
  <section class="center">
   <div id="stage"><div class="format">${icon('phone',15)} 9:16</div>
    <div class="screen"><canvas width="540" height="960" id="screen" aria-label="Aperçu de la vidéo"></canvas>
     <div class="loadrig" hidden><div>${icon('box',33)}<b>Mannequin R6</b><span>Charge les pièces de Roblox Studio sur cet appareil.</span>
       ${files('rig','Charger le R6','.json')}<button data-do="righelp">Depuis Roblox Studio</button></div></div>
    </div>
   </div>
   <div class="transport"><div>${btn('back','back','Revenir au début')}${btn('play','play','Lecture','ic play')}</div>
   <span id="time"></span><input aria-label="Position de lecture" type="range" id="seek" min="0" step="0.01">${btn('sound','sound','Couper le son')}</div>
   <div class="timeline"><div id="track"></div><button id="music" data-do="audio"></button></div>
  </section>
  <aside class="settings">
   <div class="tabs">${[['look','Tenue','shirt'],['items','Objets','box'],['edit','Montage','film']].map(([k,name,ic])=>`<button data-tab="${k}">${icon(ic,16)}${name}</button>`).join('')}</div>
   <div id="config"></div>
  </aside>
 </div>`
 const canvas=$('#screen'),seek=$('#seek'),config=$('#config')
 const updateStatus=msg=>{$('.save',root).textContent=msg}
 async function save(){
  clearTimeout(saving)
  if(!db)return
  try{await db.save(p);if(!closed)updateStatus('Enregistré ici')}catch{if(!closed)updateStatus('Échec de sauvegarde')}
 }
 function changed(){
  if(!db)return
  updateStatus('Enregistrement…')
  clearTimeout(saving)
  saving=setTimeout(save,480)
 }
 function sound(){
  if(audioURL)URL.revokeObjectURL(audioURL)
  audioURL=p.song?URL.createObjectURL(p.song):null
  if(audioURL)audio.src=audioURL
  else audio.removeAttribute('src')
 }
 async function torsoMesh(type){
   if(!rig)throw Error('Charge d’abord le R6.')
   if(type==='woman')await rig.loadWoman()
   if(type==='girl')await rig.loadGirl()
 }
 async function ensureMeshes(){
  if(!rig)return
  for(const type of new Set(p.looks.map(v=>v.torso))){
   try{await torsoMesh(type)}
   catch(e){for(const v of p.looks)if(v.torso===type)v.torso='classic';error(e)}
  }
 }
 async function startRig(file){
  try{
   const next=await createRig(file)
   rig?.dispose();rig=next
   await ensureMeshes()
   $('.loadrig',root).hidden=true
  }catch(e){if(!rig)$('.loadrig',root).hidden=false;if(e.code!=='R6_REQUIRED')error(e)}
  paint=createCompositor(rig)
 }
 function update(){
  seek.max=seq.total;seek.value=t
  $('#time').innerHTML=`<b>${timecode(t)}</b><span> / ${timecode(seq.total)}</span>`
  $('#cursor').style.left=(t/seq.total*100)+'%'
  const n=findClip(seq,t)
  const clips=$$('[data-clip]',root)
  clips.forEach((v,j)=>v.classList.toggle('now',n===j))
  $$('#looks [data-select]',root).forEach((el,j)=>el.classList.toggle('reading',seq.clips[n].i===j))
  if(audioURL)audio.volume=muted?0:p.volume*(p.fade?bound(Math.min(t,seq.total-t)/p.fade):1)
  paint(canvas,p,seq,t,manual)
 }
 function track(){
  seq=timeline(p)
  t=bound(t,0,seq.total)
  $('#track').innerHTML=seq.clips.map((clip,n)=>`<button data-clip="${n}" style="flex:${clip.seconds};--color:${clip.kind==='look'?p.looks[clip.i].bg:'#86838c'}"><span>${clip.kind==='look'?esc(p.looks[clip.i].name):clip.kind==='intro'?'Intro':'Fin'}</span></button>`).join('')+'<i id="cursor"></i>'
  $('#music').innerHTML=icon('music',14)+'<span>'+esc(p.song?.name||'Ajouter une musique')+'</span>'
  $('#music').classList.toggle('has',!!p.song)
  $('#quality').textContent=p.width+' × '+p.width*16/9+'　·　'+p.fps+' i/s'
 }
 function thumbnail(j){
  const el=$('[data-thumb="'+j+'"]')
  if(!el)return
  const v=p.looks[j]
  el.style.background=v.bg
  const ctx=el.getContext('2d')
  ctx.clearRect(0,0,el.width,el.height)
  if(rig)rig.draw(ctx,v,v.angle*Math.PI/180,el.width/2,el.height*.52,el.height*.86)
 }
 function list(){
  $('#count').textContent=p.looks.length
  $('#looks').innerHTML=p.looks.map((v,j)=>`<div class="tile ${i===j?'selected':''}" data-select="${j}" draggable="true">
   <button class="thumbtext" data-go="${j}"><canvas data-thumb="${j}" width="104" height="134"></canvas><span>
    <strong>${esc(v.name||'Tenue '+digit(j+1))}</strong><small>${esc(v.code||'Sans code')}</small><small>${v.duration} s</small></span></button>
   <span class="order">${digit(j+1)}</span></div>`).join('')
  for(let j=0;j<p.looks.length;j++)thumbnail(j)
 }
 function maskPanel(){
  const choice=masks?.entries.map((o,j)=>'<option value="'+j+'">'+esc(o.name)+' · '+Number(o.pixels)+' px</option>').join('')
  return '<div class="group"><h3>Masques japannn</h3>'+(masks?
   '<div class="row"><select id="mask" aria-label="Masque du groupe">'+choice+'</select>'+btn('wear','plus','Équiper le masque')+'</div>'+
   files('maskPNG','Appliquer une texture au masque','image/png,image/jpeg',false,'image')+
   '<button data-do="ddlc">'+icon('film')+'Créer le projet DDLC</button><small>Quatre blocs avec codes, fonds, prix et masques du groupe. Ajoute les cheveux et les vêtements dans chaque tenue.</small>':'')+
   '<div class="row media">'+files('masks',masks?'Changer la bibliothèque':'Importer les masques','.rayromasks',false,'folder')+(masks?btn('forgetMasks','trash','Retirer la bibliothèque'):'')+'</div>'+
   '<small>Les textures restent sur cet appareil. La résolution indiquée est celle du fichier local.</small></div>'
 }
 async function maskAction(act,el){
  if(busy)return
  stop()
  const current=b()
  try{
   if(act==='forgetMasks'){
    if(confirm('Retirer les masques de la bibliothèque de ce navigateur ? Les projets conserveront leurs tenues.')){masks=await readMasks(null);editor()}
    return
   }
   busy=true
   el.disabled=true
   if(act==='wear'){
    const entry=masks.entries[+$('#mask').value]
    addMask(current,await masks.wear(entry.id))
    if(!closed)select(i,true)
   }else{
    await torsoMesh('girl')
    const rows=ddlcPreset(look)
    if(!rows.every(r=>masks.has(r.id)))throw Error('Les quatre masques DDLC sont nécessaires dans cette bibliothèque.')
    el.textContent='Préparation des quatre tenues…'
    const looks=await Promise.all(rows.map(async ({id,block})=>{addMask(block,await masks.wear(id));return block}))
    if(closed)return
    await save()
    p={...project(),name:'DDLC · Tenues',looks}
    $('#name').value=p.name
    sound()
    tab='look'
    select(0,true)
    notify('Projet DDLC créé. Complète les vêtements et les cheveux dans Objets.')
   }
  }catch(e){error(e)}
  finally{busy=false;if(!closed)editor()}
 }
 function editor(){
  $$('[data-tab]',root).forEach(el=>el.classList.toggle('active',el.dataset.tab===tab))
  const v=b(),model=v.items.find(o=>o.slot==='model')
  const media=(key,label,acc,ic)=>`<div class="row media">${files(key,p[key]?.name||(p[key]&&p[key+'Name'])||label,acc,false,ic)}${p[key]?btn('clear-'+key,'trash','Retirer'):''}</div>`
  if(tab==='look')config.innerHTML=`<div class="group">
   <div class="row"><input aria-label="Nom de la tenue" data-p="name" class="lookname" maxlength="32" value="${esc(v.name)}" placeholder="Tenue">
    <div class="mini">${btn('up','up','Déplacer avant')}${btn('down','down','Déplacer après')}${btn('copy','copy','Dupliquer')}${btn('remove','trash','Supprimer')}</div>
   </div>
   <div class="two">${text('code','Code',v.code,16,'Code CAC')}<label class="stack">Prix en Robux<input data-p="price" type="number" min="0" max="99999999" placeholder="${totalPrice({...v,price:''})??'Auto'}" value="${esc(v.price)}"></label></div>
   ${toggle('showPrice','Afficher le prix',v.showPrice)}
   </div><div class="group">${colors('bg','Fond',v.bg,palette)}
   ${model?'<small>Le modèle OBJ contient déjà la tenue et la peau.</small>':`<div class="stack">Torse R6<div class="seg"><button data-torso="classic" aria-pressed="${v.torso==='classic'}">Classique</button><button aria-pressed="${v.torso==='girl'}" data-torso="girl" title="Taille cintrée, comme dans DDLC">Girl · cintré</button><button data-torso="woman" aria-pressed="${v.torso==='woman'}">Woman</button></div></div>${colors('skin','Peau',v.skin,skinPalette)}`}</div>
   <div class="group"><h3>Animation</h3>${range('duration','Durée',v.duration,1,25,.5,' s')}${range('speed','Tours par tenue',v.speed,-3,3,.25,' ×')}${range('angle','Angle initial',v.angle,-180,180,1,'°')}${range('zoom','Échelle',v.zoom,.6,1.15,.01,' ×')}</div>`
  if(tab==='items')config.innerHTML=`<div class="group"><h3>Catalogue Roblox</h3>
   <form id="catalog"><textarea rows="3" maxlength="4096" aria-label="Lien ou ID Roblox" placeholder="Colle un lien ou des ID Roblox"></textarea>
   <button class="primary" ${busy?'disabled':''}>${icon('plus')}Ajouter à la tenue</button></form>
   <small>Objets, profils et tenues Roblox. Sépare plusieurs ID par des espaces.</small><div class="feedback" role="status"></div>
   </div>${maskPanel()}<div class="group"><div class="row"><h3>Équipés</h3><span>${v.items.length}</span></div>
   ${v.items.map((it,n)=>`<div class="worn">${it.thumbnail&&/^https:\/\/[^/]+\.rbxcdn\.com\//i.test(it.thumbnail)?`<img src="${esc(it.thumbnail)}" alt="">`:icon('box',25)}<div><b>${esc(it.name)}</b><small>${slots[it.slot]||'Objet'} ${it.price!=null?'· '+Number(it.price)+' R$':''}</small></div>${btn('drop-'+n,'close','Retirer')}</div>`).join('')||'<small>Aucun objet sur cette tenue.</small>'}
   ${model?'<small>Le modèle OBJ remplace le rig équipé pour cette tenue.</small>':''}</div>
   <div class="group"><h3>Fichiers locaux</h3><div class="two">${['shirt','pants','tshirt','face'].map(slot=>files(slot,slots[slot],'image/png,image/jpeg',false,'image')).join('')}</div>
   ${files('model','Importer un modèle OBJ','.obj,.mtl,.jpg,.jpeg,.png,.webp',true,'box')}<small>Sélectionne ensemble le modèle exporté de Studio, son MTL et ses textures.</small>
   <button data-do="righelp">${icon('cycle')}Changer le R6</button></div>`
  if(tab==='edit')config.innerHTML=`<div class="group">${toggle('intro','Introduction · 2,4 s',p.intro)}
   ${p.intro?media('logo','Logo de l’anime','image/*','image')+text('headline','Titre',p.headline,24):''}
   ${options('transition','Transition',p.transition,{cross:'Fondu enchaîné',flash:'Flash blanc',cut:'Coupe franche'})}
   ${range('visualFade','Fondu de l’image',p.visualFade,0,2,.01,' s')}</div>
   <div class="group" id="audiopanel"><h3>Musique</h3>${media('song','Audio ou vidéo','audio/*,video/*','music')}
   ${range('volume','Volume',p.volume,0,1,.01)}${range('fade','Fondu sonore',p.fade,0,4,.05,' s')}
   <label class="stack">Départ du morceau en secondes<input data-p="offset" type="number" value="${p.offset}" min="0" max="86400" step=".1"></label></div>
   <div class="group">${toggle('outro','Écran de fin · 3 s',p.outro)}
   ${p.outro?media('card','Capture du groupe','image/*','image')+text('cta','Invitation',p.cta,28):''}</div>`
  if(tab==='look'){
   $('[data-do=up]',config).disabled=!i
   $('[data-do=down]',config).disabled=i===p.looks.length-1
   $('[data-do=remove]',config).disabled=p.looks.length===1
  }
  if(tab==='items')$('#catalog').onsubmit=importIds
 }
 function select(n,saveIt=false){
  stop()
  i=bound(n,0,p.looks.length-1)
  track()
  t=seq.clips.find(x=>x.kind==='look'&&x.i===i).start
  manual=true
  list();editor();update()
  if(saveIt)changed()
 }
 function timelineSeek(time){
  stop()
  t=bound(time,0,seq.total)
  manual=false
  const n=seq.clips[findClip(seq,t)].i
  if(i!==n){i=n;list();editor()}
  update()
 }
 function stop(){
  playing=false;audio.pause();cancelAnimationFrame(anim)
  const play=$('[data-do=play]',root)
  play.innerHTML=icon('play')
  play.setAttribute('aria-label','Lecture')
 }
 function tick(){
  if(!playing)return
  t=Math.min(seq.total,(performance.now()-base)/1000)
  update()
  if(t>=seq.total)stop()
  else anim=requestAnimationFrame(tick)
 }
 function play(){
  if(playing){stop();return}
  if(!rig)return showRig()
  if(t>=seq.total-.03||manual&&i===0)t=0
  manual=false
  if(audioURL){
   audio.currentTime=Number.isFinite(audio.duration)?(t+p.offset)%audio.duration:t+p.offset
   audio.play().catch(()=>{if(playing)notify('Audio illisible. Essaie un MP3 ou WAV.')})
  }
  base=performance.now()-t*1000;playing=true
  const play=$('[data-do=play]',root);play.innerHTML=icon('pause');play.setAttribute('aria-label','Pause')
  tick()
 }
 function feedback(message){
  if($('.feedback',root))$('.feedback',root).textContent=message
  else notify(message)
 }
 async function importIds(e){
  e.preventDefault()
  if(busy)return
  const v=b(),entry=$('textarea',e.target).value.trim()
  const failures=[]
  let count=0
  stop()
  try{
   busy=true
   $('button',e.target).disabled=true
   let data=parseIds(entry)
   feedback('Lecture du catalogue…')
   if(data.kind)data=await fetchOutfit(data.kind,data.id)
   if(data.torso&&data.torso!=='classic'){
    try{await torsoMesh(data.torso)}
    catch(er){failures.push('Torse '+data.torso+' · '+er.message);data.torso=null}
   }
   for(const [k,id] of data.ids.entries()){
    if(closed||!p.looks.includes(v))return
    feedback('Objet '+(k+1)+' sur '+data.ids.length+'…')
    try{
     if(id==='48474356'||id==='86499666'){
      const type=id==='48474356'?'girl':'woman'
      await torsoMesh(type)
      v.items=v.items.filter(o=>o.slot!=='torso')
      v.torso=type
      count++
      continue
     }
     if(masks?.has(id)){
      addMask(v,await masks.wear(id));count++
      continue
     }
     const cached=p.looks.flatMap(o=>o.items).find(o=>o.id===id)
     const item=cached??await loadItem(id)
     equip(v,item);count++
    }catch(er){failures.push(id+' · '+er.message)}
   }
   if(data.skin&&/^#[a-f\d]{6}$/i.test(data.skin))v.skin=data.skin
   if(data.torso)v.torso=data.torso
   if(data.name)v.name=data.name.slice(0,32)
   if(data.skipped)failures.push(String(data.skipped)+' objet(s) non compatible(s) R6.')
  }catch(er){failures.push(er.message)}
  finally{
   busy=false
   if(!closed){
    if(v===b()&&tab==='items'){editor();if(!count)$('#catalog textarea').value=entry}
    track();list();update();changed()
    feedback([count+' objet(s) ajouté(s).',...failures.slice(0,3)].join('\n'))
   }
  }
 }
 function showRig(){
  const d=modal('Mannequin Roblox R6',`<p>Le fichier généré depuis ton installation de Roblox Studio reste dans ce navigateur.</p>
  ${files('rig','Choisir Rayro-R6.json','.json','', 'box')}
  <p>Tu peux aussi choisir le dossier <b>content</b> de Studio. Sur Mac, utilise ⌘⇧G dans le sélecteur et colle ce chemin.</p>
  <code>/Applications/RobloxStudio.app/Contents/Resources/content</code>
  <label class="btn">${icon('folder')}Choisir le dossier<input hidden type="file" webkitdirectory multiple data-file="dir"></label>
  <p>Les objets protégés peuvent nécessiter le relais Chrome.</p>${extensions}`)
  d.onchange=e=>{if(e.target.files?.length){d.close();handleFiles(e.target)}}
  d.addEventListener('close',()=>{d.onchange=null},{once:true})
 }
 async function handleFiles(el){
  const files=[...el.files],f=files[0],slot=el.dataset.file,v=b()
  el.value=''
  if(!f)return
  stop()
  try{
   if(slot==='masks'){
    masks=await readMasks(f)
    notify(masks.entries.length+' masques disponibles sur cet appareil.')
    editor()
    return
   }else if(slot==='maskPNG'){
    addMask(v,await masks.wear(null,f))
   }else if(slot==='rig'||slot==='dir'){
    await startRig(slot==='rig'?f:await (await import('./rig/directory.js')).fromDirectory(files))
    if(rig)notify('R6 de Roblox Studio chargé.')
   }else if(slot==='song'){
    if(f.size>150e6)throw Error('Choisis une piste de moins de 150 Mo.')
    p.song=f;p.offset=0;sound()
   }else if(['logo','card'].includes(slot)){
    if(f.size>20e6)throw Error('Image de 20 Mo maximum.')
    const img=await createImageBitmap(f)
    if(img.width*img.height>25000000)throw Error('Réduis la taille de l’image.')
    // ImageBitmap does not persist custom properties across structured clones.
    p[slot]=img
    p[slot+'Name']=f.name
   }else equip(v,slot==='model'?await loadModel(files):await loadClothing(f,slot))
   select(i,true)
   if(slot==='logo'&&p.intro)timelineSeek(1.3)
   if(slot==='card'&&p.outro)timelineSeek(seq.total-1.6)
  }catch(er){error(er)}
 }
 async function library(){
  stop()
  if(!db)return notify('Stockage local indisponible.')
  await save()
  const names=await db.list()
  const d=modal('Vidéos sur cet appareil',`<button class="primary" data-new>${icon('plus')}Nouveau projet</button>${names.map(entry=>`<div class="row"><button class="proj" data-open="${entry.id}">${icon('film')}<span>${esc(entry.name||'Sans titre')}<small>${entry.count} tenue(s) · ${new Date(entry.date).toLocaleDateString('fr-FR')}</small></span></button>${p.id!==entry.id?btn(entry.id,'trash','Supprimer ce projet'):''}</div>`).join('')}`)
  const click=async e=>{
   const el=e.target.closest('button')
   if(!el)return
   if(el.dataset.do){
    if(!confirm('Supprimer définitivement cette vidéo de cet appareil ?'))return
    await db.remove(el.dataset.do)
    el.parentElement.remove()
   }else if(el.hasAttribute('data-new')||el.dataset.open){
    p=el.dataset.open?await db.get(el.dataset.open):project()
    $('#name').value=p.name
    sound()
    tab='look'
    await ensureMeshes()
    d.close();select(0,true)
   }
  }
  $('.dbody',d).onclick=click
 }
 function exportDialog(){
  if(!rig)return showRig()
  if(busy)return notify('Attends la fin du chargement des objets.')
  stop()
  const d=modal('Exporter la vidéo',`<p>${esc(p.name)} · ${timecode(seq.total)} · 9:16</p>
  <div class="two">${options('width','Définition',p.width,{1080:'1080 × 1920',720:'720 × 1280'})}${options('fps','Fréquence',p.fps,{60:'60 i/s',30:'30 i/s',24:'24 i/s'})}</div>
  <p>Le rendu utilise cet appareil. Garde cet onglet ouvert pour le son et le mode temps réel.</p>
  <button id="render" class="primary">${icon('download')}Créer la vidéo</button>`)
  $('#render').onclick=async()=>{
   p.fps=Number($('[data-p=fps]',d).value);p.width=Number($('[data-p=width]',d).value)
   track();changed()
   const dest=document.createElement('canvas')
   dest.width=p.width;dest.height=p.width*16/9
   const abort=exporting=new AbortController()
   d.addEventListener('close',()=>abort.abort(),{once:true})
   $('.dbody',d).innerHTML='<p id="encoding">Préparation du rendu…</p><progress value="0" max="1"></progress><button id="cancel">Annuler</button>'
   $('#cancel',d).onclick=()=>d.close()
   try{
    const out=await exportVideo({canvas:dest,seconds:seq.total,draw:s=>paint(dest,p,seq,s),fps:p.fps,music:p.song,volume:p.volume,offset:p.offset,fade:p.fade,signal:abort.signal,progress:(f,m)=>{
     if(!abort.signal.aborted){
      $('progress',d).value=f
      $('#encoding',d).textContent=(m==='mp4'?'Encodage MP4':'Capture en temps réel')+' · '+Math.round(f*100)+' %'
     }
    }})
    if(abort.signal.aborted)return
    const name=(p.name||'RayroStudio').replace(/[^\p{L}\d _-]/gu,'_')+'.'+out.extension
    const href=URL.createObjectURL(out.blob)
    d.addEventListener('close',()=>URL.revokeObjectURL(href),{once:true})
    $('.dbody',d).innerHTML=`<video controls playsinline src="${href}"></video><a class="btn primary" href="${href}" download="${esc(name)}">${icon('download')}Télécharger le ${out.extension.toUpperCase()} · ${(out.blob.size/1e6).toFixed(1)} Mo</a>`
   }catch(e){if(!abort.signal.aborted){d.close();error(e)}}finally{exporting=null}
  }
 }
 function move(from,to){
  if(from===to||to<0||to>=p.looks.length)return
  p.looks.splice(to,0,...p.looks.splice(from,1))
  select(to,true)
 }
 let drag=null
 root.ondragstart=e=>{const el=e.target.closest('[data-select]');if(el){drag=+el.dataset.select;e.dataTransfer.setData('text/plain',String(drag))}}
 root.ondragover=e=>{if(drag!==null)e.preventDefault()}
 root.ondrop=e=>{e.preventDefault();const el=e.target.closest('[data-select]');if(el&&drag!==null)move(drag,+el.dataset.select);drag=null}
 root.ondragend=()=>{drag=null}
 root.onclick=async e=>{
  const el=e.target.closest('button')
  if(!el)return
  const {do:act,tab:panel,go,clip,torso,color,key}=el.dataset
  if(panel||act==='montage'||act==='audio'){
   tab=panel||'edit'
   editor();config.scrollTop=0
   if(act==='audio')$('#audiopanel').scrollIntoView({block:'nearest'})
   return
  }
  if(go!=null)return select(+go)
  if(clip!=null)return timelineSeek(seq.clips[+clip].start)
  if(torso){
   if(torso!=='classic'){
    if(!rig)return showRig()
    const label=el.textContent;el.textContent='Chargement…'
    try{await torsoMesh(torso)}catch(er){el.textContent=label;feedback(er.message);return}
   }
   b().items=b().items.filter(it=>it.slot!=='torso')
   b().torso=torso
   return select(i,true)
  }
  if(color){b()[key]=color;return select(i,true)}
  if(!act)return
  switch(act){
   case 'ddlc':case 'wear':case 'forgetMasks':return maskAction(act,el)
   case 'back':return timelineSeek(0)
   case 'play':return play()
   case 'sound':muted=!muted;el.innerHTML=icon(muted?'mute':'sound');el.title=muted?'Activer le son':'Couper le son';el.setAttribute('aria-label',el.title);return update()
   case 'projects':if(busy)return notify('Import en cours.');return library()
   case 'export':return exportDialog()
   case 'righelp':return showRig()
   case 'up':return move(i,i-1)
   case 'down':return move(i,i+1)
   case 'add':case 'copy':{
    const v=look(p.looks.length)
    if(act==='copy')Object.assign(v,{...b(),id:v.id,items:[...b().items],name:b().name.slice(0,25)+' copie'})
    else{v.skin=b().skin;v.torso=b().torso;v.duration=b().duration;v.speed=b().speed}
    const at=act==='add'?p.looks.length:i+1
    p.looks.splice(at,0,v)
    tab='look';select(at,true)
    $('[data-select="'+at+'"]').scrollIntoView({block:'nearest',inline:'nearest'})
    return
   }
   case 'remove':if(p.looks.length>1&&confirm('Supprimer cette tenue du montage ?')){p.looks.splice(i,1);select(i,true)}return
  }
  if(act.startsWith('drop-'))b().items.splice(+act.slice(5),1)
  if(act.startsWith('clear-')){p[act.slice(6)]=null;sound()}
  select(i,true)
 }
 root.oninput=e=>{
  const input=e.target,{p:k,hex}=input.dataset
  if(input===seek)return timelineSeek(+seek.value)
  if(input.id==='name'){p.name=input.value;return changed()}
  if(!k&&!hex)return
  stop()
  if(hex){
   if(!/^#?[0-9a-f]{6}$/i.test(input.value))return
   b()[hex]='#'+input.value.replace('#','').toLowerCase()
   $('[data-p="'+hex+'"]').value=b()[hex]
  }else{
   const target=tab==='edit'?p:b()
   let val=input.value
   if(input.type==='range'||input.type==='number'){
    if(k!=='price'||val!=='')val=bound(Number(val),Number(input.min),Number(input.max))
    if(k==='price'&&val!=='')val=Math.round(val)
    if(input.type==='range')$('output',input.parentElement).textContent=val+input.dataset.suffix
   }else if(input.type==='checkbox')val=input.checked
   if(input.type==='color')$('#'+k+'hex').value=val.toUpperCase()
   target[k]=k==='code'?val.toUpperCase():val
  }
  const key=k||hex
  if(['skin','bg'].includes(key))for(const sw of $$('[data-key="'+key+'"]',root))sw.setAttribute('aria-pressed',String(sw.dataset.color===b()[key]))
  if(['name','code','duration'].includes(k))list()
  else if(tab==='look')thumbnail(i)
  track()
  if(tab==='look'){manual=true;t=seq.clips.find(x=>x.kind==='look'&&x.i===i).start}
  if(['intro','headline'].includes(k)&&p.intro){t=1.3;manual=false}
  if(['outro','cta'].includes(k)&&p.outro){t=seq.total-1.6;manual=false}
  update();changed()
  if(input.type==='checkbox')editor()
 }
 root.onchange=e=>{
  const input=e.target
  if(input.dataset.file)handleFiles(input)
  if(input.dataset.hex)input.value=b()[input.dataset.hex].toUpperCase()
  if(input.type==='number')input.value=(tab==='edit'?p:b())[input.dataset.p]
 }
 let anchor
 canvas.onpointerdown=e=>{
  if(!rig||playing)return
  anchor={x:e.clientX,angle:b().angle}
  canvas.setPointerCapture(e.pointerId)
 }
 canvas.onpointermove=e=>{
  if(!anchor)return
  b().angle=Math.round(((anchor.angle+(e.clientX-anchor.x)*.85+180)%360+360)%360-180)
  manual=true;t=seq.clips.find(x=>x.kind==='look'&&x.i===i).start
  update()
 }
 canvas.onlostpointercapture=()=>{anchor=null;thumbnail(i);editor();changed()}
 function keys(e){
  if(e.code==='Space'&&!e.repeat&&!e.target.closest('button,textarea,select,input,dialog')&&!$('#modal').open){e.preventDefault();play()}
 }
 sound()
 await startRig()
 select(0)
 document.addEventListener('keydown',keys)
 window.addEventListener('pagehide',save)
 return async()=>{
  closed=true;stop();exporting?.abort()
  document.removeEventListener('keydown',keys)
  window.removeEventListener('pagehide',save)
  for(const key of ['onclick','oninput','onchange','ondragstart','ondragover','ondrop','ondragend'])root[key]=null
  await save();db?.close()
  if(audioURL)URL.revokeObjectURL(audioURL)
  rig?.dispose()
 }
}
