import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {decodeModel} from '../engine.js';
import {BLOCK_SIZE,PLAYER_SCALE,initialProject,migrateProject,entity,insertKey,evaluate} from '../world.js';
import {mirrorPose,rayBox,cameraRotation,cameraView,shotAt,snapBlock,parseSceneImport,parseRecording,setAtFrame,moveSelection} from '../editor-tools.js';
import {parseOBJ} from '../workbench.js';

test('players are about two blocks tall and old default scales migrate',()=>{
  const index=JSON.parse(fs.readFileSync('assets/bloxd/index.json'));
  const bytes=Buffer.concat(Array.from({length:Math.ceil(index.bytes/index.chunkSize)},(_,i)=>fs.readFileSync('assets/bloxd/part-'+String(i).padStart(3,'0')+'.bin')));
  const [start,len]=index.files['rig.bin'],rig=decodeModel(new Uint8Array(bytes.subarray(start,start+len)));
  const y=Array.from({length:rig.meshes.body[1]},(_,i)=>rig.refs.pos[(rig.meshes.body[0]+i)*3+1]);
  assert.ok(Math.abs((Math.max(...y)-Math.min(...y))*PLAYER_SCALE/BLOCK_SIZE-2)<.1);
  const p=initialProject(),actor=p.objects[0];actor.scale=[1.65,1.65,1.65];insertKey(actor,1);
  p.scaleRevision=1;migrateProject(p);assert.deepEqual(actor.scale,[.72,.72,.72]);assert.deepEqual(actor.keys[0].scale,actor.scale);
});
test('ray intersections and block snapping',()=>{
  const b={lo:[0,0,0],hi:[1,1,1]};
  assert.deepEqual(rayBox([-2,.5,.5],[1,0,0],b),{distance:2,normal:[-1,0,0]});
  assert.equal(rayBox([-2,2,.5],[1,0,0],b),null);
  assert.deepEqual(snapBlock([.73,.02,-.72]),[.72,0,-.72]);
});
test('camera orientation and cuts',()=>{
  const eye=[2,3,4],target=[0,0,0],cam=entity('camera','Camera',eye,{rot:cameraRotation(eye,target),fov:55});
  const view=cameraView(cam,1),dir=view.target.map((n,i)=>n-eye[i]),len=Math.hypot(...dir);
  assert.ok(dir.every((n,i)=>Math.abs(n/len+eye[i]/Math.hypot(...eye))<1e-6));
  assert.equal(view.fov,55);assert.equal(shotAt({objects:[cam],cuts:[{frame:12,cameraId:cam.id}]},11),undefined);
  assert.equal(shotAt({objects:[cam],cuts:[{frame:12,cameraId:cam.id}]},12),cam);
});
test('pose mirroring and keyed transforms',()=>{
  assert.deepEqual(mirrorPose({3:[10,20,30]}),{5:[10,-20,-30]});
  const o=entity('actor','Test');insertKey(o,1);insertKey(o,25,{...o,pos:[2,0,0]});
  setAtFrame(o,13,{power:3});moveSelection([o],13,'move',1,2);
  assert.deepEqual(evaluate(o,13).pos,[1,2,0]);assert.equal(evaluate(o,13).power,3);
});
test('scene and recording imports validate and create editable objects',()=>{
  assert.throws(()=>parseSceneImport({blocks:[{position:[0,NaN,0]}]}));
  assert.equal(parseSceneImport({blocks:[{position:[0,0,0],tile:'stone'}]})[0].tile,'stone');
  const [actor]=parseRecording({players:[{preset:'bob',frames:[{frame:5,position:[1,2,3]}]}]},{bob:{}});
  assert.equal(actor.keys[0].frame,5);assert.deepEqual(actor.scale,[.72,.72,.72]);
  const mesh=parseOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3');
  assert.equal(mesh.refs.pos.length,9);assert.throws(()=>parseOBJ('v 0 0 0'));
});
