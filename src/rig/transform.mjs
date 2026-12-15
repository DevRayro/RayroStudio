/** Roblox CFrames are [x,y,z, R00,R01,R02, R10,R11,R12, R20,R21,R22]. */
export const translation=(x=0,y=0,z=0)=>[x,y,z,1,0,0,0,1,0,0,0,1];
export const unit=[1,1,1];
export function product(a,b) {
  const c=[];
  for(let i=0;i<3;i++){
    const r=3+3*i;
    c[i]=a[i]+a[r]*b[0]+a[r+1]*b[1]+a[r+2]*b[2];
    for(let j=0;j<3;j++) c[r+j]=a[r]*b[3+j]+a[r+1]*b[6+j]+a[r+2]*b[9+j];
  }
  return c;
}
export function inverse(a) {
  const r=[0,0,0,a[3],a[6],a[9],a[4],a[7],a[10],a[5],a[8],a[11]];
  return product(r, translation(-a[0],-a[1],-a[2]));
}
// Studio versions orient the mannequin differently. Face its local -Z toward the viewer.
export function positionParts(parts){
  const torso=parts.find(p=>p.name==='Torso');
  const origin=product([0,0,0,-1,0,0,0,1,0,0,0,-1], inverse(torso.frame));
  const anchors=new Map();
  for(const p of parts){
    p.frame=product(origin,p.frame);
    for(const [name,local] of Object.entries(p.attachments)) anchors.set(name,product(p.frame,local));
  }
  return anchors;
}
export function positionItem(item,anchors) {
  const anchor=anchors.get(item.anchor);
  if(!anchor) throw Error('Attache incompatible avec le R6 : '+item.anchor);
  return product(product(anchor,inverse(item.attachment)),translation(...item.offset));
}
export function bounds(parts) {
  let ymin=Infinity,ymax=-Infinity,radius=0;
  for(const {mesh:{lo,hi},frame:f,scale:s=unit} of parts) {
    for(const x of [lo[0],hi[0]])for(const y of [lo[1],hi[1]])for(const z of [lo[2],hi[2]]) {
      const px=f[0]+x*s[0]*f[3]+y*s[1]*f[4]+z*s[2]*f[5];
      const py=f[1]+x*s[0]*f[6]+y*s[1]*f[7]+z*s[2]*f[8];
      const pz=f[2]+x*s[0]*f[9]+y*s[1]*f[10]+z*s[2]*f[11];
      ymin=Math.min(ymin,py); ymax=Math.max(ymax,py); radius=Math.max(radius,Math.hypot(px,pz));
    }
  }
  const height=ymax-ymin;
  if(!(height>0&&Number.isFinite(radius/height))) throw Error('Échelle du modèle invalide.');
  return {height,center:(ymin+ymax)/2,radius};
}
