import {AvroReader,decodeRuns,blockTileName} from './formats.js';
import {BLOCK_SIZE,entity,insertKey} from './world.js';

// Replay v9 uses a little-endian version prefix and a compressed Avro record.
// The schema is format data. All parsing and rendering code is independent.
export function readAvroRecord(bytes,schema) {
  const r=new AvroReader(bytes), names=new Map(), view=new DataView(r.b.buffer,r.b.byteOffset,r.b.byteLength);
  function register(t){
    if(Array.isArray(t)){t.forEach(register);return;}
    if(!t||typeof t!=='object')return;
    if(t.name)names.set(t.name,t);
    t.fields?.forEach(f=>register(f.type));if(t.items)register(t.items);if(t.values)register(t.values);
  }
  register(schema);
  let budget=12000000;
  function blocks(read){
    const out=[];let n;
    while((n=r.long())!==0){
      if(n<0){n=-n;const size=r.long();if(size<0||size>r.b.length-r.i)throw Error('Invalid Avro block');}
      if(n>2000000||n>budget)throw Error('Replay exceeds the decoding limit');
      for(let i=0;i<n;i++)out.push(read());
    }
    return out;
  }
  function read(t,depth=0){
    if(--budget<0||depth>80)throw Error('Replay exceeds the decoding limit');
    if(Array.isArray(t)){
      const i=r.long();if(i<0||i>=t.length)throw Error('Invalid Avro union');
      const branch=t[i],value=read(branch,depth+1);
      return branch==='null'?null:{[typeof branch==='string'?branch:branch.name||branch.type]:value};
    }
    if(typeof t==='string'){
      if(names.has(t))return read(names.get(t),depth+1);
      if(t==='null')return null;
      if(t==='int'||t==='long')return r.long();
      if(t==='string')return r.string();
      if(t==='bytes')return r.bytes();
      if(t==='boolean')return r.take(1)[0]!==0;
      if(t==='float'||t==='double'){const at=r.i;r.take(t==='float'?4:8);return t==='float'?view.getFloat32(at,true):view.getFloat64(at,true);}
      throw Error('Unsupported Avro type '+t);
    }
    if(t.type==='record'){
      const out=Object.create(null);for(const f of t.fields)out[f.name]=read(f.type,depth+1);return out;
    }
    if(t.type==='array')return blocks(()=>read(t.items,depth+1));
    if(t.type==='map'){
      const out=Object.create(null);
      blocks(()=>{const k=r.string();out[k]=read(t.values,depth+1);return 0;});return out;
    }
    return read(t.type,depth+1);
  }
  const value=read(schema);if(r.i!==r.b.length)throw Error('Replay has trailing bytes');return value;
}
export async function decompressReplay(input,limit=128*1024*1024){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
  if(bytes.length<6||new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0,true)!==9)throw Error('Only Bloxd replay version 9 is supported');
  if(typeof DecompressionStream==='undefined')throw Error('This browser cannot decompress replays');
  const data=bytes.subarray(4),format=data[0]===31&&data[1]===139?'gzip':
    (data[0]&15)===8&&((data[0]<<8)+data[1])%31===0?'deflate':'deflate-raw';
  const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks=[];let size=0;
  try{
    for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;
      if(size>limit){await reader.cancel();throw Error('Replay exceeds the decompression limit');}chunks.push(value);}
  }catch(e){throw Error('Replay decompression failed: '+e.message);}
  const out=new Uint8Array(size);let at=0;for(const c of chunks){out.set(c,at);at+=c.length;}return out;
}
export async function readNativeReplay(input,schema){
  return readAvroRecord(await decompressReplay(input),schema);
}
export function replayPlayers(replay,fps=24,tickRate=20){
  if(!Array.isArray(replay.ticks)||!Number.isFinite(tickRate)||tickRate<=0)throw Error('Invalid replay timing');
  const states=new Map(),players=new Map(),radToDeg=180/Math.PI;
  const vec=v=>Array.isArray(v)&&v.length>=3&&v.slice(0,3).every(n=>Number.isFinite(n)&&Math.abs(n)<1e9);
  replay.ticks.forEach((tick,index)=>{
    for(const [id,deltas] of Object.entries(tick.entities||{})){
      const state=states.get(id)||{};states.set(id,state);
      let changed=false;
      for(const d of deltas){
        if(!d.v)continue;
        const kind=Object.keys(d.v)[0];if(['EV_armour','EV_cosmetics','EV_other'].includes(kind))continue;
        state[d.i]=d.v[kind]?.x;if([0,1,2,3,8].includes(d.i))changed=true;
      }
      if(state[0]!=='Player'||!vec(state[2])||!changed)continue;
      if(!players.has(id)){
        if(players.size>=100)throw Error('Replay exceeds 100 players');
        players.set(id,entity('actor',String(state[1]||id),state[2].slice(0,3).map(n=>n*BLOCK_SIZE),
          {preset:'bob',scale:[BLOCK_SIZE,BLOCK_SIZE,BLOCK_SIZE]}));
      }
      const o=players.get(id),pos=state[2].slice(0,3).map(n=>n*BLOCK_SIZE);
      const yaw=vec(state[3])?state[3][1]*radToDeg:0,pitch=Number.isFinite(state[8])?state[8]*radToDeg:0;
      const frame=Math.max(1,Math.round(index/tickRate*fps)+1);
      if(frame>100000)throw Error('Replay duration exceeds the import limit');
      if(o.keys.length>20000)throw Error('Replay exceeds the keyframe limit');
      insertKey(o,frame,{...o,pos,rot:[pitch,yaw,0]});
    }
  });
  if(!players.size)throw Error('No player tracks found in this replay');
  return [...players.values()];
}
export function replayTerrain(replay,names,tiles,limit=20000){
  const objects=[],cache=new Map(),unknown=new Set();
  for(const chunk of replay.initialChunks||[]){
    if(!Array.isArray(chunk.chunkPos)||chunk.chunkPos.length!==3)continue;
    const blocks=decodeRuns(chunk.rle);
    for(let i=0;i<blocks.length;i++){
      const id=blocks[i];if(id===0||id===1)continue;
      if(!cache.has(id))cache.set(id,blockTileName(names[id],tiles));
      const tile=cache.get(id);if(!tile){unknown.add(id);continue;}
      if(objects.length>=limit)throw Error('Replay terrain exceeds '+limit+' blocks');
      const local=[Math.floor(i/1024),Math.floor(i/32)%32,i%32];
      const pos=local.map((n,k)=>(chunk.chunkPos[k]*32+n)*BLOCK_SIZE);
      objects.push(entity('block',names[id]||tile,pos,{tile,nativeBlockId:id}));
    }
  }
  return {objects,unknown:[...unknown]};
}
