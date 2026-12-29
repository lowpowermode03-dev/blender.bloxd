import {Batch,box,compose,multiply,identity,modelGeometry,mobGeometry,transform,sampleClip,boneMatrices,translate,bonePivots} from './engine.js';
import {channelValue,setChannel,curveValue,channelsFor} from './curves.js';
import {objectMatrix} from './scene-graph.js';
import {drawBlockMap} from './block-map.js';
export const uid=()=>globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2);
export const BLOCK_SIZE=.72;
export const PLAYER_SCALE=BLOCK_SIZE;
// The first release used a 1.65 scale for newly created players.
export function migrateProject(project){
  if(project.scaleRevision===2)return project;
  for(const o of project.objects||[]){
    if(o.type!=='actor')continue;
    const fix=s=>Array.isArray(s)&&s.every(v=>Math.abs(v-1.65)<.001)?[PLAYER_SCALE,PLAYER_SCALE,PLAYER_SCALE]:s;
    o.scale=fix(o.scale);
    for(const k of o.keys||[])k.scale=fix(k.scale);
  }
  project.scaleRevision=2;return project;
}
export function entity(type,name,pos=[0,0,0],extra={}){
  return {id:uid(),type,name,pos:[...pos],rot:[0,0,0],scale:[1,1,1],visible:true,pose:{},keys:[],...extra};
}
const hash=(x,z,n=0)=>{const v=Math.sin(x*127.1+z*311.7+n*74.7)*43758.5453;return v-Math.floor(v);};
export function initialProject(){
  const hero=entity('actor','Bob · Explorer',[0,0,.15],{preset:'bob',scale:[PLAYER_SCALE,PLAYER_SCALE,PLAYER_SCALE],pose:{2:[0,-12,0],3:[-12,0,16],5:[8,0,-16]}});
  const objects=[
    hero,entity('terrain','Floating island'),entity('tree','Pine grove',[-2.25,0,-1.35]),
    entity('tree','Satellite pine',[2.15,0,-1.65],{scale:[.76,.76,.76]}),
    entity('lights','Lantern posts'),entity('flowers','Wildflowers')
  ];
  return {version:1,scaleRevision:2,name:'Aurora Outpost',fps:24,end:120,frame:1,selected:hero.id,objects};
}
export function evaluate(obj,frame){
  if(!obj.keys?.length)return obj;
  const keys=[...obj.keys].sort((a,b)=>a.frame-b.frame);
  const exact=keys.find(k=>k.frame===frame);if(exact)return {...obj,...exact};
  let a=keys[0],b=keys.at(-1);
  if(frame<=a.frame)return {...obj,...a};
  if(frame>=b.frame)return {...obj,...b};
  for(let i=1;i<keys.length;i++)if(frame<=keys[i].frame){a=keys[i-1];b=keys[i];break;}
  let t=(frame-a.frame)/(b.frame-a.frame);t=t*t*(3-2*t);
  const blend=(x,y)=>x.map((v,i)=>v+(y[i]-v)*t), pose={};
  for(const k of new Set([...Object.keys(a.pose||{}),...Object.keys(b.pose||{})])){
    pose[k]=blend(a.pose?.[k]||[0,0,0],b.pose?.[k]||[0,0,0]);
  }
  const extra={};
  for(const k of ['power','fov']){
    const x=a[k]??obj[k],y=b[k]??obj[k];
    if(Number.isFinite(x)&&Number.isFinite(y))extra[k]=x+(y-x)*t;
  }
  const ac=a.color||obj.color,bc=b.color||obj.color;
  if(Array.isArray(ac)&&Array.isArray(bc))extra.color=blend(ac,bc);
  for(const k of ['visible','tile'])if(a[k]!==undefined)extra[k]=a[k];
  const result={...obj,pos:blend(a.pos,b.pos),rot:blend(a.rot,b.rot),scale:blend(a.scale,b.scale),pose,...extra};
  for(const channel of channelsFor(a,b))setChannel(result,channel,curveValue(a,b,channel,frame));
  return result;
}
export function insertKey(obj,frame,value=obj){
  const key={frame,pos:[...value.pos],rot:[...value.rot],scale:[...value.scale],pose:JSON.parse(JSON.stringify(value.pose||{}))};
  const curves=value.curves||obj.keys?.find(k=>k.frame===frame)?.curves;
  if(curves)key.curves=structuredClone(curves);
  for(const field of ['power','fov','color','visible','tile'])if(value[field]!==undefined)key[field]=structuredClone(value[field]);
  obj.keys=(obj.keys||[]).filter(k=>k.frame!==frame);obj.keys.push(key);obj.keys.sort((a,b)=>a.frame-b.frame);
}
export function applyClip(obj,clip,start,end){
  if(!clip)return;
  obj.keys=[];
  for(let f=start;f<=end;f+=2){
    const pose=sampleClip(clip,(f-start)/24);
    insertKey(obj,f,{...obj,pose});
  }
  if(obj.keys.at(-1).frame!==end)insertKey(obj,end,{...obj,pose:sampleClip(clip,(end-start)/24)});
}
export function buildWorld(project,resources,showGrid=true,helpers=true){
  const batch=new Batch(),bounds=new Map(),tile=n=>resources.blockTile(n);
  const grass=[tile('grass_block_side'),tile('grass_block_side'),tile('grass_block_side'),tile('grass_block_side'),tile('grass_top'),tile('dirt')];
  const stone=tile('stone'),dirt=tile('dirt'),log=tile('log_pine'),leaf=tile('leaves_pine')||tile('grass_top'),glow=tile('glowstone');
  const cube=(m,p,s,t,c=[1,1,1])=>box(batch,multiply(m,compose(p,[0,0,0],s)),'tiles',t,c);
  if(showGrid){
    const m=identity(),col=[.33,.36,.47];
    for(let i=-18;i<=18;i++){
      box(batch,compose([i,-2.22,0],[0,0,0],[.009,.004,36]),'white',0,col);
      box(batch,compose([0,-2.22,i],[0,0,0],[36,.004,.009]),'white',0,col);
    }
  }
  const matrices=new Map();
  for(const obj of project.objects){
    if(!obj.visible)continue;
    const value=evaluate(obj,project.frame);
    let m=objectMatrix(project,obj,evaluate,matrices);
    if(obj.type==='item'&&obj.parentActor){
      const parent=project.objects.find(o=>o.id===obj.parentActor&&o.type==='actor');
      if(parent){
        if(!parent.visible)continue;
        const p=evaluate(parent,project.frame),i=obj.hand==='left'?4:6;
        const hand=[...bonePivots[i]];hand[1]-=.24;hand[2]+=.10;
        const parentMatrix=objectMatrix(project,parent,evaluate,matrices);
        m=multiply(parentMatrix,multiply(boneMatrices(p.pose)[i],multiply(translate(hand),m)));
      }
    }
    const before=new Map([...batch.groups].map(([k,v])=>[k,v.length]));
    if(obj.type==='blockmap'&&obj.mapData){
      drawBlockMap(batch,obj.mapData,m,resources);
    } else if(obj.type==='terrain'){
      const s=.72;
      for(let x=-5;x<=5;x++)for(let z=-4;z<=4;z++){
        const r=(x/5.2)**2+(z/4.25)**2;
        if(r>1+hash(x,z)*.18)continue;
        const shade=.90+hash(x,z,1)*.10, tint=[shade,shade,shade];
        let surface=grass;
        if(z>=1&&Math.abs(x)<=1&&hash(x,z,4)>.16)surface=tile(hash(x,z,5)>.5?'stonebrick':'stonebrick_mossy');
        if(x>=-4&&x<=-3&&z>=1&&z<=2)surface=tile('Water');
        if(!(project.removedCells||[]).includes(x+','+z))cube(m,[x*s,-s/2,z*s],[s,s,s],surface,tint);
        const depth=Math.max(1,Math.round((1-r)*2+hash(x,z,2)*1.5));
        for(let y=1;y<=depth;y++){
          if((y+1)*s>2.12)break;
          cube(m,[x*s,-s*(y+.5),z*s],[s,s,s],y===1?dirt:stone,tint);
        }
      }
    } else if(obj.type==='tree'){
      for(let y=0;y<4;y++)cube(m,[0,.24+y*.46,0],[.42,.47,.42],log);
      for(let level=0;level<4;level++){
        const radius=3-level, y=1.10+level*.46, s=.38;
        for(let x=-radius;x<=radius;x++)for(let z=-radius;z<=radius;z++){
          if(Math.abs(x)+Math.abs(z)>radius+1 || (Math.abs(x)+Math.abs(z)>radius && hash(x,z,level)<.32))continue;
          const v=.78+.22*hash(x,z,level+7);
          cube(m,[x*s,y,z*s],[s,s*1.25,s],leaf,[v,v,v]);
        }
      }
      cube(m,[0,2.78,0],[.4,.42,.4],leaf);
    } else if(obj.type==='lights'){
      for(const x of [-2.75,2.75]){
        cube(m,[x,.09,1.35],[.48,.18,.48],stone);
        cube(m,[x,.49,1.35],[.18,.68,.18],log);
        cube(m,[x,.91,1.35],[.38,.32,.38],glow);
        cube(m,[x,1.11,1.35],[.46,.10,.46],stone);
      }
    } else if(obj.type==='flowers'){
      const flower=tile('poppy')||tile('red_flower')||106, yellow=tile('dandelion')||7;
      for(let i=0;i<22;i++){
        const x=(hash(i,2)-.5)*6.4,z=(hash(i,5)-.5)*4.5;
        if(Math.abs(x)<1.35 || (x/3.8)**2+(z/2.7)**2>.85)continue;
        cube(m,[x,.14,z],[.065,.28,.065],tile('grass_top'));
        cube(m,[x,.30,z],[.20,.14,.20],i%2?flower:yellow);
      }
    } else if(obj.type==='camera' || obj.type==='light'){
      if(helpers){
        const color=obj.type==='camera'?[.29,.55,.8]:[1,.72,.28];
        const bar=(p,s)=>box(batch,multiply(m,compose(p,[0,0,0],s)),'white',0,color);
        if(obj.type==='camera'){
          bar([0,0,0],[.42,.28,.3]);bar([0,0,-.24],[.24,.19,.2]);
          for(const x of [-.34,.34])for(const y of [-.23,.23]){
            bar([x,y,-.5],[.035,.035,.4]);
          }
        }else{
          bar([0,0,0],[.22,.22,.22]);
          for(let i=0;i<3;i++){const s=[.035,.035,.035];s[i]=.62;bar([0,0,0],s);}
        }
      }
    } else if(obj.type==='mesh'){
      const res=resources.models.get(obj.asset);
      if(res)modelGeometry(batch,res.model,m,res.key);
    } else if(obj.type==='text'||obj.type==='picture'){
      const key=obj.surfaceKey||'white',w=obj.width||1.5,h=obj.height||.6;
      const p=[[-w/2,0,0],[w/2,0,0],[w/2,h,0],[-w/2,h,0]].map(v=>transform(m,v).slice(0,3));
      batch.triangle(key,[p[0],p[1],p[2]],[[0,1],[1,1],[1,0]]);
      batch.triangle(key,[p[0],p[2],p[3]],[[0,1],[1,0],[0,0]]);
    } else if(obj.type==='actor'){
      modelGeometry(batch,resources.rig,m,obj.texture||'white',value.pose);
      // Optional rigid cosmetic meshes use the same skeleton and skin atlas.
      const config=obj.appearance||resources.data.presets[obj.preset]||{};
      const meshes=new Map((obj.attachments||[]).map(name=>[name,[1,1,1]]));
      for(const slot of ['skin','head','eyebrows','eyes','body','legs','shoes','hat','back','hands']){
        const id=config[slot];
        const item=resources.itemsById[id];
        for(const a of item?.[3]||[]){
          const tint=Array.isArray(a[4])&&a[4].length===3&&a[4].every(Number.isFinite)?a[4].map(v=>Math.max(0,Math.min(255,v))/255):[1,1,1];
          meshes.set(a[0]+'|'+a[1],tint);
        }
      }
      for(const [mesh,tint] of meshes)if(Object.hasOwn(resources.rig.meshes||{},mesh))
        modelGeometry(batch,resources.rig,m,'models',value.pose,mesh,tint);
    } else if(obj.type==='block'){
      const t=tile(obj.tile),material=obj.tile==='grass_block_side'?grass:t;
      const part=(p,s)=>box(batch,multiply(m,compose(p,[0,0,0],s)),'tiles',material);
      if(obj.shape==='slab')part([0,.18,0],[.72,.36,.72]);
      else if(obj.shape==='stairs'){part([0,.18,0],[.72,.36,.72]);part([0,.54,-.18],[.72,.36,.36]);}
      else if(obj.shape==='pane')part([0,.36,0],[.08,.72,.72]);
      else if(obj.shape==='fence'){part([0,.36,0],[.18,.72,.18]);part([0,.47,0],[.72,.12,.12]);part([0,.23,0],[.72,.10,.10]);}
      else part([0,.36,0],[.72,.72,.72]);
    } else if(obj.type==='mob'||obj.type==='item'){
      const res=resources.models.get(obj.asset);
      if(res){
        const {lo,hi,model,key}=res, size=Math.max(...hi.map((v,i)=>v-lo[i]))||1, factor=obj.type==='mob'?BLOCK_SIZE:(obj.type==='item'&&obj.parentActor ? .65 : .72)/size;
        const center=[(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2];
        const local=multiply(m,multiply(compose([0,0,0],[0,0,0],[factor,factor,factor]),compose(center.map(v=>-v),[0,0,0],[1,1,1])));
        if(model.nodes)mobGeometry(batch,model,local,key,value.pose);else modelGeometry(batch,model,local,key);
      }
    }
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(const [k,v] of batch.groups)for(let i=before.get(k)||0;i<v.length;i+=11)for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],v[i+j]);hi[j]=Math.max(hi[j],v[i+j]);}
    if(Number.isFinite(lo[0]))bounds.set(obj.id,{lo,hi});
    const opacity=Math.max(0,Math.min(1,obj.opacity??1)),tint=obj.tint||[1,1,1];
    if(opacity<1||tint.some(v=>v!==1)){
      for(const [key,verts] of [...batch.groups]){
        if(key.includes('\x1f'))continue;
        const start=before.get(key)||0;
        for(let i=start;i<verts.length;i+=11)for(let c=0;c<3;c++)verts[i+8+c]*=tint[c]??1;
        if(opacity<1&&verts.length>start){
          const moved=verts.splice(start),dest=key+'\x1f'+opacity;
          if(!batch.groups.has(dest))batch.groups.set(dest,[]);const out=batch.groups.get(dest);
          for(let i=0;i<moved.length;i++)out.push(moved[i]);
        }
      }
    }
  }
  return {batch,bounds};
}
