import {readModel} from './model-format.mjs';

// Both browser and CLI importers use an allowlist. Other files in the chosen
// installation folder are never opened, uploaded or added to the bundle.
const target=['Head','Torso','Right Arm','Left Arm','Right Leg','Left Leg'];
const meshPath=name=>'avatar/'+(name==='Head'?'heads/head':'meshes/'+name.toLowerCase().replaceAll(' ',''))+'.mesh';
const templates={shirt:'ShirtTemplate',pants:'PantsTemplate',tshirt:'TShirt'};
const modelPath='models/Thumbnails/Mannequins/R6.';
const facePath='textures/face.png';
const templatePath=type=>'avatar/compositing/Composit'+type+'.mesh';
const filesNeeded=[modelPath+'rbxmx',modelPath+'rbxm',facePath,...target.map(meshPath),...Object.values(templates).map(templatePath)];
function to64(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=16384) s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(s);
}
export async function makeBundle(read){
  let raw;
  try {raw=await read(modelPath+'rbxm');}catch{raw=await read(modelPath+'rbxmx');}
  const model=await readModel(raw);
  const data64=async name=>to64(new Uint8Array(await read(name)));
  const out={format:'rayro/roblox-r6/1',parts:[],templates:{},face:await data64(facePath)};
  for(const name of target) {
    const idx=model.findIndex(p=>p.className==='Part' && p.props.Name===name);
    if(idx<0) throw new Error('Partie R6 absente : '+name);
    const children=model.filter(o=>o.parent===idx);
    const attachments=Object.fromEntries(children.filter(o=>o.className==='Attachment').map(o=>[o.props.Name,o.props.CFrame]));
    out.parts.push({name, frame:model[idx].props.CFrame, attachments, mesh:await data64(meshPath(name))});
  }
  for(const [slot,file] of Object.entries(templates))out.templates[slot]=await data64(templatePath(file));
  return out;
}
export async function fromDirectory(files){
  const wanted=new Map(filesNeeded.map(file=>[file.toLowerCase(),file]));
  const found=new Map();
  for(const file of files) {
    const path=(file.webkitRelativePath||file.name).replaceAll('\\','/').toLowerCase();
    const relative=('/'+path).split('/content/').at(-1);
    const name=wanted.get(relative);
    if(!name)continue;
    if(found.has(name)) throw Error('Sélectionne le dossier « content » d’une seule installation Roblox Studio.');
    found.set(name,file);
  }
  if(!found.size) throw Error('Sélectionne le dossier « content » de Roblox Studio.');
  const pack=await makeBundle(async name=>{
    const f=found.get(name);
    if(!f || f.size>2e6) throw Error('Fichier Studio manquant ou trop volumineux : '+name);
    return f.arrayBuffer();
  });
  return new File([JSON.stringify(pack)],'Rayro-R6.json',{type:'application/json'});
}
