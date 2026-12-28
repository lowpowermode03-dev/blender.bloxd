// Editor operations shared by the viewport, timeline and playback.
import {compose,transform,multiply,boneMatrices,bonePivots,sub,norm,dot,add,mul} from './engine.js';
import {BLOCK_SIZE,entity,insertKey,evaluate} from './world.js';
export const opposite=[0,1,2,5,6,3,4,9,10,7,8];
export function mirrorPose(pose){
  const out={};
  for(const [key,v] of Object.entries(pose||{})){
    const i=Number(key),other=Number.isInteger(i)?opposite[i]:key;
    out[other??key]=[v[0],-v[1],-v[2]];
  }return out;
}
export function rigBounds(rig,obj,frame){
  const v=evaluate(obj,frame),m=compose(v.pos,v.rot,v.scale),bones=boneMatrices(v.pose),bounds=new Map();
  const [start,count]=rig.meshes.body,{pos,bone}=rig.refs;
  for(let i=start;i<start+count;i++){
    const id=bone[i],p=transform(multiply(m,bones[id]||bones[0]),[pos[i*3],pos[i*3+1],pos[i*3+2]]);
    if(!bounds.has(id))bounds.set(id,{lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]});
    const b=bounds.get(id);for(let j=0;j<3;j++){b.lo[j]=Math.min(b.lo[j],p[j]);b.hi[j]=Math.max(b.hi[j],p[j]);}
  }return bounds;
}
export function rayBox(origin,dir,b){
  let near=-Infinity,far=Infinity,axis=0,sign=1;
  for(let i=0;i<3;i++){
    if(Math.abs(dir[i])<1e-8){if(origin[i]<b.lo[i]||origin[i]>b.hi[i])return null;continue;}
    const a=(b.lo[i]-origin[i])/dir[i],c=(b.hi[i]-origin[i])/dir[i],n=Math.min(a,c);
    if(n>near){near=n;axis=i;sign=dir[i]>0?-1:1;}far=Math.min(far,Math.max(a,c));
  }
  if(far<Math.max(near,0))return null;
  const normal=[0,0,0];normal[axis]=sign;return {distance:Math.max(0,near),normal};
}
export function setAtFrame(obj,frame,changes){
  if(obj.keys?.length)insertKey(obj,frame,{...evaluate(obj,frame),...changes});
  else Object.assign(obj,changes);
}
export function cameraRotation(pos,target){
  const d=norm(sub(pos,target));return [Math.asin(d[1])*180/Math.PI,Math.atan2(d[0],d[2])*180/Math.PI,0];
}
export function cameraView(obj,frame){
  const v=evaluate(obj,frame),[pitch,yaw]=v.rot.map(x=>x*Math.PI/180),dir=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
  return {eye:v.pos,target:sub(v.pos,dir),fov:v.fov||42};
}
export function shotAt(project,frame){
  const cut=[...(project.cuts||[])].filter(c=>c.frame<=frame).sort((a,b)=>b.frame-a.frame)[0];
  return project.objects.find(o=>o.id===cut?.cameraId&&o.type==='camera'&&o.visible);
}
export function snapBlock(p){return [Math.round(p[0]/BLOCK_SIZE)*BLOCK_SIZE,Math.round(p[1]/BLOCK_SIZE)*BLOCK_SIZE,Math.round(p[2]/BLOCK_SIZE)*BLOCK_SIZE];}
export function parseSceneImport(data){
  if(!data||!Array.isArray(data.blocks))throw Error('Expected a JSON object with a blocks array');
  if(data.blocks.length>20000)throw Error('Import is limited to 20,000 blocks');
  return data.blocks.map((b,i)=>{
    if(!Array.isArray(b.position)||b.position.length!==3||!b.position.every(Number.isFinite))throw Error('Invalid block position at '+i);
    return entity('block',b.name||b.tile||'Block',b.position,{tile:String(b.tile||'stone')});
  });
}
export function parseRecording(data,presets){
  if(!data||!Array.isArray(data.players))throw Error('Expected a JSON object with a players array');
  if(data.players.length>100)throw Error('Import is limited to 100 players');
  return data.players.map((p,i)=>{
    const obj=entity('actor',p.name||'Player '+(i+1),[0,0,0],{preset:presets[p.preset]?p.preset:'bob',scale:[BLOCK_SIZE,BLOCK_SIZE,BLOCK_SIZE]});
    for(const f of (p.frames||[]).slice(0,20000)){
      if(!Number.isFinite(f.frame)||!Array.isArray(f.position)||f.position.length!==3||!f.position.every(Number.isFinite))continue;
      insertKey(obj,Math.max(1,Math.round(f.frame)),{...obj,pos:f.position,rot:Array.isArray(f.rotation)?f.rotation:[0,0,0],pose:f.pose||{}});
    }return obj;
  });
}
export function moveSelection(objects,frame,kind,axis,amount){
  for(const obj of objects){
    const v=evaluate(obj,frame),field=kind==='move'?'pos':kind==='rotate'?'rot':'scale',a=[...v[field]];
    for(let i=0;i<3;i++)if(axis===null||axis===i){
      if(kind==='scale')a[i]=Math.max(.01,a[i]*Math.max(.01,1+amount));
      else a[i]+=amount;
    }
    setAtFrame(obj,frame,{[field]:a});
  }
}
