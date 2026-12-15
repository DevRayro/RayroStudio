import {test} from 'node:test'
import assert from 'node:assert/strict'
import {project,look,timeline,findClip,totalPrice,equip,parseIds} from '../src/composition.js'
test('La séquence contient l’intro, les tenues puis la carte de groupe',()=>{
 const p=project()
 p.looks.push(look(1))
 const s=timeline(p)
 assert.equal(s.total,21.4)
 assert.deepEqual(s.clips.map(c=>c.kind),['intro','look','look','outro'])
 assert.equal(findClip(s,2.4),1)
 assert.equal(findClip(s,10.4),2)
 assert.equal(findClip(s,21.4),3)
 p.intro=p.outro=false
 assert.equal(timeline(p).total,16)
})
test('Les prix incomplets restent masqués et les prix choisis priment',()=>{
 const v=look()
 const wear=(id,slot,price)=>equip(v,{id,slot,price})
 wear('4','shirt',5);wear('5','shirt',4);wear('1','accessory',null)
 assert.equal(totalPrice(v),null)
 wear('1','accessory',48);wear('3','accessory',15)
 assert.equal(totalPrice(v),67)
 assert.equal(v.items.length,3)
 v.price=0
 assert.equal(totalPrice(v),0)
})
test('Les liens de profils, les tenues et les ID du catalogue sont distincts',()=>{
 assert.deepEqual(parseIds('https://www.roblox.com/fr/catalog/1029025/Nom 144076358,1029025'),{ids:['1029025','144076358']})
 assert.deepEqual(parseIds('https://www.roblox.com/users/111/profile'),{kind:'avatar',id:'111'})
 assert.deepEqual(parseIds('outfit:12345'),{kind:'outfit',id:'12345'})
 assert.throws(()=>parseIds('BE1AED'))
})
