// Packs visual assets and data only. The input directory is supplied locally.
import fs from 'node:fs';
import path from 'node:path';
const input = process.argv[2];
if (!input) throw new Error('Usage: node tools/pack.mjs <assets-directory>');
const out = 'assets/bloxd';
fs.mkdirSync(out, {recursive:true});
const roots = new Set(['attach','held','itempics','legacy','mobpics','mobs','previews']);
const singles = new Set(['armour-pics.png','armour.png','blocks.bin','data.json','legacy.bin','legacy.png','models.png','mob_anims.json','more.json','rig.bin','skins.png','sprites.png','tiles.png','ui-credits.txt','rank-icon-credits.txt']);
const files = [];
function walk(dir, prefix='') {
  for (const ent of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
    const rel = prefix ? prefix+'/'+ent.name : ent.name;
    if (ent.isDirectory()) { if (prefix || roots.has(ent.name)) walk(path.join(dir,ent.name),rel); }
    else if ((prefix && /\.(png|bin)$/i.test(rel)) || singles.has(rel)) files.push(rel);
  }
}
walk(input);
const chunkSize = 2*1024*1024;
let offset=0, chunk=Buffer.alloc(chunkSize), used=0, part=0;
const index={version:1,chunkSize,files:{}};
function flush(){ if(used){fs.writeFileSync(path.join(out,'part-'+String(part++).padStart(3,'0')+'.bin'),chunk.subarray(0,used));chunk=Buffer.alloc(chunkSize);used=0;} }
for (const file of files) {
  const bytes=fs.readFileSync(path.join(input,...file.split('/')));
  index.files[file]=[offset,bytes.length];
  let pos=0;
  while(pos<bytes.length){const n=Math.min(chunkSize-used,bytes.length-pos);bytes.copy(chunk,used,pos,pos+n);used+=n;pos+=n;offset+=n;if(used===chunkSize)flush();}
}
flush();
index.bytes=offset;
fs.writeFileSync(path.join(out,'index.json'),JSON.stringify(index));
console.log('Packed',files.length,'visual assets and data files,',offset,'bytes in',part,'parts');
