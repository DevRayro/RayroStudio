import test from 'node:test';
import assert from 'node:assert/strict';
import { loadModel } from './obj.mjs';

const file = (name,body) => new File([body],name);
const quad = `
  # Y up
  o Head
  v 3 -2 5
  v 5 -2 5
  v 5 1 5
  v 3 1 5
  vt 0 0
  vt 1 0
  vt 1 1
  vt 0 1
  vn 0 0 1
  usemtl tissu
  f -4/1/1 -3/2/1 -2/3/1 -1/4/1
`;

test('OBJ • noms de matériaux, triangles, coordonnées UV et centrage commun', async () => {
  const shape = file('Avatar.obj',quad + `
    usemtl cheveux
    v 9 2 7
    f 3//1 4//1 5//1
  `);
  const mtl = file('Avatar.mtl','newmtl tissu\nKd 0.1 0.3 0.5\nnewmtl cheveux\nKd 0.8 0.8 1');
  const model = await loadModel([shape,mtl]);
  assert.equal(model.slot,'model');
  assert.equal(model.parts.length,2);
  const [a,b] = model.parts;
  assert.deepEqual(a.tint,[0.1,0.3,0.5]);
  assert.deepEqual(b.tint,[0.8,0.8,1]);
  assert.deepEqual(a.frame.slice(0,3),[-6,0,-6]);
  assert.deepEqual(a.frame,b.frame);
  assert.deepEqual([...a.mesh.vertices.slice(0,8)],[3,-2,5,0,0,1,0,1]);
  assert.deepEqual([...a.mesh.vertices.slice(22,24)],[1,0]);
  assert.deepEqual([...a.mesh.indices],[0,1,2,0,2,3]);
  assert.equal(b.mesh.indices.length,3);
  assert.equal(b.image,null);
});

test('OBJ • normales calculées pour les faces sans UV ni normale', async () => {
  const {parts} = await loadModel([file('avatar.OBJ','v 1 1 2\nv 2 1 2\nv 2 2 2\nf 1 2 3')]);
  assert.deepEqual([...parts[0].mesh.vertices.slice(3,6)],[0,0,1]);
});

test('OBJ • les textures proviennent exclusivement de la sélection locale', async () => {
  const source = file('avatar.obj',quad);
  const mtl = file('avatar.mtl','newmtl tissu\nmap_Kd -clamp on -s 1 1 1 "textures/pull rose.png"');
  const remote = file('avatar.mtl','newmtl tissu\nmap_Kd https://example.invalid/textures/inconnue.jpg');
  const image = file('Pull Rose.PNG',new Uint8Array([0x89,0x50,0x4e,0x47]));
  const original = globalThis.createImageBitmap, fetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = () => { called = true; throw Error('Réseau interdit'); };
  globalThis.createImageBitmap = async blob => ({width:64,height:64,blob,close(){}});
  try {
    await assert.rejects(loadModel([source,remote]),/inconnue.jpg/);
    const model = await loadModel([mtl,image,source]);
    assert.equal(model.parts[0].image.blob,image);
    assert.equal(called,false);
  } finally {
    globalThis.fetch = fetch;
    if (original) globalThis.createImageBitmap = original;
    else delete globalThis.createImageBitmap;
  }
});

test('OBJ • absence du modèle, doublons, indices invalides et valeurs non finies', async () => {
  const model = file('avatar.obj',quad);
  await assert.rejects(loadModel([]),/seul OBJ/);
  await assert.rejects(loadModel([model,model]),/seul OBJ/);
  for (const suffix of ['f 0 1 2','f 1 2 5','f -5 -1 -2','v Infinity 0 0','f 1/5/1 2/2/1 3/3/1'])
    await assert.rejects(loadModel([file('a.obj',quad+suffix)]),/invalide/);
});
