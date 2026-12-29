// Independent WebGL renderer, asset reader and affine math.
export const rad = x => x * Math.PI / 180;
export const add = (a,b) => a.map((v,i)=>v+b[i]);
export const sub = (a,b) => a.map((v,i)=>v-b[i]);
export const mul = (a,s) => a.map(v=>v*s);
export const dot = (a,b) => a.reduce((n,v,i)=>n+v*b[i],0);
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const norm = a => mul(a,1/(Math.hypot(...a)||1));
export const identity = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
export function multiply(a,b) {
  const c=Array(16).fill(0);
  for(let j=0;j<4;j++) for(let i=0;i<4;i++) for(let k=0;k<4;k++) c[j*4+i]+=a[k*4+i]*b[j*4+k];
  return c;
}
export function transform(m,p,w=1) {
  return [0,1,2,3].map(i=>m[i]*p[0]+m[i+4]*p[1]+m[i+8]*p[2]+m[i+12]*w);
}
export const translate = p => [1,0,0,0, 0,1,0,0, 0,0,1,0, ...p,1];
export const scaling = p => [p[0],0,0,0, 0,p[1],0,0, 0,0,p[2],0, 0,0,0,1];
export function rotation(deg) {
  const [x,y,z]=deg.map(rad), a=Math.cos(x),b=Math.sin(x),c=Math.cos(y),d=Math.sin(y),e=Math.cos(z),f=Math.sin(z);
  return multiply([1,0,0,0,0,a,b,0,0,-b,a,0,0,0,0,1],
    multiply([c,0,-d,0,0,1,0,0,d,0,c,0,0,0,0,1],[e,f,0,0,-f,e,0,0,0,0,1,0,0,0,0,1]));
}
export const compose = (p,r,s) => multiply(translate(p),multiply(rotation(r),scaling(s)));
export function quat(q) {
  const [x,y,z,w]=q, a=x+x,b=y+y,c=z+z;
  return [1-y*b-z*c,x*b+w*c,x*c-w*b,0,x*b-w*c,1-x*a-z*c,y*c+w*a,0,x*c+w*b,y*c-w*a,1-x*a-y*b,0,0,0,0,1];
}
export function lookAt(eye,at,up=[0,1,0]) {
  const z=norm(sub(eye,at)), x=norm(cross(up,z)), y=cross(z,x);
  return [x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1];
}
export function perspective(fov,aspect,near,far) {
  const f=1/Math.tan(rad(fov)/2), t=1/(near-far);
  return [f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*t,-1,0,0,2*far*near*t,0];
}
function ortho(l,r,b,t,n,f) {
  return [2/(r-l),0,0,0,0,2/(t-b),0,0,0,0,-2/(f-n),0,-(r+l)/(r-l),-(t+b)/(t-b),-(f+n)/(f-n),1];
}
export function project(m,p,w,h) {
  const q=transform(m,p); if(q[3]<=0) return null;
  return [(q[0]/q[3]*.5+.5)*w,(.5-q[1]/q[3]*.5)*h,q[2]/q[3]];
}
export class AssetStore {
  constructor(){this.parts=new Map();this.urls=new Map();this.images=new Map();this.bins=new Map();}
  async init(){this.index=await (await fetch('./assets/bloxd/index.json')).json();return this;}
  async part(i){
    if(!this.parts.has(i)) this.parts.set(i,fetch('./assets/bloxd/part-'+String(i).padStart(3,'0')+'.bin').then(r=>{if(!r.ok)throw Error('Asset pack unavailable');return r.arrayBuffer();}));
    return this.parts.get(i);
  }
  async bytes(path){
    const entry=this.index.files[path];if(!entry)throw Error('Missing asset: '+path);
    const [offset,len]=entry, size=this.index.chunkSize, first=Math.floor(offset/size), last=Math.floor((offset+len-1)/size);
    const parts=await Promise.all(Array.from({length:last-first+1},(_,j)=>this.part(first+j)));
    const out=new Uint8Array(len);let written=0;
    parts.forEach((p,j)=>{const start=j===0?offset%size:0, n=Math.min(p.byteLength-start,len-written);out.set(new Uint8Array(p,start,n),written);written+=n;});
    return out;
  }
  async json(path){return JSON.parse(new TextDecoder().decode(await this.bytes(path)));}
  async url(path){
    if(!this.urls.has(path))this.urls.set(path,this.bytes(path).then(b=>URL.createObjectURL(new Blob([b],{type:'image/png'}))));
    return this.urls.get(path);
  }
  async image(path){
    if(!this.images.has(path))this.images.set(path,this.url(path).then(src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=src;})));
    return this.images.get(path);
  }
  async binary(path){
    if(!this.bins.has(path))this.bins.set(path,this.bytes(path).then(decodeModel));
    return this.bins.get(path);
  }
}
export function decodeModel(bytes) {
  if(bytes.byteLength<4)throw Error('Truncated model');
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), size=dv.getUint32(0,true);
  if(size>bytes.byteLength-4)throw Error('Invalid model header');
  const header=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+size))), base=(4+size+3)&~3, refs={};
  for(const [name,[offset,len,type]] of Object.entries(header.refs||{})){
    if(offset<0||len<0||base+offset+len>bytes.byteLength||(type==='Float32Array'&&len%4))throw Error('Invalid model buffer');
    const raw=Uint8Array.from(bytes.subarray(base+offset,base+offset+len));
    refs[name]=type==='Float32Array'?new Float32Array(raw.buffer):raw;
  }
  return {...header,refs};
}
export const boneParents=[-1,0,1,1,3,1,5,0,7,0,9];
export const bonePivots=[[0,0,0],[0,.75,0],[0,1.4375,0],[.25,1.375,0],[.375,.875,0],[-.25,1.375,0],[-.375,.875,0],[.125,.75,0],[.125,.1875,0],[-.125,.75,0],[-.125,.1875,0]];
export function boneMatrices(pose={}){
  const mats=[];
  bonePivots.forEach((p,i)=>{
    const v=pose[i]||[0,0,0], local=multiply(translate(p),multiply(rotation(v),translate(mul(p,-1))));
    mats[i]=boneParents[i]<0?local:multiply(mats[boneParents[i]],local);
  });
  return mats;
}
export function sampleClip(clip,time) {
  const pose={}; if(!clip)return pose;
  const names=['Root','Torso','Head','UpperArm.L','LowerArm.L','UpperArm.R','LowerArm.R','UpperLeg.L','LowerLeg.L','UpperLeg.R','LowerLeg.R'];
  const t=clip.loop?((time%clip.length)+clip.length)%clip.length:Math.min(time,clip.length);
  names.forEach((name,i)=>{
    const keys=clip.bones?.[name]?.rot;if(!keys?.length)return;
    let a=keys[0],b=keys[keys.length-1];
    for(let j=1;j<keys.length;j++)if(t<=keys[j][0]){a=keys[j-1];b=keys[j];break;}
    const u=Math.max(0,Math.min(1,(t-a[0])/(b[0]-a[0]||1)));
    if(a[2].every(Number.isFinite)&&b[2].every(Number.isFinite))pose[i]=a[2].map((v,k)=>v+(b[2][k]-v)*u);
  });return pose;
}
// Each vertex contains position, normal, UV and tint. Geometry is batched by texture.
export class Batch {
  constructor(){this.groups=new Map();}
  triangle(key,points,uvs,color=[1,1,1]){
    if(!this.groups.has(key))this.groups.set(key,[]);
    const out=this.groups.get(key), n=norm(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    for(let i=0;i<3;i++)out.push(...points[i],...n,...uvs[i],...color);
  }
}
const faces=[
  [[0,0,1],[1,0,1],[1,1,1],[0,1,1]],[[1,0,0],[0,0,0],[0,1,0],[1,1,0]],
  [[1,0,1],[1,0,0],[1,1,0],[1,1,1]],[[0,0,0],[0,0,1],[0,1,1],[0,1,0]],
  [[0,1,1],[1,1,1],[1,1,0],[0,1,0]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]]
];
export function box(batch,m,key,tiles,color=[1,1,1],faceMask=63){
  faces.forEach((f,face)=>{
    if(!(faceMask&(1<<face)))return;
    const pts=f.map(p=>transform(m,p.map(v=>v-.5)).slice(0,3));
    const tile=Array.isArray(tiles)?tiles[face]:tiles;
    let uv=[[0,0],[1,0],[1,1],[0,1]];
    if(typeof tile==='number' && key==='tiles'){
      const x=tile%32,y=Math.floor(tile/32);
      uv=uv.map(([u,v])=>[(x+(u*.998+.001))/32,(y+1-(v*.998+.001))/22]);
    }
    for(const tri of [[0,1,2],[0,2,3]])batch.triangle(key,tri.map(i=>pts[i]),tri.map(i=>uv[i]),color);
  });
}
export function modelGeometry(batch,model,mat,key,pose={},meshName='body',color=[1,1,1]){
  const {pos,uv,bone}=model.refs, range=model.meshes?.[meshName]||[0,pos.length/3];
  const mats=bone?boneMatrices(pose):null;
  const start=range[0], end=start+range[1];
  for(let i=start;i+2<end;i+=3){
    const pts=[],tex=[];
    for(let j=i;j<i+3;j++){
      const local=[pos[j*3],pos[j*3+1],pos[j*3+2]];
      const world=mats?multiply(mat,mats[bone[j]]||identity()):mat;
      pts.push(transform(world,local).slice(0,3));tex.push([uv[j*2],uv[j*2+1]]);
    }
    batch.triangle(key,pts,tex,color);
  }
}
export function mobGeometry(batch,model,mat,key,angles={}){
  const matrices=[];
  for(const node of model.nodes||[]){
    const r=angles[node.name]||[0,0,0];
    const local=multiply(translate(node.t||[0,0,0]),multiply(quat(node.r||[0,0,0,1]),multiply(rotation(r),scaling(node.s||[1,1,1]))));
    const m=multiply(node.parent<0?mat:matrices[node.parent],local);matrices.push(m);
    if(!node.geo)continue;
    const [start,count]=node.geo,{pos,uv}=model.refs;
    for(let i=start;i+2<start+count;i+=3){
      const pts=[],tex=[];
      for(let j=i;j<i+3;j++){pts.push(transform(m,[pos[j*3],pos[j*3+1],pos[j*3+2]]).slice(0,3));tex.push([uv[j*2],uv[j*2+1]]);}
      batch.triangle(key,pts,tex);
    }
  }
}
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 uv; layout(location=3) in vec3 tint;
uniform mat4 vp; uniform mat4 lightVP;
out vec3 N; out vec2 U; out vec3 C; out vec3 P; out vec4 L;
void main(){P=p;N=n;U=uv;C=tint;L=lightVP*vec4(p,1.);gl_Position=vp*vec4(p,1.);}`;
const fragment=`#version 300 es
precision highp float;
in vec3 N; in vec2 U; in vec3 C; in vec3 P; in vec4 L;
uniform sampler2D tex; uniform sampler2D shadowTex; uniform bool lit; uniform vec3 eye; uniform float materialOpacity;
uniform vec3 sunDirection; uniform vec3 ambientColor; uniform float sunPower; uniform float exposure;
uniform float fogDensity; uniform vec3 fogColor; uniform bool filmic;
uniform int pointCount; uniform int shadowQuality; uniform vec3 pointPosition[4]; uniform vec3 pointColor[4]; uniform float pointPower[4];
out vec4 outColor;
void main(){
 vec4 texel=texture(tex,U); if(texel.a<.15)discard;
 vec3 n=normalize(N); if(!gl_FrontFacing)n=-n;
 vec3 sun=normalize(sunDirection); float diffuse=max(dot(n,sun),0.);
 vec3 q=L.xyz/L.w*.5+.5; float shadow=0.;
 if(lit && shadowQuality>0 && q.x>0. && q.x<1. && q.y>0. && q.y<1. && q.z<1.){
   float bias=max(.00065,.0025*(1.-diffuse)); vec2 stepSize=1./vec2(textureSize(shadowTex,0));
   for(int x=-2;x<=2;x++)for(int y=-2;y<=2;y++){
     if(shadowQuality==1 && (abs(x)>1 || abs(y)>1))continue;
     float d=texture(shadowTex,q.xy+vec2(float(x),float(y))*stepSize).r;
     shadow+=q.z-bias>d?1.:0.;
   } shadow/=shadowQuality==1?9.:25.;
 }
 vec3 light=lit ? ambientColor+vec3(.73,.65,.51)*sunPower*diffuse*(1.-shadow*.78) : vec3(.85);
 if(lit)for(int i=0;i<4;i++){if(i>=pointCount)break;
   vec3 delta=pointPosition[i]-P;float dist=length(delta);
   light+=pointColor[i]*pointPower[i]*max(dot(n,normalize(delta)),0.)/(1.+dist*dist*2.);
 }
 vec3 col=pow(max(texel.rgb*C,vec3(0.)),vec3(2.2))*light*exposure;
 if(filmic)col=clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.);
 col=pow(max(col,vec3(0.)),vec3(1./2.2));
 col=mix(col,fogColor,1.-exp(-fogDensity*length(P-eye)));outColor=vec4(col,texel.a*materialOpacity);
}`;
const depthVert=`#version 300 es
layout(location=0) in vec3 p; uniform mat4 vp; void main(){gl_Position=vp*vec4(p,1.);}`;
const depthFrag=`#version 300 es
precision mediump float; void main(){}`;
export const DEFAULT_FRAGMENT=fragment;
export class Renderer {
  constructor(canvas){
    this.canvas=canvas;const gl=this.gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
    if(!gl)throw Error('WebGL 2 is required for this studio.');
    const program=(vs,fs)=>{
      const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
      const p=gl.createProgram();gl.attachShader(p,compile(gl.VERTEX_SHADER,vs));gl.attachShader(p,compile(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);
      if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;
    };
    this.program=program(vertex,fragment);this.defaultProgram=this.program;this.depthProgram=program(depthVert,depthFrag);
    this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    let off=0;[3,3,2,3].forEach((n,i)=>{gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,44,off*4);off+=n;});
    this.textures=new Map();this.textureSources=new Map();this.texture('white',null);
    this.shadow=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.shadow);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,2048,2048,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    for(const [p,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,p,v);
    this.fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.shadow,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    this.lightVP=multiply(ortho(-10,10,-10,10,.1,45),lookAt([-10,18,12],[0,0,0]));
  }
  setFragment(source){
    const gl=this.gl;
    if(!source){if(this.program!==this.defaultProgram)gl.deleteProgram(this.program);this.program=this.defaultProgram;return;}
    const compile=(type,text)=>{const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const err=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(err);}return s;};
    const vs=compile(gl.VERTEX_SHADER,vertex);let fs,p;
    try{
      fs=compile(gl.FRAGMENT_SHADER,source);p=gl.createProgram();gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);
      if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
      if(this.program!==this.defaultProgram)gl.deleteProgram(this.program);this.program=p;
    }catch(e){if(p)gl.deleteProgram(p);throw e;}finally{gl.deleteShader(vs);if(fs)gl.deleteShader(fs);}
  }
  texture(key,image){
    if(image)this.textureSources.set(key,image);
    const gl=this.gl,t=this.textures.get(key)||gl.createTexture();this.textures.set(key,t);gl.bindTexture(gl.TEXTURE_2D,t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    if(image)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    for(const [p,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,p,v);
  }
  render(batch,vp,eye,lit=true,settings={}){
    const gl=this.gl, loc=(p,n)=>gl.getUniformLocation(p,n), matrix=(p,n,m)=>gl.uniformMatrix4fv(loc(p,n),false,new Float32Array(m));
    const draw=()=>{for(const [key,verts] of batch.groups){if(key.includes('\x1f'))continue;gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,verts.length/11);}};
    gl.bindVertexArray(this.vao);gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
    const sun=settings.sunDirection||[-.55,1,.7],shadows=lit&&settings.quality!=='Low';
    this.lightVP=multiply(ortho(-10,10,-10,10,.1,45),lookAt(mul(norm(sun),24),[0,0,0]));
    if(shadows){
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);gl.viewport(0,0,2048,2048);gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depthProgram);matrix(this.depthProgram,'vp',this.lightVP);draw();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const p=this.program;gl.useProgram(p);matrix(p,'vp',vp);matrix(p,'lightVP',this.lightVP);gl.uniform3fv(loc(p,'eye'),eye);gl.uniform1i(loc(p,'lit'),lit?1:0);
    gl.uniform1i(loc(p,'shadowQuality'),shadows?(settings.quality==='Ultra'?2:1):0);
    gl.uniform3fv(loc(p,'sunDirection'),sun);
    gl.uniform3fv(loc(p,'ambientColor'),settings.ambient||[.47,.53,.66]);
    gl.uniform1f(loc(p,'sunPower'),settings.sunPower??1);
    gl.uniform1f(loc(p,'exposure'),settings.exposure??1);
    gl.uniform1f(loc(p,'fogDensity'),settings.fogDensity??0);
    gl.uniform3fv(loc(p,'fogColor'),settings.fogColor||[.2,.22,.25]);
    gl.uniform1i(loc(p,'filmic'),settings.filmic?1:0);
    const lights=(settings.lights||[]).slice(0,4);
    gl.uniform1i(loc(p,'pointCount'),lights.length);
    lights.forEach((l,i)=>{
      gl.uniform3fv(loc(p,'pointPosition['+i+']'),l.pos);
      gl.uniform3fv(loc(p,'pointColor['+i+']'),l.color||[1,1,1]);
      gl.uniform1f(loc(p,'pointPower['+i+']'),l.power??2);
    });
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.shadow);gl.uniform1i(loc(p,'shadowTex'),1);gl.uniform1i(loc(p,'tex'),0);
    const groups=[...batch.groups].filter(([,v])=>v.length).sort(([a],[b])=>Number(a.includes('\x1f'))-Number(b.includes('\x1f')));
    for(const [key,verts] of groups){
      const [texture,alpha]=key.split('\x1f');
      if(alpha!==undefined){gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);}
      else{gl.disable(gl.BLEND);gl.depthMask(true);}
      gl.uniform1f(loc(p,'materialOpacity'),alpha===undefined?1:Number(alpha));
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.textures.get(texture)||this.textures.get('white'));
      gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.DYNAMIC_DRAW);gl.drawArrays(gl.TRIANGLES,0,verts.length/11);
    }
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
}
