// Extract numeric block-name facts from a locally supplied list without executing it.
import {readFile,writeFile} from 'node:fs/promises';
const source=await readFile(process.argv[2],'utf8'),names={};
for(const line of source.split(/\r?\n/)){
  const m=line.match(/^\s*(?:"([^"]+)"|([\w]+))\s*:\s*(\d+)\s*,?\s*$/);
  if(m)names[Number(m[3])]=m[1]||m[2];
}
if(Object.keys(names).length<30)throw Error('Block list not recognized');
await writeFile('block-names.json',JSON.stringify(names,null,2)+'\n');
