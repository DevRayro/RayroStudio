/** Roblox FileMesh. Keep interleaved position, normal, uv and the first LOD only. */
const utf = new TextDecoder();
const MAX = 450000;
const bad = () => { throw new Error('Données du maillage Roblox invalides ou trop volumineuses.'); };
function check(n) { if (!Number.isSafeInteger(n) || n < 1 || n > MAX) bad(); return n; }
export function geometry(vertices, indices) {
  check(vertices.length/8); check(indices.length/3);
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for(let i=0;i<vertices.length;i++) {
    if(!Number.isFinite(vertices[i]) || Math.abs(vertices[i])>1e6) bad();
    const k=i%8;
    if(k<3){ lo[k]=Math.min(lo[k],vertices[i]); hi[k]=Math.max(hi[k],vertices[i]); }
  }
  for(const a of indices) if(a>=vertices.length/8 || a<0) bad();
  return {vertices, indices, lo, hi};
}
function ascii(source,version) {
  const count=check(Number(source.split('\n',2)[1]))*3;
  check(count);
  const vertices=new Float32Array(count*8),indices=new Uint32Array(count);
  let i=0;
  for (const match of source.matchAll(/\[([^\]]+)\]/g)) {
    if (i>=count*3) bad();
    const t=match[1].split(',').map(Number), idx=Math.floor(i/3)*8;
    if(t.length<3) bad();
    if(i%3===0) vertices.set(t.slice(0,3).map(v=>version==='1.00'?v/2:v),idx);
    if(i%3===1) vertices.set(t.slice(0,3),idx+3);
    if(i%3===2) vertices.set([t[0],1-t[1]],idx+6);
    i++;
  }
  if(i!==count*3) bad();
  for(let j=0;j<count;j++)indices[j]=j;
  return geometry(vertices, indices);
}
let modulePromise;
async function decodeDraco(view,first) {
  const lib=await (modulePromise ??= import('./vendor/draco.mjs').then(async ({default: init})=>{
    const response=await fetch(new URL('./vendor/draco_decoder.wasm',import.meta.url));
    if(!response.ok) throw Error('Décodeur Draco indisponible.');
    return init({wasmBinary:await response.arrayBuffer()});
  }));
  const decoder=new lib.Decoder(), mesh=new lib.Mesh(), buffer=new lib.DecoderBuffer();
  const temp=new lib.DracoFloat32Array(), face=new lib.DracoInt32Array();
  try{
    buffer.Init(view,view.byteLength);
    const status=decoder.DecodeBufferToMesh(buffer,mesh);
    if(!status.ok()) throw Error('Maillage Draco illisible.');
    const n=check(mesh.num_points()), f=check(Math.min(first||Infinity,mesh.num_faces()));
    const vertices=new Float32Array(n*8),indices=new Uint32Array(f*3);
    // Roblox encodes normals as GENERIC, so use the stream IDs instead of Draco attribute types.
    for(const [id,components,dst] of [[0,3,0],[1,3,3],[2,2,6]]){
      const att=decoder.GetAttributeByUniqueId(mesh,id);
      if(!att.ptr || att.num_components()!==components) bad();
      if(!decoder.GetAttributeFloatForAllPoints(mesh,att,temp)) bad();
      for(let i=0;i<n;i++)for(let j=0;j<components;j++)vertices[8*i+dst+j]=temp.GetValue(i*components+j);
    }
    for(let i=0;i<f;i++) {
      decoder.GetFaceFromMesh(mesh,i,face);
      indices.set([face.GetValue(0),face.GetValue(1),face.GetValue(2)],3*i);
    }
    return geometry(vertices,indices);
  } finally { for(const p of [temp,face,mesh,buffer,decoder]) lib.destroy(p); }
}
export async function readMesh(bytes) {
  const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(data.length<18 || data.length>25e6) bad();
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const u32=offset=>view.getUint32(offset,true),u16=offset=>view.getUint16(offset,true);
  const prefix=utf.decode(data.subarray(0,16)), h=prefix.indexOf('\n')+1;
  if(!h || !prefix.startsWith('version ')) throw Error('Fichier reçu non reconnu comme maillage Roblox.');
  const version=prefix.slice(8,h).trim(), major=Number(version[0]);
  if(major===1) return ascii(utf.decode(data),version);
  let n,count,vertexBytes,vertexStart,faceStart,first=0;
  if(major===2||major===3) {
    vertexStart=h+u16(h);vertexBytes=data[h+2];
    n=check(u32(h+(major===2?4:8)));count=check(u32(h+(major===2?8:12)));
    faceStart=vertexStart+n*vertexBytes;
    if (major===3 && u16(h+6)>1) first=u32(faceStart+count*12+4);
  } else if(major===4||major===5) {
    n=check(u32(h+4));count=check(u32(h+8));vertexStart=h+u16(h);vertexBytes=40;
    faceStart=vertexStart+n*(vertexBytes+(u16(h+14)?8:0));
    if(u16(h+12)>1) first=u32(faceStart+count*12+4);
  } else if(major===6||major===7){
    let core;
    for(let i=h;i+16<=data.length;) {
      const type=utf.decode(data.subarray(i,i+8)).replaceAll('\0','');
      const v=u32(i+8),length=u32(i+12),offset=i+16;
      if(offset+length>data.length) bad();
      if(type==='COREMESH') core={offset,v,length};
      if(type==='LODS'&&length>=15&&u32(offset+3)>1) first=u32(offset+11);
      i=offset+length;
    }
    if(!core) bad();
    const p=core.offset;
    if(core.v===2) {
      const bytes=u32(p);
      if(bytes>core.length-4 || utf.decode(data.subarray(p+4,p+9))!=='DRACO') bad();
      return decodeDraco(new Int8Array(data.buffer,data.byteOffset+p+4,bytes),first);
    }
    n=check(u32(p));vertexStart=p+4;vertexBytes=40;
    count=check(u32(vertexStart+n*vertexBytes));faceStart=vertexStart+n*vertexBytes+4;
  } else throw Error('Version de maillage Roblox non prise en charge : '+version);
  if(vertexBytes<32||faceStart+count*12>data.length||first>count)bad();
  const vertices=new Float32Array(n*8),indices=new Uint32Array((first||count)*3);
  for(let i=0;i<n;i++) for(let c=0;c<8;c++) vertices[i*8+c]=view.getFloat32(vertexStart+i*vertexBytes+c*4,true);
  for(let i=0;i<indices.length;i++) indices[i]=u32(faceStart+i*4);
  return geometry(vertices,indices);
}
