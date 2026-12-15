import {readMesh} from './mesh.mjs';
import {asset,womanMeshId,girlMeshId} from './items.mjs';
import {decodeImage} from './image.mjs';
import {positionParts,positionItem} from './transform.mjs';
import {createRenderer} from './renderer.mjs';

export {loadClothing,loadItem} from './items.mjs';
export const loadModel=async files=>(await import('./obj.mjs')).loadModel(files);

async function local(key,value) {
  // If storage is unavailable, the open document can still use the rig.
  try {
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('rayro-r6-private',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('bundles');
      req.onerror=reject; req.onblocked=reject;
      req.onsuccess=()=>resolve(req.result);
    });
    try {
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('bundles',value===undefined?'readonly':'readwrite');
        const store=tx.objectStore('bundles');
        const req=value===undefined?store.get(key):store.put(value,key);
        tx.oncomplete=()=>resolve(req.result);tx.onabort=reject;tx.onerror=reject;
      });
    } finally {db.close();}
  } catch {return undefined;}
}
function from64(s) {
  if(typeof s!=='string'||s.length>16e6)throw Error('Ressource R6 invalide.');
  return Uint8Array.from(atob(s),c=>c.charCodeAt(0));
}
async function bundle(file) {
  if(file) {
    if(file.size>24e6) throw Error('Le fichier R6 dépasse 24 Mo.');
    return JSON.parse(await file.text());
  }
  const cached=await local('r6');
  if(cached)return cached;
  try {
    const res=await fetch(new URL('./assets/Rayro-R6.json',import.meta.url));
    if(res.ok) return await res.json();
  } catch { /* No local installation on the web deployment. */ }
  throw Object.assign(Error('Importe le fichier Rayro-R6.json généré depuis Roblox Studio.'),{code:'R6_REQUIRED'});
}
const valid=f=>Array.isArray(f)&&f.length===12&&f.every(n=>Number.isFinite(n)&&Math.abs(n)<1e4);
async function parse(bundle){
  if(bundle?.format!=='rayro/roblox-r6/1'||bundle.parts?.length!==6)throw Error('Utilise le fichier Rayro-R6.json de Roblox Studio.');
  const parts=[];
  for(const name of ['Head','Torso','Left Arm','Left Leg','Right Arm','Right Leg']){
    const p=bundle.parts.find(o=>o.name===name);
    if(!p||!valid(p.frame)||!Object.values(p.attachments).every(valid)) throw Error('Position R6 invalide : '+name);
    parts.push({...p,mesh:await readMesh(from64(p.mesh)),body:true,face:name==='Head'});
  }
  const templates={};
  for(const k of ['shirt','pants','tshirt']) templates[k]=await readMesh(from64(bundle.templates[k]));
  const face=await decodeImage(from64(bundle.face));
  return {parts,anchors:positionParts(parts),templates,face};
}
function skinColor(hex) {
  const v=parseInt(String(hex||'#ffecd8').replace('#',''),16);
  return [(v>>16&255)/255,(v>>8&255)/255,(v&255)/255];
}
export async function createRig(file) {
  const pack=await bundle(file);
  const {parts,anchors,templates,face}=await parse(pack);
  const optional={};
  for(const name of ['woman','girl']){
    const source=pack[name]?from64(pack[name]):await local(name);
    if(source) {
      // A broken optional bundle must not prevent loading the original R6.
      optional[name]=await readMesh(source).catch(()=>null);
    }
  }
  async function loadTorso(name,id) {
    if(optional[name])return;
    const raw=await asset(id);
    optional[name]=await readMesh(raw);
    await local(name,raw);
  }
  if(file)await local('r6',pack);
  const renderer=createRenderer(templates);
  return {
    get hasWoman(){return !!optional.woman;},
    get hasGirl(){return !!optional.girl;},
    loadWoman:()=>loadTorso('woman',womanMeshId),
    loadGirl:()=>loadTorso('girl',girlMeshId),
    draw(ctx,{skin,torso,items=[]},angle,x,y,size){
      const imported=items.find(item=>item.slot==='model');
      if(imported){
        renderer.draw(ctx,imported.parts,[],skinColor(skin),angle,x,y,size);
        return;
      }
      const rig=parts.map(part=>{
        const custom=items.find(o=>o.bodyPart===part.name);
        if(custom) return {...part,mesh:custom.mesh,scale:custom.scale,under:custom.under,over:custom.over,
          image:part.face?items.find(o=>o.slot==='face')?.image||face:null};
        if(part.face) return {...part,image:items.find(o=>o.slot==='face')?.image||face};
        if(part.name==='Torso'&&(torso==='woman'||torso==='girl')){
          if(!optional[torso])throw Error('Télécharge le torse '+(torso==='girl'?'Girl':'Woman')+' avant la lecture.');
          return {...part,mesh:optional[torso]};
        }
        return part;
      });
      for(const item of items) if(item.slot==='accessory')rig.push({...item,frame:positionItem(item,anchors)});
      renderer.draw(ctx,rig,items,skinColor(skin),angle,x,y,size);
    },
    dispose(){renderer.dispose();face.close();}
  };
}
