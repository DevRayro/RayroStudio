import {readMesh} from './mesh.mjs';
import {readModel} from './model-format.mjs';
import {translation,unit} from './transform.mjs';
import {decodeImage} from './image.mjs';
import {fetchAsset,fetchCatalog} from '../catalog-client.js';

const clothing={
  shirt:{type:11,field:'ShirtTemplate',cls:'Shirt'},
  pants:{type:12,field:'PantsTemplate',cls:'Pants'},
  tshirt:{type:2,field:'Graphic',cls:'ShirtGraphic'},
  face:{type:18,field:'Texture',cls:'Decal'}
};
export const womanMeshId='82987757',girlMeshId='48112070';
const bodyParts=['Head','Torso','Left Arm','Right Arm','Left Leg','Right Leg'];
const knownNames=new Set(['FaceCenter','FaceFront','Hair','Hat','BodyBack','BodyFront','Neck',
  'LeftCollar','RightCollar','WaistBack','WaistCenter','WaistFront','LeftShoulder','RightShoulder','LeftGrip','RightGrip','LeftFoot','RightFoot'].map(v=>v+'Attachment'));
function parseId(value) {
  const id=String(value??'').match(/(?:^|rbxassetid:\/\/|[?&]id=|\/catalog\/|\/library\/)([1-9]\d{0,18})(?=$|\D)/i)?.[1];
  if(!id||BigInt(id)>9223372036854775807n) throw Error('Cette ressource Roblox ne contient aucun ID exploitable.');
  return id;
}
export async function asset(value){
  const response=await fetchAsset(parseId(value));
  if(!response.ok)throw Error((await response.json()).error||'Ressource Roblox indisponible.');
  return response.arrayBuffer();
}
async function texture(id){
  return (!id||id==='0')?null:decodeImage(await asset(id));
}
export async function loadClothing(file,slot) {
  if(!Object.hasOwn(clothing,slot))throw Error('Type de vêtement inconnu.');
  return {id:crypto.randomUUID(), slot, name:file.name, typeId:clothing[slot].type,
    price:null,thumbnail:null, image:await decodeImage(file)};
}
async function accessory(items) {
  const acc=items.findIndex(o=>o.className==='Accessory'||o.className==='Hat');
  const isHandle=o=>o.props.Name==='Handle'&&['Part','MeshPart'].includes(o.className);
  let handle=items.findIndex(o=>isHandle(o)&&o.parent===acc);
  if(handle<0)handle=items.findIndex(isHandle);
  if(handle<0) throw Error('Cet objet ne contient pas d’accessoire R6 rigide.');
  const fields=items[handle].props;
  const children=items.filter(o=>o.parent===handle);
  if(children.some(o=>o.className==='WrapLayer')) throw Error('Vêtement 3D superposé non compatible R6.');
  const special=children.find(o=>['SpecialMesh','FileMesh'].includes(o.className))?.props;
  const surface=children.find(o=>o.className==='SurfaceAppearance')?.props;
  const info=special||fields;
  if(!info.MeshId) throw Error('Maillage de l’accessoire absent.');
  const att=children.find(o=>o.className==='Attachment'&&knownNames.has(o.props.Name))?.props;
  const legacy=items[acc]?.props.AttachmentPoint;
  if(!att && (!legacy||children.some(o=>o.className==='Attachment'))) throw Error('Cet objet ne possède pas d’attache R6 compatible.');
  const attachment=att?.CFrame||(att?.Position?translation(...att.Position):legacy);
  if(!attachment) throw Error('Position d’attache de l’accessoire manquante.');
  const [mesh,image]=await Promise.all([asset(info.MeshId).then(readMesh),texture(surface?.ColorMap||info.TextureID)]);
  const size=fields.InitialSize||fields.MeshSize||mesh.hi.map((v,i)=>v-mesh.lo[i]);
  const scale=special?special.Scale||unit:fields.Size?.map((v,i)=>size[i]>1e-5?v/size[i]:1)||unit;
  if(!scale.every(n=>n>0&&n<=250)) throw Error('Échelle de l’accessoire incompatible.');
  return {slot:'accessory',anchor:att?.Name||'HatAttachment',attachment,offset:special?.Offset||[0,0,0],
    mesh,scale,image,tint:image?(special?.VertexColor||unit):(fields.Color||unit)};
}
export async function loadItem(value) {
  const id=parseId(value);
  const meta=await fetchCatalog(id), data=await meta.json();
  if(!meta.ok) throw Error(data.error||'Objet Roblox introuvable.');
  const base={id,name:data.name||id,price:data.price??null,typeId:Number(data.typeId),thumbnail:data.thumbnail??null};
  if(id==='86499666'||id==='48474356')return {...base,slot:'torso',bodyPart:'Torso',
    mesh:await readMesh(await asset(id==='86499666'?womanMeshId:girlMeshId))};
  const items=await readModel(await asset(id));
  if(base.typeId===17) {
    const head=items.find(o=>['SpecialMesh','FileMesh'].includes(o.className))?.props;
    if(head?.MeshId) return {...base,slot:'head',bodyPart:'Head',mesh:await readMesh(await asset(head.MeshId)),scale:head.Scale||unit};
  }
  for (const [slot,{cls,field}] of Object.entries(clothing)) {
    const obj=items.find(o=>o.className===cls && o.props[field]);
    if(obj && !items.some(o=>o.className==='Accessory'||o.className==='Hat')) {
      const image=await texture(obj.props[field]);
      if(!image)throw Error('Texture Roblox absente.');
      return {...base,slot,image};
    }
  }
  const body=items.find(o=>o.className==='CharacterMesh')?.props;
  if(body?.MeshId && bodyParts[body.BodyPart]){
    const bodyPart=bodyParts[body.BodyPart];
    const [mesh,under,over]=await Promise.all([
      asset(body.MeshId).then(readMesh),texture(body.BaseTextureId),texture(body.OverlayTextureId)
    ]);
    return {...base,slot:bodyPart.toLowerCase().replaceAll(' ',''),bodyPart,mesh,under,over};
  }
  return {...base,...await accessory(items)};
}
