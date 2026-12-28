import test from 'node:test';
import assert from 'node:assert/strict';
import {entity,insertKey,evaluate,buildWorld} from '../world.js';
import {curveValue} from '../curves.js';
import {objectMatrix,dependsOn} from '../scene-graph.js';
import {AvroReader,readSchematic,schematicObjects,decodeRuns,blockTileName,decodedReplayObjects} from '../formats.js';
import {exportGLTF,importGLTF} from '../gltf.js';
import {zipFiles} from '../sequence.js';
function unsigned(n){const b=[];while(n>=128){b.push((n%128)|128);n=Math.floor(n/128);}return [...b,n];}
function integer(n){return unsigned(n<0?-n*2-1:n*2);}
function bytes(b){return [...integer(b.length),...b];}
test('per-channel Bezier handles affect only their channel',()=>{
  const o=entity('block','Block');insertKey(o,1);insertKey(o,21,{...o,pos:[10,10,0]});
  o.keys[0].curves={'pos.0':{in:[-5,0],out:[5,10]}};
  const v=evaluate(o,11);assert.ok(v.pos[0]>5);assert.equal(v.pos[1],5);
  assert.ok(Math.abs(curveValue(o.keys[0],o.keys[1],'pos.1',11)-5)<1e-5);
});
test('hierarchy and constraints resolve world transforms and detect cycles',()=>{
  const a=entity('group','Parent',[2,0,0]),b=entity('block','Child',[1,0,0],{parentId:a.id}),c=entity('block','Copy',[0,0,0],{constraint:{type:'copyLocation',target:b.id}});
  const p={objects:[a,b,c],frame:1};
  assert.deepEqual(objectMatrix(p,b,evaluate).slice(12,15),[3,0,0]);
  assert.deepEqual(objectMatrix(p,c,evaluate).slice(12,15),[3,0,0]);
  assert.equal(dependsOn(p,c.id,a.id),true);
});
test('native schematic Avro header and RLE decode',()=>{
  const runs=[...unsigned(1),...unsigned(28),...unsigned(32767),...unsigned(0)];
  const name=[...new TextEncoder().encode('Test')];
  const data=Uint8Array.from([4,0,0,0,...bytes(name),...integer(0),...integer(0),...integer(0),
    ...integer(32),...integer(32),...integer(32),...integer(1),...integer(0),...integer(0),...integer(0),...bytes(runs),...integer(0)]);
  const s=readSchematic(data);assert.equal(s.name,'Test');assert.equal(s.chunks[0].blocks[0],28);
  const result=schematicObjects(s,{28:'Stone'},['stone']);assert.equal(result.objects.length,1);assert.equal(result.objects[0].tile,'stone');
  assert.equal(blockTileName('Grass Block',['grass_block_side']),'grass_block_side');
  assert.throws(()=>decodeRuns(Uint8Array.of(128)));assert.throws(()=>new AvroReader(Uint8Array.of(128)).long());
});
test('decoded replay produces editable player keys',()=>{
  const a=decodedReplayObjects({meta:{tickRate:20},ticks:[{tick:0,players:[{id:'a',position:[1,2,3]}]}]},{bob:{}});
  assert.equal(a[0].keys[0].frame,1);assert.deepEqual(a[0].keys[0].pos,[1,2,3]);
});
test('shaped transparent blocks and glTF geometry round trip',()=>{
  const o=entity('block','Glass',[0,0,0],{tile:'stone',shape:'stairs',opacity:.5,tint:[.5,1,1]});
  const world=buildWorld({objects:[o],frame:1},{blockTile:()=>1},false,false);
  assert.ok(world.bounds.has(o.id));assert.ok([...world.batch.groups.keys()].some(k=>k.includes('\x1f')));
  const doc=exportGLTF(world.batch);assert.equal(doc.materials[0].alphaMode,'BLEND');
  assert.match(importGLTF(doc),/^v /);
});
test('ZIP archive has local and central directory signatures',async()=>{
  const b=new Uint8Array(await zipFiles([{name:'a.png',bytes:Uint8Array.of(1,2,3)}]).arrayBuffer());
  assert.deepEqual([...b.slice(0,4)],[80,75,3,4]);assert.deepEqual([...b.slice(-22,-18)],[80,75,5,6]);
});
