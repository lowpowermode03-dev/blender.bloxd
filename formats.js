// Readers for the Avro-encoded Bloxd schematic format and decoded replay exports.
import {BLOCK_SIZE,entity,insertKey} from './world.js';
export class AvroReader {
  constructor(input){this.b=input instanceof Uint8Array?input:new Uint8Array(input);this.i=0;}
  take(n){if(!Number.isSafeInteger(n)||n<0||this.i+n>this.b.length)throw Error('Truncated data');const b=this.b.subarray(this.i,this.i+n);this.i+=n;return b;}
  long(){
    let n=0n;
    for(let j=0;j<10;j++){const b=this.take(1)[0];n|=BigInt(b&127)<<BigInt(j*7);if(!(b&128)){const v=(n>>1n)^(-(n&1n));const x=Number(v);if(!Number.isSafeInteger(x))throw Error('Integer out of range');return x;}}
    throw Error('Invalid Avro integer');
  }
  bytes(){return this.take(this.long());}
  string(){return new TextDecoder().decode(this.bytes());}
  array(read,limit=100000){
    const out=[];let n;
    while((n=this.long())!==0){if(n<0){n=-n;this.long();}if(n>limit-out.length)throw Error('Array exceeds import limit');for(let j=0;j<n;j++)out.push(read());}
    return out;
  }
}
export function decodeRuns(bytes){
  let i=0,at=0;const blocks=new Uint32Array(32768);
  const read=()=>{let v=0;for(let j=0;j<5;j++){if(i>=bytes.length)throw Error('Truncated block run');const b=bytes[i++];v+=(b&127)*2**(7*j);if(!(b&128))return v;}throw Error('Invalid block run');};
  while(i<bytes.length){const count=read(),id=read();if(count<1||count>blocks.length-at||id>0xffffffff)throw Error('Invalid block run length');blocks.fill(id,at,at+count);at+=count;}
  if(at!==blocks.length)throw Error('Incomplete chunk');return blocks;
}
export function readSchematic(bytes,maxChunks=4096){
  const r=new AvroReader(bytes),header=r.b[0]===4&&r.b[1]===0&&r.b[2]===0&&r.b[3]===0;
  if(header)r.take(4);
  const name=r.string(),origin=[r.long(),r.long(),r.long()],size=[r.long(),r.long(),r.long()];
  if(size.some(n=>n<1||n>100000))throw Error('Invalid schematic dimensions');
  const chunks=r.array(()=>({pos:[r.long(),r.long(),r.long()],blocks:decodeRuns(r.bytes())}),maxChunks);
  return {name,origin,size,chunks,header};
}
const aliases={
  'grass block':'grass_block_side','sandstone':'sandstone_normal','dirt':'dirt','messy dirt':'coarse_dirt',
  'lapis lazuli ore':'lapis_ore','block of coal':'coal_block','block of iron':'iron_block','block of gold':'gold_block',
  'block of lapis lazuli':'lapis_block','block of emerald':'emerald_block',
  'smooth stone':'smooth_stone','water':'Water','lava':'Lava'
};
export function blockTileName(name,tiles){
  if(!name)return null;
  const lower=name.toLowerCase(),norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  const direct=aliases[lower]||name;
  if(tiles.includes(direct))return direct;
  const normalized=new Map(tiles.map(t=>[norm(t),t]));
  if(normalized.has(norm(direct)))return normalized.get(norm(direct));
  const parts=lower.split(' ');
  const candidates=[parts.reverse().join('_'),lower.replace(/ (log|wood planks|ore)$/,' $1').replaceAll(' ','_'),
    'log_'+lower.replace(/ log$/,''),'planks_'+lower.replace(/ wood planks$/,''),
    'wool_colored_'+lower.replace(/ wool$/,''),'stone_'+lower,'stone_'+lower.replace(/^smooth /,'')+'_smooth'];
  for(const c of candidates)if(normalized.has(norm(c)))return normalized.get(norm(c));
  return null;
}
export function schematicObjects(schem,names,tiles,limit=20000){
  const objects=[],unknown=new Set(),cache=new Map();
  for(const chunk of schem.chunks){
    for(let i=0;i<32768;i++){
      const x=chunk.pos[0]*32+Math.floor(i/1024),y=chunk.pos[1]*32+Math.floor(i/32)%32,z=chunk.pos[2]*32+i%32;
      const p=[x,y,z].map((v,k)=>v-schem.origin[k]);
      if(p.some((v,k)=>v<0||v>=schem.size[k]))continue;
      const id=chunk.blocks[i];if(id===0||id===1)continue;
      if(!cache.has(id))cache.set(id,blockTileName(names[id],tiles));
      const tile=cache.get(id);if(!tile){unknown.add(id);continue;}
      if(objects.length>=limit)throw Error('Schematic exceeds '+limit+' visible blocks; split it into smaller files');
      objects.push(entity('block',names[id]||tile,p.map(v=>v*BLOCK_SIZE),{tile,nativeBlockId:id}));
    }
  }
  return {objects,unknown:[...unknown]};
}
// Accepts a decoded replay export with explicit player snapshots. Raw replay
// versions require their own binary schema and are rejected with a useful error.
export function decodedReplayObjects(data,presets,fps=24){
  if(!data||!Array.isArray(data.ticks))throw Error('Expected a decoded replay with ticks');
  const actors=new Map(),rate=Number(data.meta?.tickRate||data.meta?.ticksPerSecond||20);
  if(!Number.isFinite(rate)||rate<=0)throw Error('Invalid replay tick rate');
  for(let i=0;i<data.ticks.length;i++){
    const tick=data.ticks[i],t=Number.isFinite(tick.tick)?tick.tick:i;
    for(const p of (tick.players||[])){
      const id=p.id??p.name,pos=p.position||p.pos;
      if(id==null||!Array.isArray(pos)||pos.length!==3||!pos.every(Number.isFinite))continue;
      if(!actors.has(id))actors.set(id,entity('actor',String(p.name||id),pos,{preset:presets[p.preset]?p.preset:'bob',scale:[BLOCK_SIZE,BLOCK_SIZE,BLOCK_SIZE]}));
      const o=actors.get(id),yaw=Number(p.yaw)||0,pitch=Number(p.pitch)||0;
      insertKey(o,Math.max(1,Math.round(t/rate*fps)+1),{...o,pos,rot:[pitch,yaw,0],pose:p.pose||{}});
    }
  }
  if(!actors.size)throw Error('No supported player snapshots found in replay ticks');
  return [...actors.values()];
}
