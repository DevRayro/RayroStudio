// Anonymous reads of public Roblox catalog entries and visual resources only.
async function rayroCatalog(request,env){
  const u=new URL(request.url),path=u.pathname.replace(/^\/tiktok/,'');
  if(!path.startsWith('/rbx/'))return null;
  const reply=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':status===200?'private, max-age=300':'no-store'}});
  const get=url=>fetch(url,{credentials:'omit',signal:AbortSignal.timeout(10500)});
  if(request.method!=='GET')return reply({error:'GET uniquement.'},405);
  const rig='https://devforum.roblox.com/uploads/short-url/hY5o0ha6qQCmhHIsrpqiSt0zjNy.fbx';
  const info=async id=>{
    let res=await get('https://catalog.roblox.com/v1/catalog/items/'+id+'/details?itemType=Asset');
    if(!res.ok)res=await get('https://economy.roblox.com/v2/assets/'+id+'/details');
    if(!res.ok)throw Error('Fiche Roblox indisponible ('+res.status+').');
    let x=await res.json(),type=Number(x.assetType||x.AssetTypeId),price=x.price??x.PriceInRobux;
    if(price==null){
      try{let alt=await get('https://economy.roblox.com/v2/assets/'+id+'/details');if(alt.ok)price=(await alt.json()).PriceInRobux}catch{}
    }
    if(!type)throw Error('Type introuvable pour cet objet.');
    return {id:Number(id),name:String(x.name||x.Name||'Objet '+id).slice(0,120),type,price:Number.isFinite(price)?price:null}
  };
  const proxy=async(res,kind)=>{
    if(!res.ok)return reply({error:'Ressource indisponible ('+res.status+').'},res.status);
    let bytes=await res.arrayBuffer();if(bytes.byteLength>22000000)return reply({error:'Objet trop volumineux.'},413);
    return new Response(bytes,{headers:{'content-type':kind,'x-content-type-options':'nosniff','cache-control':'private, max-age=86400'}})
  };
  try{
    if(path==='/rbx/rig')return await proxy(await get(rig),'application/octet-stream');
    const asset=async(id)=>get('https://assetdelivery.roblox.com/v1/asset/?id='+id);
    let visual=path.match(/^\/rbx\/asset\/([1-9]\d{0,15})$/);
    if(visual)return await proxy(await asset(visual[1]),'application/octet-stream');
    let m=path.match(/^\/rbx\/item\/([1-9]\d{0,15})$/);
    if(m)return reply(await info(m[1]));
    return reply({error:'Route inconnue.'},404)
  }catch(e){return reply({error:e.message},502)}
}

export default {async fetch(request,env){
  const result=await rayroCatalog(request,env);
  if(result)return result;
  const url=new URL(request.url);
  if(url.pathname==='/'||url.pathname==='/tiktok/'){url.pathname='/RayroVideo';return env.ASSETS.fetch(new Request(url,request))}
  return env.ASSETS.fetch(request)
}}
