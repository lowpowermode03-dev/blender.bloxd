import {cp,mkdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(fileURLToPath(import.meta.url)),out=path.join(root,'dist');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
for(const file of ['index.html','styles.css','workbench.css','advanced.css','engine.js','world.js','resources.js','icons.js','editor-tools.js','studio.js','workbench.js','advanced.js','curves.js','scene-graph.js','formats.js','block-map.js','placement.js','gltf.js','shaders.js','webgpu-scene.js','remote-session.js','replay-v9.js','replay-v9-schema.json','sequence.js','block-names.json','assets/bloxd']){
  await cp(path.join(root,file),path.join(out,file),{recursive:true});
}
console.log('Static studio built in dist');
