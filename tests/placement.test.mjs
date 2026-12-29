import test from 'node:test';
import assert from 'node:assert/strict';
import {freePlacement} from '../placement.js';
import {entity,buildWorld} from '../world.js';
test('new objects avoid existing characters and ignore terrain bounds',()=>{
  const actor=entity('actor','Player',[0,0,1.1]),terrain=entity('terrain','Island');
  const bounds=new Map([[actor.id,{lo:[-.4,0,.7],hi:[.4,1.5,1.5]}],
    [terrain.id,{lo:[-20,-2,-20],hi:[20,0,20]}]]);
  const p=freePlacement({objects:[actor,terrain]},bounds);
  assert.notDeepEqual(p,[0,0,1.1]);assert.equal(p[1],0);
  assert.deepEqual(freePlacement({objects:[terrain]},bounds),[0,0,1.1]);
});
test('only explicitly attached items follow a character hierarchy',()=>{
  const model={refs:{pos:Float32Array.of(0,0,0,1,0,0,0,1,0),uv:Float32Array.of(0,0,1,0,0,1)},meshes:{body:[0,3]}};
  const group=entity('group','Group',[10,0,0]),actor=entity('actor','Player',[0,0,0],{parentId:group.id});
  const item=entity('item','Tool',[0,0,0],{asset:'tool',parentActor:actor.id});
  const block=entity('block','Independent',[0,0,0],{tile:'stone',parentActor:actor.id});
  const resources={rig:model,models:new Map([['tool',{model,lo:[0,0,0],hi:[1,1,1],key:'tool'}]]),
    data:{presets:{}},itemsById:{},blockTile:()=>1};
  const world=buildWorld({objects:[group,actor,item,block],frame:1},resources,false,false);
  assert.ok(world.bounds.get(item.id).lo[0]>8);
  assert.ok(world.bounds.get(block.id).hi[0]<1);
});
