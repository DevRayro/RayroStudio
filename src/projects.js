export async function projects(){
 const db=await new Promise((ok,no)=>{
  const req=indexedDB.open('rayro-video-studio',1)
  req.onupgradeneeded=()=>{
   for(const name of ['projects','names'])req.result.createObjectStore(name,{keyPath:'id'})
  }
  req.onsuccess=()=>ok(req.result)
  req.onerror=()=>no(req.error)
 })
 function run(write,cb){
  return new Promise((ok,no)=>{
   const tx=db.transaction(['projects','names'],write?'readwrite':'readonly')
   const res=cb(tx.objectStore('projects'),tx.objectStore('names'))
   tx.oncomplete=()=>ok(res?.result)
   tx.onabort=()=>no(tx.error)
   tx.onerror=()=>no(tx.error)
  })
 }
 return {
  list:()=>run(false,(_,names)=>names.getAll()).then(a=>a.sort((x,y)=>y.date-x.date)),
  get:id=>run(false,docs=>docs.get(id)),
  save:p=>run(true,(docs,names)=>{
   docs.put(p)
   names.put({id:p.id,name:p.name,date:Date.now(),count:p.looks.length})
  }),
  remove:id=>run(true,(docs,names)=>{docs.delete(id);names.delete(id)}),
  close:()=>db.close()
 }
}
