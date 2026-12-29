import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlockMap,mapSurfaces,expandBlockMap,editMapCell} from '../block-map.js';
import {buildWorld} from '../world.js';
import {BLOCK_SIZE} from '../world.js';
function chunk(pos,entries){
  const blocks=new Uint32Array(32768);
  for(const [x,y,z,id] of entries)blocks[x*1024+y*32+z]=id;
  return {pos,blocks};
}
test('map culls adjacent faces across chunk boundaries and retains placement',()=>{
  const schem={name:'Map',origin:[-32,0,0],size:[64,32,32],chunks:[
    chunk([-1,0,0],[[31,0,0,28]]),chunk([0,0,0],[[0,0,0,28]])
  ]};
  const {object,unknown}=createBlockMap(schem,{28:'Stone'},['stone'],{worldOrigin:true});
  assert.deepEqual(unknown,[]);assert.equal(object.mapData.count,2);
  assert.equal(object.pos[0],-32*BLOCK_SIZE);
  const surfaces=mapSurfaces(object.mapData);
  assert.equal(surfaces[0].mask&4,0);assert.equal(surfaces[1].mask&8,0);
  assert.deepEqual(expandBlockMap(object.mapData)[1].pos,[32*BLOCK_SIZE,0,0]);
  const world=buildWorld({objects:[object],frame:1},{blockTile:()=>28},false,false);
  assert.ok(world.bounds.has(object.id));
  assert.equal(world.batch.groups.get('tiles').length/11,60);
});
test('maps report unmapped blocks and enforce limits',()=>{
  const schem={origin:[0,0,0],size:[32,32,32],chunks:[chunk([0,0,0],[[0,0,0,28],[1,0,0,99]])]};
  assert.deepEqual(createBlockMap(schem,{28:'Stone'},['stone']).unknown,[99]);
  assert.throws(()=>createBlockMap(schem,{28:'Stone'},['stone'],{limit:0}),/exceeds/);
  assert.throws(()=>expandBlockMap({count:20001}),/limited/);
});
test('map cell edits are immutable and support new chunks',()=>{
  const {object}=createBlockMap({origin:[-32,0,0],size:[64,32,32],
    chunks:[chunk([-1,0,0],[[31,0,0,28]])]},{28:'Stone'},['stone']);
  const next=editMapCell(object.mapData,[32,0,0],'dirt');
  assert.equal(object.mapData.count,1);assert.equal(next.count,2);
  assert.equal(mapSurfaces(next).length,2);
  const erased=editMapCell(next,[31,0,0],null);assert.equal(erased.count,1);
  assert.throws(()=>editMapCell(next,[-1,0,0],'stone'),/inside/);
});
