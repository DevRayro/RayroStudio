import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fromDirectory,makeBundle} from './directory.js';
import {readMesh} from './mesh.mjs';
import {bounds,inverse,translation,positionParts,positionItem,product} from './transform.mjs';
import {project,layer} from './software.mjs';
import {loadItem} from './items.mjs';

const triangle='version 1.01\n1\n[0,0,0][0,0,1][0,0,0][1,0,0][0,0,1][1,0,0][1,1,0][0,0,1][1,1,0]';
const encoded=s=>new TextEncoder().encode(s);
function makeMesh(version){
  const prefix=Buffer.from('version '+version+'\n');
  const major=parseInt(version),headerBytes=[0,0,12,16,24,32][major];
  const header=Buffer.alloc(headerBytes);
  const bytes=major<4?36:40;
  header.writeUInt16LE(headerBytes);
  if(major<4){ header[2]=bytes;header[3]=12; }
  if(major===3){header[4]=4;header.writeUInt16LE(2,6);}
  if(major>=4)header.writeUInt16LE(2,12);
  header.writeUInt32LE(3,major===3?8:4);
  header.writeUInt32LE(major===2?1:2,major===3?12:8);
  const vertices=Buffer.alloc(3*bytes);
  for(let i=0;i<3;i++){
    vertices.writeFloatLE(+(i!==0),i*bytes);
    vertices.writeFloatLE(+(i===2),i*bytes+4);
    vertices.writeFloatLE(1,i*bytes+20);
  }
  const face=Buffer.from(new Uint32Array([0,1,2]).buffer);
  return Buffer.concat([prefix,header,vertices,face,...(major===2?[]:[face, Buffer.from(new Uint32Array([0,1]).buffer)])]);
}

test('FileMesh 1 through 5 retains only the original level of detail',async()=>{
  for(const sample of [encoded(triangle),...['2.00','3.01','4.01','5.00'].map(makeMesh)]){
    const decoded=await readMesh(sample);
    assert.deepEqual(decoded.hi,[1,1,0]);
    assert.deepEqual([...decoded.indices],[0,1,2]);
  }
  assert.deepEqual((await readMesh(encoded(triangle.replace('1.01','1.00')))).hi,[.5,.5,0]);
  await assert.rejects(readMesh(makeMesh('3.01').subarray(0,40)));
  await assert.rejects(readMesh(encoded(triangle.replace('[1,1,0]','[NaN,1,0]'))));
});

test('Roblox CFrame chain positions rigid accessories in local attachment space',()=>{
  const pose=[4,5,6,0,0,1,0,1,0,-1,0,0];
  assert.deepEqual(product(pose,inverse(pose)),translation());
  const parts=[{name:'Torso',frame:pose,attachments:{}},{name:'Head',frame:product(pose,translation(0,1.5,0)),
    attachments:{FaceFrontAttachment:translation(0,0,-.6)}}];
  const anchors=positionParts(parts);
  const item={anchor:'FaceFrontAttachment',offset:[0,0,0],attachment:translation(0,.125,.1)};
  const result=positionItem(item,anchors);
  assert.deepEqual(result.slice(0,3),[0,1.375,.7]);
  assert.throws(()=>positionItem({...item,anchor:'BadAttachment'},anchors));
});

test('CPU path retains nearest depth, lighting, texture and opacity',async()=>{
  const mesh=await readMesh(encoded(triangle));
  const target={width:8,height:8,data:new Uint8ClampedArray(8*8*4)};
  const depth=new Float32Array(64).fill(-Infinity);
  for(const [z,tint]of [[1,[0,1,0]],[0,[1,0,0]]]){
    const pts=project(mesh,translation(-.5,0,z),[1,1,1],0,8,8,.5,8);
    layer(target,depth,mesh,pts,null,tint);
  }
  assert.equal(target.data[0],0);
  assert.ok(target.data[(5*8+6)*4+1]>180);
  assert.equal(target.data[(5*8+6)*4],0);
  assert.equal(target.data[3],0);
});

test('Browser directory import rejects unrelated folders without opening their files',async()=>{
  let reads=0;
  await assert.rejects(fromDirectory([{webkitRelativePath:'other/folder.txt',arrayBuffer:()=>++reads}]));
  assert.equal(reads,0);
});

test('A catalog link resolves a rigid accessory and its attachment, without requesting unrelated URLs',async t=>{
  const xml='<roblox><Item class="Accessory"><Item class="Part"><Properties><string name="Name">Handle</string></Properties>'+
    '<Item class="SpecialMesh"><Properties><Content name="MeshId"><url>rbxassetid://987654321012345432</url></Content></Properties></Item>'+
    '<Item class="Attachment"><Properties><string name="Name">FaceFrontAttachment</string>'+
    '<Vector3 name="Position"><X>0</X><Y>0</Y><Z>0.1</Z></Vector3></Properties></Item></Item></Item></roblox>';
  const requests=[];
  t.mock.method(globalThis,'fetch',async url=>{
    requests.push(url);
    if(url==='/api/catalog/123')return Response.json({name:'Test',typeId:42,price:50});
    return new Response(url==='/api/asset/123'?xml:triangle,{headers:{'Content-Type':'application/octet-stream'}});
  });
  const a=await loadItem('https://www.roblox.com/catalog/123/Test');
  assert.equal(a.slot,'accessory');
  assert.equal(a.anchor,'FaceFrontAttachment');
  assert.deepEqual(a.attachment,translation(0,0,.1));
  assert.deepEqual(requests,['/api/catalog/123','/api/asset/123','/api/asset/987654321012345432']);
});

test('Installed Studio R6 imports from disk and browser with no differences',async t=>{
  const root=process.env.ROBLOX_CONTENT||'/Applications/RobloxStudio.app/Contents/Resources/content/';
  const files=[];
  const data=await makeBundle(async relative=>{
    const f=await readFile(root+'/'+relative);
    files.push({webkitRelativePath:'content/'+relative,arrayBuffer:async()=>f});
    return f;
  }).catch(err=>{if(err.code!=='ENOENT')throw err;});
  if(!data)return t.skip('Studio resources not installed');
  const fromBrowser=await fromDirectory(files);
  assert.deepEqual(JSON.parse(await fromBrowser.text()),data);
  const decoded=await Promise.all(data.parts.map(async part=>({...part,mesh:await readMesh(Buffer.from(part.mesh,'base64'))})));
  const anchors=positionParts(decoded);
  assert.equal(anchors.size>=14,true);
  assert.equal(decoded.length,6);
  assert.ok(Math.abs(anchors.get('FaceFrontAttachment')[2]-.6)<1e-4);
  const extent=bounds(decoded);
  assert.ok(extent.height>5 && extent.height<5.2);
  assert.ok(extent.radius>2 && extent.radius<2.1);
  for(const payload of Object.values(data.templates)) assert.ok((await readMesh(Buffer.from(payload,'base64'))).indices.length>=6);
});

test('FileMesh 6 uses uncompressed COREMESH and LOD offsets',async()=>{
  const data=makeMesh('4.01').subarray(37);
  const bytes=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
  const chunk=(type,body)=>Buffer.concat([Buffer.from(type.padEnd(8,'\0')),bytes(1),bytes(body.length),body]);
  const raw=Buffer.concat([bytes(3),data.subarray(0,120),bytes(2),data.subarray(120,144)]);
  const lod=Buffer.concat([Buffer.alloc(3),bytes(2),bytes(0),bytes(1)]);
  const mesh=await readMesh(Buffer.concat([Buffer.from('version 6.00\n'),chunk('COREMESH',raw),chunk('LODS',lod)]));
  assert.deepEqual(mesh.hi,[1,1,0]);
  assert.deepEqual([...mesh.indices],[0,1,2]);
});

test('Private Studio bundle optionally contains two valid Draco torso variants',async t=>{
  const data=await readFile(new URL('./assets/Rayro-R6.json',import.meta.url),'utf8').then(JSON.parse).catch(err=>{
    if(err.code!=='ENOENT')throw err;
  });
  if(!data?.girl||!data?.woman)return t.skip('No optional torso pair supplied');
  // The upstream Emscripten wrapper is designed for CommonJS in Node.
  const {createRequire}=await import('node:module');
  const previous={require:globalThis.require,__dirname:globalThis.__dirname};
  globalThis.require=createRequire(import.meta.url);
  globalThis.__dirname=process.cwd();
  try{
    t.mock.method(globalThis,'fetch',async url=>{
      assert.equal(url.href,new URL('./vendor/draco_decoder.wasm',import.meta.url).href);
      return new Response(await readFile(url));
    });
    for(const slot of ['girl','woman']){
      const mesh=await readMesh(Buffer.from(data[slot],'base64'));
      assert.ok(mesh.indices.length>48);
      assert.ok(mesh.hi[1]-mesh.lo[1]>1.5);
      assert.ok(mesh.hi[0]-mesh.lo[0]>1);
    }
  }finally{Object.assign(globalThis,previous);}
});
