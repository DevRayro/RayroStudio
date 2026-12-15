import {geometry} from './rig/mesh.mjs'
import {decodeImage} from './rig/image.mjs'
import {fetchCatalog} from './catalog-client.js'

function storage(value){
 return new Promise((ok,no)=>{
  const req=indexedDB.open('rayro-masks-private',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('library')
  req.onerror=()=>no(req.error)
  req.onsuccess=()=>{
   const db=req.result
   const tx=db.transaction('library',value===undefined?'readonly':'readwrite')
   const shelf=tx.objectStore('library')
   const result=value===undefined?shelf.get('masks'):value===null?shelf.delete('masks'):shelf.put(value,'masks')
   tx.oncomplete=()=>{db.close();ok(result.result)}
   tx.onabort=()=>{db.close();no(tx.error)}
  }
 })
}
export async function readMasks(file){
 if(file===null){await storage(null);return null}
 if(file?.size>128*1024*1024)throw Error('La bibliothèque dépasse 128 Mo.')
 const d=file?JSON.parse(await file.text()):await storage()
 if(!d)return null
 if(d.format!=='rayro/masks/1'||!Array.isArray(d.entries)||d.entries.length>300||
  !Array.isArray(d.vertices)||d.vertices.length>8*100000||!Array.isArray(d.indices)||d.indices.length>600000||
  !Array.isArray(d.attachment)||d.attachment.length!==12||!d.attachment.every(Number.isFinite))throw Error('Fichier de masques incorrect.')
 const mesh=geometry(new Float32Array(d.vertices),new Uint32Array(d.indices))
 const entries=d.entries.filter(e=>/^(?:local-)?\d{1,16}$/.test(e.id)&&typeof e.name==='string'&&typeof e.texture==='string'&&e.texture.length<18e6)
 if(!entries.length||entries.length!==d.entries.length)throw Error('Masque invalide dans cette bibliothèque.')
 if(file)await storage(d)
 const byID=new Map(entries.map(v=>[v.id,v]))
 return {
  entries,has:id=>byID.has(id),
  async wear(id,override){
   const data=byID.get(id)
   if(!data&&!override)throw Error('Masque introuvable.')
   const image=await decodeImage(override||Uint8Array.from(atob(data.texture),v=>v.charCodeAt(0)))
   const name=override?.name||data.name
   const local=!override&&!id.startsWith('local-')
   const meta=local?await fetchCatalog(id).then(r=>r.ok?r.json():null).catch(()=>null):null
   return {id:id||crypto.randomUUID(),name,typeId:42,slot:'accessory',isMask:true,price:meta?.price??null,
    thumbnail:meta?.thumbnail??null,mesh,image,tint:[1,1,1],offset:[0,0,0],scale:[1,1,1],
    anchor:'FaceCenterAttachment',attachment:d.attachment}
  }
 }
}
export function addMask(v,it){
 v.items=v.items.filter(o=>!o.isMask&&o.id!==it.id)
 v.items.push(it)
}
export function ddlcPreset(makeLook){
 const rows=[
  ['Natsuki','BE1AED','#ef91c4','70641893921734'],
  ['Sayori','BDA8C7','#ff9674','93580895365813'],
  ['Yuri','BD62EA','#d87dff','119602416063280'],
  ['Monika','BE16B7','#a2ff6c','114423235261463']
 ]
 return rows.map(([name,code,bg,id],j)=>({id,block:{...makeLook(j),name,code,bg,price:145,torso:'girl',angle:0,duration:8}}))
}
