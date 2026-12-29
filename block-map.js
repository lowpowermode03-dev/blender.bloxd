import {BLOCK_SIZE,entity} from './world.js';
import {blockTileName} from './formats.js';
import {Batch,box,compose,transform,cross,norm} from './engine.js';

// Chunk runs retain native IDs. The map remains a single movable scene object.
export function createBlockMap(schem,names,tiles,{worldOrigin=false,limit=2000000}={}){
  const palette={},cache=new Map(),chunks=[],unknown=new Set();let count=0;
  for(const chunk of schem.chunks){
    const runs=[];let start=-1,last=0,length=0;
    const flush=()=>{if(length)runs.push(start,length,last);length=0;};
    for(let i=0;i<32768;i++){
      const id=chunk.blocks[i];
      const xyz=[chunk.pos[0]*32+Math.floor(i/1024),chunk.pos[1]*32+Math.floor(i/32)%32,chunk.pos[2]*32+i%32];
      const inside=xyz.every((v,k)=>v>=schem.origin[k]&&v<schem.origin[k]+schem.size[k]);
      if(id<=1||!inside){flush();continue;}
      if(!cache.has(id))cache.set(id,blockTileName(names[id],tiles));
      const tile=cache.get(id);
      if(!tile){unknown.add(id);flush();continue;}
      palette[id]=tile;
      if(++count>limit)throw Error('Map exceeds '+limit+' mapped blocks');
      if(length&&last===id&&start+length===i)length++;
      else{flush();start=i;last=id;length=1;}
    }
    flush();if(runs.length)chunks.push({pos:[...chunk.pos],runs});
  }
  if(!count)throw Error('Map has no supported blocks');
  const pos=worldOrigin?schem.origin.map(v=>v*BLOCK_SIZE):[0,0,0];
  return {object:entity('blockmap',schem.name||'Bloxd map',pos,{
    mapData:{origin:[...schem.origin],size:[...schem.size],palette,chunks,count}
  }),unknown:[...unknown]};
}

const directions=[[0,0,1],[0,0,-1],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0]];
const surfaceCache=new WeakMap();
const geometryCache=new WeakMap();
export function mapSurfaces(data){
  if(surfaceCache.has(data))return surfaceCache.get(data);
  const chunks=new Map(),surfaces=[];
  for(const c of data.chunks){
    const a=new Uint32Array(32768);
    for(let j=0;j<c.runs.length;j+=3){
      const [start,len,id]=c.runs.slice(j,j+3);
      if(!Number.isInteger(start)||!Number.isInteger(len)||start<0||len<1||start+len>32768)throw Error('Invalid map run');
      a.fill(id,start,start+len);
    }
    chunks.set(c.pos.join(','),a);
  }
  function at(x,y,z){
    const cx=Math.floor(x/32),cy=Math.floor(y/32),cz=Math.floor(z/32);
    const a=chunks.get(cx+','+cy+','+cz);
    return a?.[(x-cx*32)*1024+(y-cy*32)*32+z-cz*32]||0;
  }
  const translucent=id=>/water|glass|ice|lava/i.test(data.palette[id]||'');
  for(const c of data.chunks){
    for(let j=0;j<c.runs.length;j+=3){
      const [start,len,id]=c.runs.slice(j,j+3);
      for(let i=start;i<start+len;i++){
        const p=[c.pos[0]*32+Math.floor(i/1024),c.pos[1]*32+Math.floor(i/32)%32,c.pos[2]*32+i%32];
        let mask=0;
        directions.forEach((d,f)=>{
          const neighbor=at(p[0]+d[0],p[1]+d[1],p[2]+d[2]);
          if(!neighbor||(translucent(neighbor)&&neighbor!==id))mask|=1<<f;
        });
        if(mask){surfaces.push({pos:p.map((v,k)=>(v-data.origin[k])*BLOCK_SIZE),id,mask});
          if(surfaces.length>300000)throw Error('Map exceeds 300,000 visible blocks');}
      }
    }
  }
  surfaceCache.set(data,surfaces);return surfaces;
}
export function drawBlockMap(batch,data,m,resources){
  let geometry=geometryCache.get(data);
  if(!geometry){
    geometry=new Batch();const tile=n=>resources.blockTile(n);
    for(const s of mapSurfaces(data)){
      const name=data.palette[s.id],side=tile(name);
      const faces=name==='grass_block_side'?[side,side,side,side,tile('grass_top'),tile('dirt')]:side;
      const local=compose([s.pos[0],s.pos[1]+BLOCK_SIZE/2,s.pos[2]],[0,0,0],[BLOCK_SIZE,BLOCK_SIZE,BLOCK_SIZE]);
      box(geometry,local,'tiles',faces,[1,1,1],s.mask);
    }
    geometryCache.set(data,geometry);
  }
  const cols=[[m[0],m[1],m[2]],[m[4],m[5],m[6]],[m[8],m[9],m[10]]];
  const normalCols=[cross(cols[1],cols[2]),cross(cols[2],cols[0]),cross(cols[0],cols[1])];
  const det=cols[0].reduce((s,v,i)=>s+v*normalCols[0][i],0);
  const simple=m[0]===1&&m[5]===1&&m[10]===1&&[1,2,4,6,8,9].every(i=>m[i]===0);
  for(const [key,verts] of geometry.groups){
    if(!batch.groups.has(key))batch.groups.set(key,[]);
    const out=batch.groups.get(key);
    for(let i=0;i<verts.length;i+=11){
      if(simple){out.push(verts[i]+m[12],verts[i+1]+m[13],verts[i+2]+m[14],...verts.slice(i+3,i+11));continue;}
      const p=transform(m,verts.slice(i,i+3)),n=norm([0,1,2].map(k=>
        (normalCols[0][k]*verts[i+3]+normalCols[1][k]*verts[i+4]+normalCols[2][k]*verts[i+5])*(det<0?-1:1)));
      out.push(...p.slice(0,3),...n,...verts.slice(i+6,i+11));
    }
  }
}
export function expandBlockMap(data,limit=20000){
  if(data.count>limit)throw Error('Individual editing is limited to '+limit+' blocks');
  const objects=[];
  for(const c of data.chunks)for(let j=0;j<c.runs.length;j+=3){
    const [start,len,id]=c.runs.slice(j,j+3);
    for(let i=start;i<start+len;i++){
      if(objects.length>=limit)throw Error('Individual block limit exceeded');
      const p=[Math.floor(i/1024),Math.floor(i/32)%32,i%32].map((v,k)=>(c.pos[k]*32+v-data.origin[k])*BLOCK_SIZE);
      objects.push(entity('block',data.palette[id]||'Block',p,{tile:data.palette[id],nativeBlockId:id}));
    }
  }
  return objects;
}
// Coordinates are measured in blocks from the schematic origin.
export function editMapCell(data,point,tile){
  if(point.length!==3||point.some((v,i)=>!Number.isInteger(v)||v<0||v>=data.size[i]))
    throw Error('Coordinates must be inside the map dimensions');
  const next=structuredClone(data),p=point.map((v,i)=>v+data.origin[i]);
  const cp=p.map(v=>Math.floor(v/32)),local=p.map((v,i)=>v-cp[i]*32);
  const index=local[0]*1024+local[1]*32+local[2];
  let chunk=next.chunks.find(c=>c.pos.every((v,i)=>v===cp[i]));
  if(!chunk){chunk={pos:cp,runs:[]};next.chunks.push(chunk);}
  const cells=new Uint32Array(32768);
  for(let j=0;j<chunk.runs.length;j+=3){const [start,len,id]=chunk.runs.slice(j,j+3);cells.fill(id,start,start+len);}
  let id=0;
  if(tile){
    const found=Object.entries(next.palette).find(([,name])=>name===tile);
    if(found)id=Number(found[0]);
    else{
      id=2;while(Object.hasOwn(next.palette,id))id++;
      next.palette[id]=tile;
    }
  }
  if(!cells[index]&&id)next.count++;
  if(cells[index]&&!id)next.count--;
  if(next.count>2000000)throw Error('Map exceeds 2,000,000 mapped blocks');
  cells[index]=id;chunk.runs=[];
  for(let i=0;i<cells.length;){
    const v=cells[i],start=i;while(i<cells.length&&cells[i]===v)i++;
    if(v)chunk.runs.push(start,i-start,v);
  }
  if(!chunk.runs.length)next.chunks=next.chunks.filter(c=>c!==chunk);
  mapSurfaces(next);
  return next;
}
