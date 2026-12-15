// CPU path for browsers that disable WebGL. Uses the identical Studio meshes,
// CFrames, atlas and depth order. Restrict its render size on low-power devices.
import {bounds,unit} from './transform.mjs';

export function layer(target,depth,mesh,points,image,tint,flat=false,body=false) {
  const {width:w,height:h,data}=target;
  const {indices,vertices}=mesh;
  for(let f=0;f<indices.length;f+=3) {
    const a=indices[f]*8,b=indices[f+1]*8,c=indices[f+2]*8;
    const ax=points[a],ay=points[a+1],bx=points[b],by=points[b+1],cx=points[c],cy=points[c+1];
    const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    if(Math.abs(det)<.00001)continue;
    const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))), x1=Math.min(w,Math.ceil(Math.max(ax,bx,cx)));
    const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))), y1=Math.min(h,Math.ceil(Math.max(ay,by,cy)));
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      const px=x+.5-cx,py=y+.5-cy;
      const wa=((by-cy)*px+(cx-bx)*py)/det, wb=((cy-ay)*px+(ax-cx)*py)/det,wc=1-wa-wb;
      if(wa<-.00001||wb<-.00001||wc<-.00001)continue;
      const i=y*w+x,p=i*4;
      const z=wa*points[a+2]+wb*points[b+2]+wc*points[c+2];
      if(!flat&&z<=depth[i])continue;
      let alpha=0,r=0,g=0,blue=0;
      if(image) {
        const u=wa*vertices[a+6]+wb*vertices[b+6]+wc*vertices[c+6];
        const v=wa*vertices[a+7]+wb*vertices[b+7]+wc*vertices[c+7];
        const ix=Math.min(image.width-1,Math.max(0,Math.floor(image.width*u)));
        const iy=Math.min(image.height-1,Math.max(0,Math.floor(image.height*v)));
        const j=(ix+iy*image.width)*4;
        alpha=image.data[j+3]/255;r=image.data[j];g=image.data[j+1];blue=image.data[j+2];
      }
      if(flat){
        const prev=(1-alpha)*data[p+3]/255,next=alpha+prev;
        if(!next)continue;
        data[p]=(r*alpha+data[p]*prev)/next;data[p+1]=(g*alpha+data[p+1]*prev)/next;
        data[p+2]=(blue*alpha+data[p+2]*prev)/next;data[p+3]=255*next;
        continue;
      }
      if(!body&&image&&alpha<.3)continue;
      depth[i]=z;
      const light=wa*points[a+3]+wb*points[b+3]+wc*points[c+3];
      const base=body?255*(1-alpha):0;
      if(!image)r=g=blue=255;
      data[p]=light*(body?(base*tint[0]+alpha*r):r*tint[0]);
      data[p+1]=light*(body?(base*tint[1]+alpha*g):g*tint[1]);
      data[p+2]=light*(body?(base*tint[2]+alpha*blue):blue*tint[2]);
      data[p+3]=255;
    }
  }
}

export function project(mesh,f,s,angle,width,height,center,k) {
  const pts=mesh.vertices, out=new Float32Array(pts.length);
  const c=Math.cos(angle),t=Math.sin(angle);
  for(let j=0;j<pts.length;j+=8){
    const x=pts[j]*s[0],y=pts[j+1]*s[1],z=pts[j+2]*s[2];
    const px=x*f[3]+y*f[4]+z*f[5]+f[0], py=x*f[6]+y*f[7]+z*f[8]+f[1], pz=x*f[9]+y*f[10]+z*f[11]+f[2];
    out[j]=width*.5+k*(c*px+t*pz);
    out[j+1]=height*.5-k*(py-center);
    out[j+2]=c*pz-t*px;
    const nx=pts[j+3]/s[0],ny=pts[j+4]/s[1],nz=pts[j+5]/s[2];
    const a=f[3]*nx+f[4]*ny+f[5]*nz,b=f[6]*nx+f[7]*ny+f[8]*nz,d=f[9]*nx+f[10]*ny+f[11]*nz;
    const q=Math.sqrt(a*a+b*b+d*d)||1;
    const normal=(-.4*(c*a+t*d)+.75*b+.9*(c*d-t*a))/(1.238*q);
    out[j+3]=.79+.235*Math.max(0,normal)+.045*Math.max(b/q,0);
  }
  return out;
}

export function softwareRenderer(templates) {
  const canvas=document.createElement('canvas'),out=canvas.getContext('2d');
  const temp=document.createElement('canvas'),loader=temp.getContext('2d',{willReadFrequently:true});
  const images=new WeakMap();
  const cached=[];
  let depth,target;
  function pixels(img){
    if(!img)return null;
    if(!images.has(img)){
      temp.width=img.width;temp.height=img.height;
      loader.drawImage(img,0,0);
      images.set(img,loader.getImageData(0,0,img.width,img.height));
    }
    return images.get(img);
  }
  function atlas(items,under,over) {
    const types=['pants','shirt','tshirt'];
    const refs=types.map(slot=>items.find(o=>o.slot===slot)?.image);
    refs.push(under,over);
    if(!refs.some(Boolean))return null;
    const previous=cached.find(entry=>entry.refs.every((img,i)=>img===refs[i]));
    if(previous)return previous.texture;
    let texture=new ImageData(1024,512);
    for(let i=0;i<types.length;i++) if(refs[i]) {
      const mesh=templates[types[i]], points=mesh.vertices.slice();
      for(let j=1;j<points.length;j+=8)points[j]=512-points[j];
      layer(texture,null,mesh,points,pixels(refs[i]),unit,true);
    }
    if(under || over){
      temp.width=1024;temp.height=512;
      loader.putImageData(texture,0,0);
      loader.globalCompositeOperation='destination-over';
      if(under)loader.drawImage(under,0,0,1024,512);
      loader.globalCompositeOperation='source-over';
      if(over)loader.drawImage(over,0,0,1024,512);
      texture=loader.getImageData(0,0,1024,512);
    }
    if(cached.length>=8)cached.shift();
    cached.push({texture,refs});
    return texture;
  }
  return {
    draw(ctx,parts,items,skin,angle,x,y,size){
      const {height,radius,center}=bounds(parts);
      const ratio=radius*2.02/height;
      if(!Number.isFinite(size)||size<=0||ratio>32)return;
      const h=Math.max(1,Math.round(Math.min(size*Math.abs(ctx.getTransform?.().a||1),1360,1600/ratio))),w=Math.ceil(h*ratio);
      if(!target||target.width!==w||target.height!==h){
        canvas.width=w;canvas.height=h;
        target=new ImageData(w,h);
        depth=new Float32Array(w*h);
      }
      depth.fill(-Infinity);target.data.fill(0);
      for(const {mesh,frame,scale=unit,body,face,image,tint,under,over} of parts) {
        const pts=project(mesh,frame,scale,angle,w,h,center,h/height);
        layer(target,depth,mesh,pts,body&&!face?atlas(items,under,over):pixels(image),body?skin:tint||unit,false,body);
      }
      out.putImageData(target,0,0);
      ctx.drawImage(canvas,x-size*ratio/2,y-size/2,size*ratio,size);
    },
    dispose(){canvas.width=temp.width=0;cached.length=0;depth=target=null;}
  };
}
