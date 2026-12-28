import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {identity,multiply,rotation,transform,compose,decodeModel,boneMatrices,sampleClip,Batch,box} from '../engine.js';
import {entity,evaluate,insertKey,applyClip} from '../world.js';
test('affine transforms preserve coordinates and rotate around axes',()=>{
  assert.deepEqual(multiply(identity(),identity()),identity());
  assert.deepEqual(transform(compose([2,3,4],[0,0,0],[2,2,2]),[1,1,1]).slice(0,3),[4,5,6]);
  const p=transform(rotation([0,90,0]),[1,0,0]);
  assert.ok(Math.abs(p[0])<1e-6&&Math.abs(p[2]+1)<1e-6);
});
test('all rig bones have valid rest matrices',()=>{
  const mats=boneMatrices();assert.equal(mats.length,11);
  for(const m of mats)assert.deepEqual(m,identity());
});
test('packed rig and mob data decode',()=>{
  const index=JSON.parse(fs.readFileSync('assets/bloxd/index.json')),parts=[];
  for(let i=0;i<Math.ceil(index.bytes/index.chunkSize);i++)parts.push(fs.readFileSync('assets/bloxd/part-'+String(i).padStart(3,'0')+'.bin'));
  const pack=Buffer.concat(parts);
  for(const name of ['rig.bin','mobs/Wolf.bin','held/Wood Pickaxe.bin']){
    const [start,len]=index.files[name],m=decodeModel(new Uint8Array(pack.subarray(start,start+len)));
    assert.ok(m.refs.pos.length>0);assert.equal(m.refs.pos.length/3,m.refs.uv.length/2);
  }
});
test('keyframes interpolate and clip sampling is finite',()=>{
  const o=entity('actor','Test');insertKey(o,1);insertKey(o,25,{...o,pos:[2,0,0],pose:{2:[20,0,0]}});
  assert.equal(evaluate(o,13).pos[0],1);assert.equal(evaluate(o,13).pose[2][0],10);
  const clip={length:1,loop:true,bones:{Head:{rot:[[0,0,[0,0,0]],[.5,0,[20,0,0]]]}}};
  assert.equal(sampleClip(clip,.25)[2][0],10);applyClip(o,clip,1,24);assert.ok(o.keys.length>2);
});
test('box creates twelve triangles',()=>{
  const b=new Batch();box(b,identity(),'white',0);assert.equal(b.groups.get('white').length,36*11);
});
