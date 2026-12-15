import { geometry } from './mesh.mjs';
import { decodeImage } from './image.mjs';
import { translation } from './transform.mjs';

// Studio exports indexed triangles with Y up. OBJ texture coordinates start at the
// bottom of an image, whereas the other meshes in the renderer use the top.
const MAX_COUNT = 450000, MAX_MATERIALS = 256;
const white = [1,1,1];
const key = s => s.trim().replace(/^["']|["']$/g, '').replaceAll('\\ ', ' ')
  .split(/[\\/]/).pop().normalize('NFC').toLowerCase();
const bad = line => { throw Error('Modèle OBJ invalide à la ligne ' + line + '.'); };

function* statements(source) {
  let n = 0;
  for (const match of source.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    n++;
    const line = match[0].split('#',1)[0].trim();
    if (!line) continue;
    if (line.length > 65536) bad(n);
    const i = line.search(/\s/);
    if (i > 0) yield [line.slice(0,i),line.slice(i+1).trim(),n];
  }
}

function numbers(value,n,length) {
  const values = value.split(/\s+/,length).map(Number);
  if (values.length !== length || values.some(v => !Number.isFinite(v) || Math.abs(v) > 1e6)) bad(n);
  return values;
}

function materials(text, result) {
  let entry;
  for (const [command,value,n] of statements(text)) {
    if (command === 'newmtl') {
      entry = { tint:white };
      result.set(value,entry);
      if (result.size > MAX_MATERIALS) throw Error('Trop de matériaux dans le fichier MTL.');
    } else if (command === 'Kd' && entry) {
      entry.tint = numbers(value,n,3).map(v => Math.max(0, Math.min(1,v)));
    } else if (command.toLowerCase() === 'map_kd' && entry) {
      // Ignore sampler options, e.g. "-clamp on -s 1 1 1". Only use a local name.
      const filename = value.replace(/^(?:-(?:clamp|blendu|blendv|boost|texres|imfchan|type|colorspace)\s+\S+\s+|-(?:s|o|t|mm)(?:\s+[-+.\deE]+){1,3}\s+)+/i, '');
      entry.texture = key(filename);
    }
  }
}

function obj(text) {
  const positions = [], normals = [], uvs = [], batches = new Map();
  let material = '', vertexCount = 0, triangleCount = 0;
  function index(value, source, n) {
    const raw = Number(value);
    const id = raw < 0 ? source.length + raw : raw - 1;
    if (!Number.isInteger(id) || id < 0 || id >= source.length) bad(n);
    return id;
  }
  function corner(text,n) {
    const [vi,ti,ni,extra] = text.split('/');
    if (extra !== undefined) bad(n);
    return [index(vi,positions,n),ti ? index(ti,uvs,n) : -1,ni ? index(ni,normals,n) : -1];
  }
  function vertex(batch, [pi,ti,ni], flat) {
    const id = ni < 0 ? null : pi+'/'+ti+'/'+ni;
    if (id && batch.refs.has(id)) return batch.refs.get(id);
    if (++vertexCount > MAX_COUNT) throw Error('Trop de sommets dans le modèle OBJ.');
    const [u,v] = uvs[ti] || [0,1];
    const out = batch.v.length/8;
    batch.v.push(...positions[pi], ...(normals[ni] || flat), u, 1-v);
    if (id) batch.refs.set(id,out);
    return out;
  }
  for (const [type,value,n] of statements(text)) {
    if (type === 'v' || type === 'vn' || type === 'vt') {
      const row = type === 'v' ? positions : type === 'vt' ? uvs : normals;
      if (row.length >= MAX_COUNT) throw Error('Le fichier OBJ contient trop de données.');
      row.push(numbers(value,n,type === 'vt' ? 2 : 3));
    } else if (type === 'usemtl') {
      material = value;
    } else if (type === 'f') {
      const face = value.split(/\s+/).map(item => corner(item,n));
      if (face.length < 3) bad(n);
      let batch = batches.get(material);
      if (!batch) {
        if (batches.size >= MAX_MATERIALS) throw Error('Trop de matériaux dans le fichier OBJ.');
        batches.set(material,batch = {refs:new Map(),v:[],f:[]});
      }
      // Studio emits triangles; also accept quads and convex n-gons from other exporters.
      for (let k=1; k+1<face.length; k++) {
        const tri = [face[0],face[k],face[k+1]];
        let flat;
        if (tri.some(c => c[2] < 0)) {
          const [a,b,c] = tri.map(c => positions[c[0]]);
          const [x,y,z] = b.map((v,i)=>v-a[i]), [u,v,w] = c.map((v,i)=>v-a[i]);
          const normal = [y*w-z*v,z*u-x*w,x*v-y*u];
          const length = Math.hypot(...normal);
          if (!length) continue;
          flat = normal.map(v => v/length);
        }
        if (++triangleCount > MAX_COUNT) throw Error('Trop de triangles dans le modèle OBJ.');
        for (const corner of tri) batch.f.push(vertex(batch,corner,flat));
      }
    }
  }
  if (!triangleCount) throw Error('Le fichier OBJ ne contient aucune face exploitable.');
  const result = [];
  for (const [name, batch] of batches) {
    if (batch.f.length) result.push({name,mesh:geometry(new Float32Array(batch.v),new Uint32Array(batch.f))});
  }
  return result;
}

/** Read one complete exported Studio model. No paths in OBJ/MTL are ever followed. */
export async function loadModel(files) {
  const all = Array.from(files);
  const objects = all.filter(f=>/\.obj$/i.test(f.name));
  if (objects.length !== 1) throw Error('Sélectionne un seul OBJ avec son MTL et ses textures.');
  const source = objects[0], mtls = all.filter(f=>/\.mtl$/i.test(f.name));
  if (source.size > 48e6 || all.length > 256 || mtls.reduce((s,f)=>s+f.size,0)>2e6)
    throw Error('Modèle trop volumineux. Limites de 48 Mo pour l’OBJ et 2 Mo pour les MTL.');
  const images = new Map(), decoded = new Map(), defs = new Map();
  for (const f of all.filter(f=>/\.(?:png|jpe?g|webp)$/i.test(f.name))) {
    const name = key(f.name);
    if (images.has(name)) throw Error('Plusieurs textures portent le nom « '+name+' ».');
    images.set(name,f);
  }
  for (const f of mtls) materials(await f.text(),defs);
  const batches = obj(await source.text());
  const center = axis => -(Math.min(...batches.map(b=>b.mesh.lo[axis])) +
                            Math.max(...batches.map(b=>b.mesh.hi[axis]))) / 2;
  const frame = translation(center(0),0,center(2));
  const parts = [];
  let pixels = 0;
  try {
    for (const {name,mesh} of batches) {
      const def = defs.get(name);
      const texture = def?.texture ?? (!mtls.length && images.size === 1 ? images.keys().next().value : null);
      if (texture && !decoded.has(texture)) {
        const file = images.get(texture);
        if (!file) throw Error('Ajoute la texture « '+texture+' » à la sélection avec l’OBJ et le MTL.');
        const image = await decodeImage(file);
        decoded.set(texture,image);
        pixels += image.width*image.height;
        if (pixels > 48e6) throw Error('Les textures du modèle dépassent 48 mégapixels.');
      }
      parts.push({mesh,image:decoded.get(texture) || null,tint:def?.tint || white,frame,scale:[1,1,1]});
    }
    return {slot:'model',id:crypto.randomUUID(),name:source.name,price:null,typeId:null,thumbnail:null,parts};
  } catch (error) {
    for (const image of decoded.values()) image.close();
    throw error;
  }
}
