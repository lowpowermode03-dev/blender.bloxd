import {compose,multiply,identity,quat,scaling,translate,transform} from './engine.js';
function encode(bytes){
  let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
function decode(uri){
  if(!/^data:.*;base64,/.test(uri))throw Error('Only embedded glTF buffers are supported');
  return Uint8Array.from(atob(uri.slice(uri.indexOf(',')+1)),c=>c.charCodeAt(0));
}
export function exportGLTF(batch,sources=new Map()){
  const views=[],accessors=[],primitives=[],chunks=[],materials=[],images=[],textures=[];let offset=0;
  function accessor(values,components,type){
    const a=new Float32Array(values),bytes=new Uint8Array(a.buffer),view=views.length;
    views.push({buffer:0,byteOffset:offset,byteLength:bytes.length,target:34962});
    chunks.push(bytes);offset+=bytes.length;
    const count=a.length/components,acc={bufferView:view,componentType:5126,count,type};
    if(type==='VEC3'&&components===3){
      acc.min=[Infinity,Infinity,Infinity];acc.max=[-Infinity,-Infinity,-Infinity];
      for(let i=0;i<a.length;i++){const k=i%3;acc.min[k]=Math.min(acc.min[k],a[i]);acc.max[k]=Math.max(acc.max[k],a[i]);}
    }
    accessors.push(acc);return accessors.length-1;
  }
  for(const [name,vertices] of batch.groups){
    const p=[],n=[],uv=[],c=[];
    for(let i=0;i<vertices.length;i+=11){p.push(...vertices.slice(i,i+3));n.push(...vertices.slice(i+3,i+6));uv.push(...vertices.slice(i+6,i+8));c.push(...vertices.slice(i+8,i+11));}
    if(!p.length)continue;
    const [texture,alpha]=name.split('\x1f');
    const pbr={baseColorFactor:[1,1,1,alpha===undefined?1:Number(alpha)],metallicFactor:0,roughnessFactor:1},source=sources.get(texture);
    if(source&&typeof document!=='undefined'){
      try{
        const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;canvas.getContext('2d').drawImage(source,0,0);
        images.push({uri:canvas.toDataURL('image/png')});textures.push({source:images.length-1});pbr.baseColorTexture={index:textures.length-1};
      }catch{}
    }
    materials.push({name:texture,doubleSided:true,alphaMode:alpha===undefined?'MASK':'BLEND',alphaCutoff:.15,pbrMetallicRoughness:pbr});
    primitives.push({attributes:{POSITION:accessor(p,3,'VEC3'),NORMAL:accessor(n,3,'VEC3'),TEXCOORD_0:accessor(uv,2,'VEC2'),COLOR_0:accessor(c,3,'VEC3')},mode:4,material:materials.length-1});
  }
  const bytes=new Uint8Array(offset);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  return {asset:{version:'2.0',generator:'blender.bloxd'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives}],
    materials, ...(images.length?{images,textures}:{}),
    buffers:[{byteLength:offset,uri:'data:application/octet-stream;base64,'+encode(bytes)}],bufferViews:views,accessors};
}
export function importGLTF(doc){
  if(doc?.asset?.version!=='2.0')throw Error('Expected glTF 2.0 JSON');
  const buffers=(doc.buffers||[]).map(b=>decode(b.uri||''));
  const types={5120:[1,'getInt8'],5121:[1,'getUint8'],5122:[2,'getInt16'],5123:[2,'getUint16'],5125:[4,'getUint32'],5126:[4,'getFloat32']},sizes={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
  function read(id){
    const a=doc.accessors?.[id],v=doc.bufferViews?.[a?.bufferView],t=types[a?.componentType],n=sizes[a?.type],b=buffers[v?.buffer];
    if(!a||!v||!t||!n||!b||a.sparse||a.count>3000000)throw Error('Unsupported glTF accessor');
    const d=new DataView(b.buffer,b.byteOffset,b.byteLength),start=(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||t[0]*n,out=[];
    for(let i=0;i<a.count;i++){const row=[];for(let j=0;j<n;j++)row.push(d[t[1]](start+i*stride+j*t[0],true));out.push(row);}return out;
  }
  const lines=[];let vi=0,ti=0;
  function node(id,parent,seen=new Set()){
    if(seen.has(id))throw Error('Cyclic glTF nodes');seen=new Set(seen);seen.add(id);
    const n=doc.nodes?.[id];if(!n)return;
    const local=n.matrix||multiply(translate(n.translation||[0,0,0]),multiply(quat(n.rotation||[0,0,0,1]),scaling(n.scale||[1,1,1])));
    const m=multiply(parent,local);
    for(const p of doc.meshes?.[n.mesh]?.primitives||[]){
      if((p.mode??4)!==4||p.attributes?.POSITION==null)continue;
      const pos=read(p.attributes.POSITION),uv=p.attributes.TEXCOORD_0==null?null:read(p.attributes.TEXCOORD_0),idx=p.indices==null?pos.map((_,i)=>i):read(p.indices).map(v=>v[0]),base=vi,texbase=ti;
      for(const v of pos){lines.push('v '+transform(m,v).slice(0,3).join(' '));vi++;}
      if(uv)for(const v of uv){lines.push('vt '+v.slice(0,2).join(' '));ti++;}
      for(let i=0;i+2<idx.length;i+=3)lines.push('f '+idx.slice(i,i+3).map(j=>(base+j+1)+(uv?'/'+(texbase+j+1):'')).join(' '));
    }
    for(const child of n.children||[])node(child,m,seen);
  }
  const roots=doc.scenes?.[doc.scene??0]?.nodes||doc.nodes?.map((_,i)=>i)||[];
  for(const id of roots)node(id,identity());
  if(!vi)throw Error('No supported triangle meshes in glTF');return lines.join('\n');
}
export function embeddedGLTFTexture(doc){
  const i=doc.materials?.find(m=>m.pbrMetallicRoughness?.baseColorTexture)?.pbrMetallicRoughness.baseColorTexture.index;
  const uri=doc.images?.[doc.textures?.[i]?.source]?.uri;
  return typeof uri==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(uri)?uri:null;
}
