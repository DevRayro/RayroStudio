import test from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from './model-format.mjs';

test('RBXMX • handle, attachment, veste et maillage de corps', async () => {
  const xml = `<?xml version="1.0"?>
    <roblox version="4">
      <Item class="Accessory">
        <Properties><string name="Name">Chapeau &amp; masque</string></Properties>
        <Item class="MeshPart">
          <Properties>
            <string name="Name">Handle</string>
            <Content name="MeshId"><url>rbxassetid://500</url></Content>
            <Content name="TextureContent"><uri>rbxassetid://600</uri></Content>
            <Vector3 name="size"><X>0.5</X><Y>1.5</Y><Z>2</Z></Vector3>
            <Color3uint8 name="Color3uint8">4294901760</Color3uint8>
          </Properties>
          <Item class="Attachment">
            <Properties>
              <string name="Name">FaceFrontAttachment</string>
              <CoordinateFrame name="CFrame">
                <X>0</X><Y>1</Y><Z>0.6</Z>
                <R00>-1</R00><R01>0</R01><R02>0</R02>
                <R10>0</R10><R11>1</R11><R12>0</R12>
                <R20>0</R20><R21>0</R21><R22>-1</R22>
              </CoordinateFrame>
            </Properties>
          </Item>
        </Item>
      </Item>
      <Item class="Shirt"><Properties>
        <Content name="ShirtTemplate"><url>https://www.roblox.com/asset/?id=123&amp;foo=1</url></Content>
        <Color3 name="Color3">4294967295</Color3>
      </Properties></Item>
      <Item class="CharacterMesh"><Properties><int64 name="MeshId">987654321</int64></Properties></Item>
      <Item class="Script"><Properties>
        <ProtectedString name="Source"><![CDATA[<Item class="MeshPart"/>]]></ProtectedString>
        <string name="__proto__">ignoré</string>
      </Properties></Item>
    </roblox>`;
  const items = await readModel(xml);
  assert.equal(items.length, 6);
  assert.equal(items[0].props.Name, 'Chapeau & masque');
  assert.equal(items[1].parent, 0);
  assert.equal(items[1].props.MeshId,'rbxassetid://500');
  assert.equal(items[1].props.TextureID,'rbxassetid://600');
  assert.deepEqual(items[1].props.Size,[0.5,1.5,2]);
  assert.deepEqual(items[1].props.Color,[1,0,0]);
  assert.equal(items[2].parent, 1);
  assert.deepEqual(items[2].props.CFrame,[0,1,0.6,-1,0,0,0,1,0,0,0,-1]);
  assert.equal(items[3].props.ShirtTemplate, 'https://www.roblox.com/asset/?id=123&foo=1');
  assert.deepEqual(items[3].props.Color3, [1,1,1]);
  assert.equal(items[4].props.MeshId, 987654321);
  assert.deepEqual(items[5].props, {});
});

// Self-contained fixture. Reference IDs are deliberately distinct from array indices.
const le = n => {const b = Buffer.alloc(4); b.writeUInt32LE(n); return b;};
const concat = (...args) => Buffer.concat(args.map(v => Buffer.from(v)));
const str = s => concat(le(Buffer.byteLength(s)),s);
const interleave = values => [24,16,8,0].flatMap(k => values.map(v => (v >>> k) & 255));
const header = concat('<roblox!', [137,255,13,10,26,10,0,0], le(2), le(3), le(0), le(0));
const end = chunk('END\0', Buffer.from('</roblox>'));
function chunk(tag,data,encoded) {
  return concat(tag, le(encoded?.length ?? 0), le(data.length), le(0), encoded ?? data);
}
function binaryFixture() {
  const handle = concat(le(3),str('MeshPart'),[0],le(1),interleave([20]));
  const attachments = concat(le(4),str('Attachment'),[0],le(2),interleave([24,2]));
  const prop = (id,name,type,...fields) => chunk('PROP',concat(le(id),str(name),[type], ...fields));
  const names = concat(le(4),str('Name'),[1],str('HatAttachment'),str('FaceFrontAttachment'));
  const r = Buffer.alloc(36);
  [0,-1,0,1,0,0,0,0,1].forEach((n,i)=>r.writeFloatLE(n,4*i));
  return concat(header,
    // LZ4 literals
    chunk('INST',handle,concat([240,handle.length-15],handle)),
    chunk('INST',attachments),
    // A single-segment Zstd frame containing one raw block
    chunk('PROP',names,concat([40,181,47,253,32,names.length],le((names.length<<3)|1).subarray(0,3),names)),
    prop(3,'Name',1,str('Handle')),
    prop(3,'Color3uint8',26,[0,255,127]),
    prop(3,'MeshContent',34,interleave([1]),le(1),str('rbxassetid://12345'),le(0),le(0)),
    prop(4,'CFrame',16,[2,0],r,
      interleave([0x7f000000,0x7f000001]),interleave([0x80000000,0x80000001]),
      interleave([0x80800000,0x80800001])),
    chunk('PRNT',concat([0],le(3),interleave([24,2,5]),interleave([20,0,21]))),end);
}

test('RBXM • LZ4, Zstd, Content, CFrame et références décalées', async () => {
  const [part,a,b] = await readModel(binaryFixture());
  assert.equal(part.parent,-1);
  assert.equal(part.props.MeshId,'rbxassetid://12345');
  assert.deepEqual(part.props.Color,[0,1,127/255]);
  assert.equal(a.props.Name,'HatAttachment');
  assert.equal(b.props.Name,'FaceFrontAttachment');
  assert.equal(a.parent,0);
  assert.equal(b.parent,0);
  assert.deepEqual(a.props.CFrame,[1,2,3,1,0,0,0,1,0,0,0,1]);
  assert.deepEqual(b.props.CFrame,[-1,-2,-3,0,-1,0,1,0,0,0,0,1]);
});

test('Les formats invalides, les DTD et les blocs démesurés sont refusés', async () => {
  for (const data of [
    '<!DOCTYPE roblox><roblox/>', '<roblox><Item class="Part"></roblox>',
    '<html></html>', binaryFixture().subarray(0,-1),
    concat(header,'PROP',le(1),le(0xffffffff),le(0),[0]),
    concat(header,chunk('INST',Buffer.alloc(10),[0,0,0]))
  ]) await assert.rejects(readModel(data), /Modèle Roblox/);
});
