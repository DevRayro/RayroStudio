import {softwareRenderer} from './software.mjs';
import {bounds,unit} from './transform.mjs';

// The same rasterizer renders both Studio's official UV template meshes
// (to the clothing atlas) and the posed avatar (to a transparent canvas).
const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform bool templateMesh;
uniform mat3 orientation;
uniform vec3 offset, scale;
uniform vec4 view;
uniform vec2 rotation;
out vec3 N;
out vec2 st;
vec3 turn(vec3 v) {
  return vec3(rotation.x*v.x+rotation.y*v.z,v.y,rotation.x*v.z-rotation.y*v.x);
}
void main() {
  st=uv;
  if(templateMesh) {
    gl_Position=vec4(position.x/512.-1.,1.-position.y/256.,0.,1.);
    N=vec3(0.,0.,1.);
  } else {
    vec3 p=turn(orientation*(scale*position)+offset);
    gl_Position=vec4(p.x*view.x,(p.y-view.z)*view.y,-p.z*view.w,1.);
    N=turn(orientation*(normal/scale));
  }
}`;
const fragment=`#version 300 es
precision highp float;
uniform sampler2D diffuse, baseMap, overlayMap;
uniform bool templateMesh, body, face, textured;
uniform vec3 color;
in vec2 st;
in vec3 N;
out vec4 outColor;
void main(){
  vec4 texel=textured ? texture(diffuse, st) : vec4(0.);
  if(templateMesh){outColor=vec4(texel.rgb*texel.a,texel.a);return;}
  vec3 tone=color;
  if(body) {
    // The FBO atlas is premultiplied. Face images are straight alpha.
    vec4 base=texture(baseMap,st), overlay=texture(overlayMap,st);
    tone=mix(color,base.rgb,base.a)*(1.-texel.a) + texel.rgb*(face?texel.a:1.);
    tone=mix(tone,overlay.rgb,overlay.a);
  }else if(textured){
    if(texel.a<.3)discard;
    tone*=texel.rgb;
  }
  vec3 n=normalize(N);
  float key=dot(n,normalize(vec3(-.4,.75,.9)));
  float diffuseLight=.79+.235*max(key,0.)+.045*max(n.y,0.);
  float rim=.055*pow(1.-abs(n.z),2.)*max(0.,n.x);
  outColor=vec4(tone*diffuseLight+rim,1.);
}`;
function makeProgram(gl) {
  const program=gl.createProgram();
  for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader=gl.createShader(kind);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  return program;
}
export function createRenderer(templates) {
  const canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,depth:true});
  if (!gl) return softwareRenderer(templates);
  let program;
  try {program=makeProgram(gl);} catch (err) {
    console.warn('Le navigateur refuse le programme WebGL. Rendu sur le processeur.',err);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return softwareRenderer(templates);
  }
  gl.uniform1i(gl.getUniformLocation(program,'baseMap'),1);
  gl.uniform1i(gl.getUniformLocation(program,'overlayMap'),2);
  const u={};
  for(const name of ['orientation','offset','scale','view','rotation','templateMesh','body','face','textured','color'])
    u[name]=gl.getUniformLocation(program,name);
  const vaos=new WeakMap(),images=new WeakMap();
  const max=Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE));
  function submit(mesh){
    if(!vaos.has(mesh)){
      const vao=gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
      for(let j=0;j<3;j++){
        gl.enableVertexAttribArray(j);
        gl.vertexAttribPointer(j,j===2?2:3,gl.FLOAT,false,32,j*12);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
      vaos.set(mesh,vao);
    } else gl.bindVertexArray(vaos.get(mesh));
    gl.drawElements(gl.TRIANGLES,mesh.indices.length,gl.UNSIGNED_INT,0);
  }
  function newTexture(source) {
    const t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    if(source) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1024,512,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    if(source)gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  const empty=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,empty);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  function bindTexture(source) {
    if(source && !images.has(source))images.set(source,newTexture(source));
    gl.bindTexture(gl.TEXTURE_2D, source?images.get(source):empty);
  }
  function bind(source) {
    bindTexture(source);
    gl.uniform1i(u.textured,!!source);
  }
  gl.activeTexture(gl.TEXTURE1);bindTexture(null);
  gl.activeTexture(gl.TEXTURE2);bindTexture(null);
  gl.activeTexture(gl.TEXTURE0);
  const fb=gl.createFramebuffer(),cache=[];
  function atlasFor(items){
    const layers=['pants','shirt','tshirt'];
    const refs=layers.map(slot=>items.find(item=>item.slot===slot)?.image);
    if(!refs.some(Boolean)) return null;
    const prev=cache.find(entry=>entry.refs.every((img,i)=>img===refs[i]));
    if(prev)return prev.texture;
    const texture=cache.length<6?newTexture():cache.shift().texture;
    cache.push({texture,refs});
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    gl.viewport(0,0,1024,512);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(u.templateMesh,true);
    for(let i=0;i<layers.length;i++){
      if(!refs[i])continue;
      bind(refs[i]);submit(templates[layers[i]]);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }
  function draw(ctx,parts,items,skin,angle,x,y,size){
    if(gl.isContextLost())throw Error('Contexte WebGL perdu. Recharge le studio.');
    const {height,center,radius}=bounds(parts);
    const ratio=(radius*2.02)/height;
    if(!Number.isFinite(size)||size<=0||ratio>32)return;
    const mult=Math.min(Math.abs(ctx.getTransform?.().a||1),max/(size*1.25*Math.max(1,ratio)));
    const width=Math.max(1,Math.ceil(size*ratio*1.25*mult));
    const pixels=Math.max(1,Math.ceil(size*1.25*mult));
    if(canvas.width!==width||canvas.height!==pixels){canvas.width=width;canvas.height=pixels;}
    const atlas=atlasFor(items);
    gl.viewport(0,0,width,pixels);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(u.templateMesh,false);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform4f(u.view,2/(height*ratio),2/height,center,1/(radius*1.1));
    gl.uniform2f(u.rotation,Math.cos(angle),Math.sin(angle));
    for (const {mesh,frame:f,scale=unit,body,face,image,tint,under,over} of parts) {
      gl.uniformMatrix3fv(u.orientation,false,[f[3],f[6],f[9],f[4],f[7],f[10],f[5],f[8],f[11]]);
      gl.uniform3f(u.offset,f[0],f[1],f[2]);
      gl.uniform3fv(u.scale,scale);
      gl.uniform1i(u.body,!!body);
      gl.uniform1i(u.face,!!face);
      gl.uniform3fv(u.color,body?skin:tint||unit);
      gl.activeTexture(gl.TEXTURE1);bindTexture(under);
      gl.activeTexture(gl.TEXTURE2);bindTexture(over);
      gl.activeTexture(gl.TEXTURE0);
      if(body&&!face&&atlas){
        gl.bindTexture(gl.TEXTURE_2D,atlas);
        gl.uniform1i(u.textured,true);
      }else bind(image);
      submit(mesh);
    }
    ctx.drawImage(canvas,x-size*ratio/2,y-size/2,size*ratio,size);
  }
  return {draw,dispose(){gl.getExtension('WEBGL_lose_context')?.loseContext();}};
}
