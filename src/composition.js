export const palette=['#e993be','#a49af3','#85bcec','#8bd2be','#f5c070','#c13d4f','#343341']
export const look=(index=0)=>({id:crypto.randomUUID(),name:'Tenue '+String(index+1).padStart(2,'0'),skin:'#ffdfc8',bg:palette[index%palette.length],torso:'classic',code:'',price:'',angle:-12,duration:8,speed:1,items:[],zoom:1,showPrice:true})
export const project=()=>({id:crypto.randomUUID(),name:'Nouvelle vidéo',looks:[look()],logo:null,song:null,volume:0.8,offset:0,fade:0.65,visualFade:0.28,intro:true,headline:'OUTFITS',outro:true,cta:'JOIN NOW !',card:null,transition:'cross',fps:60,width:1080})
export const bound=(x,lo=0,hi=1)=>Math.max(lo,Math.min(x,hi))
const ease=x=>{x=bound(x);return x*x*(3-2*x)}
export function timeline(p){
 const clips=[]
 let t=0
 function add(kind,seconds,i){
  clips.push({kind,start:t,end:t+seconds,seconds,i})
  t+=seconds
 }
 if(p.intro)add('intro',2.4,0)
 p.looks.forEach((v,i)=>add('look',v.duration,i))
 if(p.outro)add('outro',3,p.looks.length-1)
 return {clips,total:t}
}
export function findClip(seq,time){return seq.clips.findIndex((v,i)=>time<v.end||i===seq.clips.length-1)}
export const totalPrice=b=>b.price!==''?Number(b.price):b.items.length&&b.items.every(it=>it.price!=null)?b.items.reduce((a,it)=>a+Number(it.price),0):null
export function equip(b,it){
 b.items=b.items.filter(x=>x.id!==it.id&&(it.slot==='accessory'||x.slot!==it.slot))
 b.items.push(it)
}
export function parseIds(text){
 const avatar=text.match(/(?:\/users\/|^avatar:)(\d+)/i)
 const outfit=text.match(/(?:\/outfits?\/|^outfit:)(\d+)/i)
 if(avatar||outfit)return {kind:avatar?'avatar':'outfit',id:(avatar||outfit)[1]}
 const list=text.trim().split(/[\s,;]+/).filter(Boolean).map(s=>s.match(/^(?:[1-9]\d{0,15})$/)?.[0]||s.match(/(?:\/(?:catalog|library|asset|store\/asset)\/|rbxassetid:\/\/|[?&]id=)([1-9]\d{0,15})(?:\D|$)/i)?.[1])
 if(!list.length||list.includes(undefined))throw Error('Colle un ID numérique ou un lien de catalogue, de profil ou de tenue Roblox. Les codes CAC se saisissent dans « Code ».')
 if(list.length>40)throw Error('Ajoute au plus 40 objets à la fois.')
 return {ids:Array.from(new Set(list))}
}
function cover(ctx,image,cx,cy,width,height){
 const f=Math.min(width/image.width,height/image.height)
 ctx.drawImage(image,cx-image.width*f/2,cy-image.height*f/2,image.width*f,image.height*f)
}
function text(ctx,value,y,size,width=964,shadow=true,color='#fff'){
 if(!value)return
 ctx.save()
 ctx.fillStyle=color
 ctx.font='1000 '+size+'px "Arial Black","Avenir Next",Arial,sans-serif'
 ctx.textAlign='center'
 ctx.textBaseline='middle'
 ctx.lineJoin='round'
 if(shadow){
  ctx.strokeStyle='#130d19'
  ctx.shadowColor='#08040ded'
  ctx.shadowBlur=ctx.canvas.width*.024
  ctx.lineWidth=size*.12
  for(let n=0;n<3;n++)ctx.strokeText(value,540,y,width)
  ctx.shadowBlur=0
 }
 ctx.fillText(value,540,y,width)
 ctx.lineWidth=0.034*size
 ctx.strokeStyle=color
 ctx.strokeText(value,540,y,width)
 ctx.restore()
}
function badge(c,value){
 if(value==null)return
 c.save()
 const label=Number(value).toLocaleString('fr-FR')
 c.font='900 62px Arial,sans-serif'
 const w=c.measureText(label).width+159
 c.translate(540-w/2,1640)
 c.beginPath()
 c.roundRect(0,-55,w,110,56)
 c.fillStyle='#100c1ae5'
 c.shadowColor='#180d2544'
 c.shadowBlur=c.canvas.width*.02
 c.fill()
 c.shadowBlur=0
 c.strokeStyle='#ffffff63'
 c.lineWidth=2.4
 c.stroke()
 c.translate(67,0)
 c.fillStyle='#fff'
 c.beginPath()
 for(let n=0;n<6;n++)c.lineTo(32*Math.sin(n*Math.PI/3),32*Math.cos(n*Math.PI/3))
 c.closePath()
 c.rect(-11,-11,22,22)
 c.fill('evenodd')
 c.textBaseline='middle'
 c.fillText(label,48,3)
 c.restore()
}
function landscape(c,color,angle){
 c.fillStyle=color
 c.fillRect(0,0,1080,1920)
 const grad=c.createLinearGradient(0,0,0,1920)
 for(const [x,a] of [[0,.42],[.53,.2],[.60,.14],[.67,.02],[1,.04]])grad.addColorStop(x,'rgba(24,7,30,'+a+')')
 c.fillStyle=grad
 c.fillRect(0,0,1080,1920)
 function glow(x,y,w,h,fill,rotate=0){
  c.save()
  c.translate(x,y)
  c.rotate(rotate)
  c.scale(w,h)
  const g=c.createRadialGradient(0,0,0,0,0,1)
  g.addColorStop(0,fill)
  g.addColorStop(1,fill.slice(0,7)+'00')
  c.fillStyle=g
  c.fillRect(-1,-1,2,2)
  c.restore()
 }
 glow(510,1300,950,900,'#fffffe37')
 glow(765,1512,562,62,'#210921ac',-.117)
 glow(533,1541,467,80,'#160d2475')
 glow(540,1533,219+Math.abs(Math.sin(angle))*43,39,'#07040cd1')
}
export function renderLook(c,b,rig,angle){
 landscape(c,b.bg,angle)
 const h=1070*b.zoom
 if(rig)rig.draw(c,b,angle,540,1530-h/2,h)
 text(c,b.code,296,106,952)
 if(b.showPrice)badge(c,totalPrice(b))
}
export function createCompositor(rig){
 const layer=document.createElement('canvas'),mix=document.createElement('canvas')
 const fit=(canvas,w,h)=>{
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  return canvas.getContext('2d',{alpha:false})
 }
 function scene(target,w,h,p,clip,t,manual){
  const c=fit(target,w,h),b=p.looks[clip.i]
  c.save()
  c.setTransform(w/1080,0,0,h/1920,0,0)
  if(clip.kind==='outro'){
   c.fillStyle='#0b0910'
   c.fillRect(0,0,1080,1920)
   text(c,'MORE ANIME',520,113,960,false)
   text(c,'FACES IN',650,111,940,false)
   if(p.card)cover(c,p.card,540,964,938,363)
   else{
    c.fillStyle='#211e2c'
    c.beginPath();c.roundRect(105,790,870,296,40);c.fill()
    text(c,'japannn',905,103,790,false)
    text(c,'ROBLOX  /  UGC',1010,38,800,false,'#c7adee')
   }
   text(c,p.cta,1320,104,973,false)
  }else{
   const a=b.angle*Math.PI/180
   const x=bound((t-.36)/Math.max(.5,b.duration-.72))
   const spin=x-Math.sin(2*Math.PI*x)*.68/(2*Math.PI)
   if(clip.kind==='intro'){
    const temp=fit(mix,w,h)
    temp.save();temp.setTransform(w/1080,0,0,h/1920,0,0)
    renderLook(temp,b,rig,a)
    temp.restore()
    c.fillStyle=b.bg;c.fillRect(0,0,1080,1920)
    c.filter='blur('+w*.018+'px)'
    c.drawImage(mix,-54,-96,1188,2112)
    c.filter='none'
    c.fillStyle='#10051938'
    c.fillRect(0,0,1080,1920)
    const v=ease((t-.16)/.73)
    if(p.logo)cover(c,p.logo,540,930-470*v,990-184*v,770-172*v)
    if(p.logo)c.globalAlpha=ease((t-.5)/.43)
    text(c,p.headline,952,153,977)
   }else renderLook(c,b,rig,a+(manual?0:spin*b.speed*Math.PI*2))
  }
  c.restore()
 }
 function paint(canvas,p,seq,time,manual=false){
  const {width:w,height:h}=canvas
  const i=findClip(seq,time),current=seq.clips[i],dt=time-current.start
  scene(canvas,w,h,p,current,dt,manual)
  const c=canvas.getContext('2d')
  const dur=current.kind==='outro'?.44:.29
  if(!manual&&i&&dt<dur&&p.transition!=='cut'){
   const prev=seq.clips[i-1]
   const v=ease(dt/dur)
   if(p.transition==='cross'){
    scene(layer,w,h,p,prev,prev.seconds,false)
    c.globalAlpha=1-v
    c.drawImage(layer,0,0)
   }else{
    c.globalAlpha=.78*(1-v)
    c.fillStyle='#fff';c.fillRect(0,0,w,h)
   }
   c.globalAlpha=1
  }
  if(!manual&&p.visualFade){
   const f=1-bound(Math.min(time,seq.total-time)/p.visualFade)
   if(f>0){c.fillStyle='rgba(0,0,0,'+f+')';c.fillRect(0,0,w,h)}
  }
 }
 return paint
}
