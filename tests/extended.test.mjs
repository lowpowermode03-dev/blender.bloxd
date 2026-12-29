import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateSync,deflateRawSync,gzipSync} from 'node:zlib';
import {readAvroRecord,readNativeReplay,replayPlayers,replayTerrain} from '../replay-v9.js';
import {splitSnapshot,SnapshotReceiver} from '../remote-session.js';
import {DEFAULT_SCENE_WGSL,SceneGPU} from '../webgpu-scene.js';
const schema=JSON.parse(readFileSync(new URL('../replay-v9-schema.json',import.meta.url)));
function encode(root,value){
  const out=[],names=new Map();
  function reg(t){if(Array.isArray(t)){t.forEach(reg);return;}if(!t||typeof t!=='object')return;
    if(t.name)names.set(t.name,t);t.fields?.forEach(f=>reg(f.type));if(t.items)reg(t.items);if(t.values)reg(t.values);}
  reg(root);
  function integer(n){let v=BigInt(n<0?-2*n-1:2*n);while(v>=128n){out.push(Number(v&127n)|128);v>>=7n;}out.push(Number(v));}
  function bytes(b){integer(b.length);for(const x of b)out.push(x);}
  function write(t,v){
    if(Array.isArray(t)){
      let index=v==null?t.findIndex(x=>x==='null'):t.findIndex(x=>typeof x==='object'&&Object.hasOwn(v,x.name||x.type));
      if(index<0)index=0;integer(index);const b=t[index];write(b,v?.[b?.name||b?.type]??null);return;
    }
    if(typeof t==='string'){
      if(names.has(t)){write(names.get(t),v);return;}
      if(t==='null')return;
      if(t==='int'||t==='long'){integer(v||0);return;}
      if(t==='boolean'){out.push(v?1:0);return;}
      if(t==='string'){bytes(new TextEncoder().encode(v||''));return;}
      if(t==='bytes'){bytes(v||[]);return;}
      if(t==='float'||t==='double'){const b=new Uint8Array(t==='float'?4:8),d=new DataView(b.buffer);
        if(t==='float')d.setFloat32(0,v||0,true);else d.setFloat64(0,v||0,true);out.push(...b);return;}
      throw Error(t);
    }
    if(t.type==='record'){for(const f of t.fields)write(f.type,v?.[f.name]);return;}
    if(t.type==='array'){if(v?.length){integer(v.length);for(const x of v)write(t.items,x);}integer(0);return;}
    if(t.type==='map'){const entries=Object.entries(v||{});if(entries.length){integer(entries.length);for(const [k,x] of entries){write('string',k);write(t.values,x);}}integer(0);return;}
    write(t.type,v);
  }
  write(root,value);return Uint8Array.from(out);
}
test('v9 compressed records decode and become scaled player keyframes',async()=>{
  const value={meta:{formatVersion:9},ticks:[
    {entities:{p:[{i:0,v:{EV_string:{x:'Player'}}},{i:1,v:{EV_string:{x:'Alice'}}},
      {i:2,v:{EV_doubleArr:{x:[2,3,4]}}},{i:3,v:{EV_doubleArr:{x:[0,Math.PI/2,0]}}}]}},
    {entities:{p:[{i:2,v:{EV_doubleArr:{x:[3,3,4]}}}]}}
  ]};
  const raw=encode(schema,value);
  for(const compress of [deflateSync,deflateRawSync,gzipSync]){
    const file=Buffer.concat([Buffer.from([9,0,0,0]),compress(raw)]);
    const r=await readNativeReplay(file,schema),actors=replayPlayers(r,20,20);
    assert.equal(actors[0].name,'Alice');assert.equal(actors[0].keys.length,2);
    assert.equal(actors[0].keys[1].frame,2);assert.equal(actors[0].keys[0].rot[1],90);
    assert.deepEqual(actors[0].keys[0].pos,[1.44,2.16,2.88]);
  }
  await assert.rejects(readNativeReplay(Uint8Array.of(8,0,0,0,0,0),schema),/version 9/);
  assert.throws(()=>readAvroRecord(raw.subarray(0,4),schema),/Truncated/);
});
test('initial replay terrain preserves negative chunk coordinates',()=>{
  const r={initialChunks:[{chunkPos:[-1,0,1],rle:Uint8Array.of(1,28,255,255,1,0)}]};
  const t=replayTerrain(r,{28:'Stone'},['stone']);assert.equal(t.objects.length,1);
  assert.deepEqual(t.objects[0].pos,[-32*.72,0,32*.72]);
});
test('remote snapshots round trip Unicode and reject missing chunks',()=>{
  const s=JSON.stringify({version:1,objects:[],name:'🌍'.repeat(12000)}),packets=splitSnapshot(s,'test');
  const receiver=new SnapshotReceiver();let result;
  for(const p of packets)result=receiver.accept(p);
  assert.equal(result,s);
  assert.throws(()=>new SnapshotReceiver().accept(packets[1]),/Out-of-order/);
  assert.throws(()=>splitSnapshot('x'.repeat(16*1024*1024+1),'test'),/limit/);
});
test('scene shader exposes the documented mesh entry points',()=>{
  assert.match(DEFAULT_SCENE_WGSL,/@vertex fn vs/);assert.match(DEFAULT_SCENE_WGSL,/@fragment fn fs/);
  const canvas={style:{}};const gpu=new SceneGPU(canvas,new Map());assert.equal(gpu.render(),false);
});
