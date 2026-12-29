import {add,sub,mul,norm,cross,rad,transform} from './engine.js';
import {entity,evaluate,insertKey,BLOCK_SIZE,PLAYER_SCALE} from './world.js';
import {rigBounds,rayBox,mirrorPose,setAtFrame,cameraRotation,cameraView,shotAt,snapBlock,parseSceneImport,parseRecording,moveSelection} from './editor-tools.js';
import {readSchematic,schematicObjects,decodedReplayObjects} from './formats.js';
import {readNativeReplay,replayPlayers,replayTerrain} from './replay-v9.js';
import {createBlockMap,mapSurfaces,expandBlockMap,editMapCell} from './block-map.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const xyz=(label,id,v)=>`<label class="prop-label">${label}</label><div class="xyz">${v.map((n,i)=>`<label class="axis-input"><span>${'XYZ'[i]}</span><input type="number" step=".1" data-wfield="${id}" data-index="${i}" value="${+n.toFixed(2)}"></label>`).join('')}</div>`;
export function parseOBJ(text){
  const points=[],uvs=[],pos=[],uv=[];
  for(const line of text.split(/\r?\n/)){
    const [kind,...v]=line.trim().split(/\s+/);
    if(kind==='v'&&v.length>=3)points.push(v.slice(0,3).map(Number));
    if(kind==='vt'&&v.length>=2)uvs.push(v.slice(0,2).map(Number));
    if(kind==='f'&&v.length>=3){
      const ref=s=>{const [a,b]=s.split('/').map(Number);return [points[a<0?points.length+a:a-1],uvs[b<0?uvs.length+b:b-1]||[0,0]];};
      for(let i=1;i<v.length-1;i++)for(const s of [v[0],v[i],v[i+1]]){
        const [p,t]=ref(s);if(!p||!p.every(Number.isFinite))throw Error('Invalid OBJ face');pos.push(...p);uv.push(...t);
      }
    }
  }
  if(!pos.length)throw Error('OBJ has no faces');
  return {refs:{pos:new Float32Array(pos),uv:new Float32Array(uv)}};
}
export function installWorkbench(api){
  let ids=new Set([api.project.selected]),revision=0,modal=null,boxDrag=null,viewMode='',cameraId=null,playState=null,keys=new Set(),pointer=[0,0],hot=0,lastTick=0;
  const hotbar=['stone','grass_block_side','dirt','sand','log_pine','stonebrick','glowstone','snow','Water'];
  const audioPlayers=new Map();
  const mapEditState=new Map();
  const hud=document.createElement('div');hud.className='viewport-hud';hud.hidden=true;api.viewport.append(hud);
  const bump=()=>{revision++;api.redraw();};
  const selectedObjects=()=>api.project.objects.filter(o=>ids.has(o.id));
  const sync=id=>{ids=new Set(id?[id]:[]);revision++;};
  function choose(list,primary){
    const id=primary||list.at(-1);api.select(id);ids=new Set(list);revision++;
  }
  function addObject(type,name,extra={}){
    const o=entity(type,name,api.place(),extra);
    api.edit(()=>{api.project.objects.push(o);api.select(o.id);});return o;
  }
  function addCamera(){
    const o=addObject('camera','Camera '+(api.project.objects.filter(x=>x.type==='camera').length+1),{pos:[...api.eye],rot:cameraRotation(api.eye,api.camera.target),fov:42});
    return o;
  }
  function addCut(){
    let o=api.selected();if(o?.type!=='camera')o=addCamera();
    api.edit(()=>{api.project.cuts=[...(api.project.cuts||[]).filter(c=>c.frame!==api.project.frame),{frame:api.project.frame,cameraId:o.id}];});
    api.notify('Camera cut added');
  }
  function toggleCamera(){
    if(viewMode==='camera'){viewMode='';api.notify('Viewport view');}
    else{
      const o=api.selected()?.type==='camera'?api.selected():shotAt(api.project,api.project.frame)||api.project.objects.find(x=>x.type==='camera');
      if(!o){api.notify('Add a camera first');return;}
      cameraId=o.id;viewMode='camera';api.notify('Camera view');
    }bump();
  }
  function view(){
    if(viewMode==='play'&&playState){
      const {pos,yaw,pitch}=playState,dir=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
      return {eye:pos,target:add(pos,dir),fov:70};
    }
    if(viewMode==='camera'){
      const o=shotAt(api.project,api.project.frame)||api.project.objects.find(x=>x.id===cameraId&&x.visible);
      if(o)return cameraView(o,api.project.frame);
    }return null;
  }
  function lighting(){
    const s=api.project.renderSettings||{};
    return {...s,lights:api.project.objects.filter(o=>o.type==='light'&&o.visible).map(o=>{const v=evaluate(o,api.project.frame);return {pos:v.pos,color:v.color||[1,.8,.55],power:v.power??2};})};
  }
  function loadTexture(key,url){
    return new Promise((ok,fail)=>{const im=new Image();im.onload=()=>{api.renderer.texture(key,im);ok(im);};im.onerror=fail;im.src=url;});
  }
  async function loadSurfaces(){
    for(const o of api.project.objects){
      if(o.type==='text'){
        const c=document.createElement('canvas');c.width=512;c.height=128;const g=c.getContext('2d');
        g.font='bold 72px Arial';g.textAlign='center';g.textBaseline='middle';g.fillStyle=o.textColor||'#ffffff';g.fillText(o.text||'Text',256,64,500);
        o.surfaceKey='surface:'+o.id;api.renderer.texture(o.surfaceKey,c);
      }else if(o.type==='picture'&&o.imageData){
        o.surfaceKey='surface:'+o.id;await loadTexture(o.surfaceKey,o.imageData);
      }else if(o.type==='mesh'&&o.objText){
        o.asset='mesh:'+o.id;let key='white';
        if(o.gltfTexture){key='gltf:'+o.id;await loadTexture(key,o.gltfTexture);}
        api.resources.models.set(o.asset,{model:parseOBJ(o.objText),key});
      }
    }
  }
  function addText(){
    api.dialog('Add text',`<label>Text <input id="newText" value="Scene text" maxlength="80"></label><button class="wide-button accent" id="confirmText">Add text</button>`);
    $('confirmText').onclick=async()=>{
      const text=$('newText').value||'Text';$('dialog').close();addObject('text',text,{text,width:2,height:.5});await loadSurfaces();bump();
    };
  }
  function file(accept,fn){
    const input=document.createElement('input');input.type='file';input.accept=accept;
    input.onchange=async()=>{if(input.files[0])try{await fn(input.files[0]);}catch(e){api.notify(e.message);}};input.click();
  }
  const dataURL=f=>new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(f);});
  function importPicture(){file('image/png,image/jpeg,image/webp',async f=>{
    if(f.size>5*1024*1024)throw Error('Picture must be under 5 MB');
    addObject('picture',f.name,{imageData:await dataURL(f),width:2,height:2});await loadSurfaces();bump();
  });}
  function importMesh(){file('.obj',async f=>{
    const objText=await f.text();parseOBJ(objText);addObject('mesh',f.name,{objText});await loadSurfaces();bump();
  });}
  function importAudio(){file('audio/*',async f=>{
    if(f.size>3*1024*1024)throw Error('Audio must be under 3 MB');
    const audioData=await dataURL(f),player=new Audio(audioData);
    const duration=await new Promise((ok,fail)=>{player.onloadedmetadata=()=>ok(player.duration);player.onerror=()=>fail(Error('Unsupported audio file'));});
    addObject('sound',f.name,{audioData,duration,startFrame:api.project.frame,volume:1});bump();
  });}
  function syncAudio(){
    const sounds=api.project.objects.filter(o=>o.type==='sound'&&o.audioData);
    for(const [id,entry] of audioPlayers)if(!sounds.some(o=>o.id===id&&o.audioData===entry.data)){entry.player.pause();audioPlayers.delete(id);}
    for(const o of sounds){
      if(!audioPlayers.has(o.id))audioPlayers.set(o.id,{data:o.audioData,player:new Audio(o.audioData)});
      const player=audioPlayers.get(o.id).player,t=(api.project.frame-(o.startFrame||1))/api.project.fps;
      player.volume=clamp(o.volume??1,0,1);
      if(!api.playing||!o.visible||t<0||t>=(o.duration||0)){if(!player.paused)player.pause();continue;}
      if(Math.abs(player.currentTime-t)>.15)try{player.currentTime=t;}catch{}
      if(player.paused)player.play().catch(()=>{});
    }
  }
  async function exportAudio(){
    const sounds=api.project.objects.filter(o=>o.type==='sound'&&o.visible&&o.audioData?.startsWith('data:'));
    if(!sounds.length||!window.AudioContext)return null;
    const context=new AudioContext(),destination=context.createMediaStreamDestination(),clips=[];
    try{
      await context.resume();
      for(const o of sounds){
        const bytes=await (await fetch(o.audioData)).arrayBuffer(),buffer=await context.decodeAudioData(bytes);
        const source=context.createBufferSource(),gain=context.createGain();source.buffer=buffer;gain.gain.value=clamp(o.volume??1,0,1);
        source.connect(gain).connect(destination);clips.push({source,delay:Math.max(0,(o.startFrame-1)/api.project.fps)||0});
      }
    }catch{await context.close();throw Error('Could not decode an audio track');}
    return {stream:destination.stream,start(){for(const c of clips)c.source.start(context.currentTime+c.delay);},
      close(){for(const c of clips)try{c.source.stop();}catch{}context.close();}};
  }
  function importWorld(){file('.json',async f=>{
    const blocks=parseSceneImport(JSON.parse(await f.text()));
    api.edit(()=>{api.project.objects.push(...blocks);if(blocks.length)api.select(blocks.at(-1).id);});api.notify(blocks.length+' blocks imported');
  });}
  function importRecording(){file('.json',async f=>{
    const actors=parseRecording(JSON.parse(await f.text()),api.resources.data.presets);
    api.edit(()=>{api.project.objects.push(...actors);if(actors.length)api.select(actors[0].id);api.project.end=Math.max(api.project.end,...actors.flatMap(o=>o.keys.map(k=>k.frame)));});
    for(const o of actors)[o.texture]=await api.resources.skin(o.preset);bump();api.notify(actors.length+' players imported');
  });}
  function importSchematic(){file('.bloxdschem,.bloxdshem',async f=>{
    const schem=readSchematic(await f.arrayBuffer()),names=await (await fetch('./block-names.json')).json();
    const {objects,unknown}=schematicObjects(schem,names,Object.keys(api.resources.data.tileOf));
    api.edit(()=>{api.project.objects.push(...objects);if(objects.length)api.select(objects.at(-1).id);});
    api.notify(objects.length+' blocks imported'+(unknown.length?' · '+unknown.length+' unmapped block types skipped':''));
  });}
  function importMap(){file('.bloxdschem,.bloxdshem',async f=>{
    if(f.size>64*1024*1024)throw Error('Map exceeds 64 MB');
    const [bytes,names]=await Promise.all([f.arrayBuffer(),fetch('./block-names.json').then(r=>{
      if(!r.ok)throw Error('Block names unavailable');return r.json();
    })]);
    const schem=readSchematic(bytes,1024);
    const {object,unknown}=createBlockMap(schem,names,Object.keys(api.resources.data.tileOf));
    // Validate surface limits before adding the map to the project.
    mapSurfaces(object.mapData);
    api.dialog('Import Bloxd map','<p>'+esc(object.name)+' · '+object.mapData.count.toLocaleString()+' blocks · '+object.mapData.chunks.length+' chunks</p>'+
      '<p>Import as a movable, chunked map with hidden faces removed.</p>'+
      (unknown.length?'<p class="prop-help">'+unknown.length+' unsupported block types will be skipped.</p>':'')+
      '<label class="prop-label">Placement</label><select class="prop-input" id="mapPlacement">'+
      '<option value="local">Schematic origin at scene origin</option><option value="world">Original world coordinates</option></select>'+
      '<button class="wide-button accent" id="confirmMap">Import map</button>');
    $('confirmMap').onclick=()=>{
      if($('mapPlacement').value==='world')object.pos=schem.origin.map(n=>n*BLOCK_SIZE);
      api.edit(()=>{api.project.objects.push(object);api.select(object.id);});
      $('dialog').close();api.notify('Map imported');
      requestAnimationFrame(()=>requestAnimationFrame(()=>api.frameSelection()));
    };
  });}
  function importDecodedReplay(){file('.json',async f=>{
    const actors=decodedReplayObjects(JSON.parse(await f.text()),api.resources.data.presets,api.project.fps);
    for(const o of actors)[o.texture]=await api.resources.skin(o.preset);
    api.edit(()=>{api.project.objects.push(...actors);api.select(actors[0].id);api.project.end=Math.max(api.project.end,...actors.flatMap(o=>o.keys.map(k=>k.frame)));});
    api.notify(actors.length+' replay players imported');
  });}
  function importNativeReplay(){file('.bloxdreplay',async f=>{
    if(f.size>32*1024*1024)throw Error('Replay exceeds 32 MB');
    const [schema,bytes]=await Promise.all([
      fetch('./replay-v9-schema.json').then(r=>{if(!r.ok)throw Error('Replay schema unavailable');return r.json();}),f.arrayBuffer()
    ]);
    const replay=await readNativeReplay(bytes,schema);
    api.dialog('Import Bloxd replay','<p>Version 9 · '+replay.ticks.length+' ticks. Import player motion as editable keyframes.</p>'+
      '<label class="prop-label">Replay ticks per second</label><input class="prop-input" id="replayRate" type="number" min="1" max="120" value="20">'+
      '<label class="prop-label"><input id="replayBlocks" type="checkbox"> Include initial terrain</label>'+
      '<p class="prop-help">Initial terrain is limited to 20,000 mapped blocks. Later block changes are not imported.</p>'+
      '<button class="wide-button" id="replayImport">Import replay</button>');
    $('replayImport').onclick=async()=>{
      try{
        const rate=+$('replayRate').value;if(!Number.isFinite(rate)||rate<1||rate>120)throw Error('Enter a valid tick rate');
        const actors=replayPlayers(replay,api.project.fps,rate);let blocks=[];
        if($('replayBlocks').checked){
          const names=await (await fetch('./block-names.json')).json();
          blocks=replayTerrain(replay,names,Object.keys(api.resources.data.tileOf)).objects;
        }
        for(const o of actors)[o.texture]=await api.resources.skin(o.preset);
        api.edit(()=>{api.project.objects.push(...blocks,...actors);api.select(actors[0].id);
          api.project.end=Math.max(api.project.end,...actors.flatMap(o=>o.keys.map(k=>k.frame)));});
        $('dialog').close();api.notify(actors.length+' players and '+blocks.length+' blocks imported');
      }catch(e){api.notify(e.message);}
    };
  });}
  function settings(){
    const s=api.project.renderSettings||{};
    api.dialog('Scene settings',`<div class="settings-grid">
      <label>Shading <select id="quality">${['Low','High','Ultra'].map(q=>`<option ${(s.quality||'High')===q?'selected':''}>${q}</option>`).join('')}</select></label>
      <label>Exposure <input id="exposure" type="number" min=".1" max="4" step=".1" value="${s.exposure??1}"></label>
      <label>Sun strength <input id="sunPower" type="number" min="0" max="5" step=".1" value="${s.sunPower??1}"></label>
      <label>Ambient strength <input id="ambient" type="number" min=".1" max="3" step=".1" value="${s.ambientStrength??1}"></label>
      <label class="full">Background <input id="background" type="color" value="${s.background||'#34383e'}"></label>
      <label>Frame rate <input id="fpsSetting" type="number" min="1" max="60" value="${api.project.fps}"></label>
      <label>Last frame <input id="endSetting" type="number" min="2" max="10000" value="${api.project.end}"></label>
      </div><p class="prop-help">Low uses flat lighting. High and Ultra enable directional shadows. Point lights illuminate nearby surfaces.</p>
      <button class="wide-button accent" id="applySettings">Apply</button>`);
    $('applySettings').onclick=()=>{
      api.edit(()=>{
        const a=clamp(+$('ambient').value||1,.1,3);
        api.project.renderSettings={...s,quality:$('quality').value,exposure:clamp(+$('exposure').value||1,.1,4),sunPower:clamp(+$('sunPower').value,0,5),ambient:[.47*a,.53*a,.66*a],ambientStrength:a,background:$('background').value};
        api.project.fps=clamp(Math.round(+$('fpsSetting').value||24),1,60);
        api.project.end=clamp(Math.round(+$('endSetting').value||120),2,10000);api.project.frame=Math.min(api.project.frame,api.project.end);
      });$('dialog').close();applyBackground();bump();
    };
  }
  function applyBackground(){
    const c=api.project.renderSettings?.background||'#34383e';
    api.viewport.style.background='radial-gradient(ellipse at 50% 36%, #51555b, '+c+' 58%, #292c30 100%)';
    document.querySelector('.fps').textContent=api.project.fps+' fps';
  }
  function inspector(o,v){
    if(!o)return;
    let html='';
    if(o.type==='camera')html=`<label class="prop-label">Field of view °</label><input class="prop-input" data-wscalar="fov" type="number" min="10" max="120" value="${v.fov||42}">
      <button class="wide-button" id="viewCamera">View camera</button><button class="wide-button" id="cutCamera">Cut to camera at frame</button>`;
    if(o.type==='light')html=`<label class="prop-label">Power</label><input class="prop-input" data-wscalar="power" type="number" min="0" step=".1" value="${v.power??2}">
      <label class="prop-label">Color</label><input class="prop-input" id="lightColor" type="color" value="${'#'+(v.color||[1,.8,.55]).map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')}">`;
    if(o.type==='text')html=`<label class="prop-label">Text</label><input class="prop-input" id="textValue" value="${esc(o.text||'')}">
      <label class="prop-label">Color</label><input class="prop-input" id="textColor" type="color" value="${o.textColor||'#ffffff'}">`;
    if(o.type==='text'||o.type==='picture')html+=['width','height'].map(k=>`<label class="prop-label">${k}</label><input class="prop-input" type="number" min=".1" step=".1" data-wscalar="${k}" value="${o[k]||1}">`).join('');
    if(o.type==='sound')html=`<label class="prop-label">Start frame</label><input class="prop-input" id="soundStart" type="number" min="1" value="${o.startFrame||1}">
      <label class="prop-label">Volume</label><input class="prop-input" id="soundVolume" type="number" min="0" max="1" step=".05" value="${o.volume??1}">`;
    if(o.type==='actor')html=`<button class="wide-button" id="mirrorPose">Mirror pose</button><button class="wide-button" id="resetPose">Reset pose</button>
      <button class="wide-button" id="keyPose">Key current pose</button>`;
    const mapState=mapEditState.get(o.id)||{point:[0,0,0],tile:'stone'};
    if(o.type==='blockmap')html='<p class="prop-help">'+o.mapData.count.toLocaleString()+' blocks in '+o.mapData.chunks.length+' chunks</p>'+
      '<label class="prop-label">Block coordinates from map origin</label><div class="xyz">'+
      [0,1,2].map(i=>'<label class="axis-input"><span>'+'XYZ'[i]+'</span><input id="mapCell'+i+'" type="number" min="0" step="1" value="'+mapState.point[i]+'"></label>').join('')+'</div>'+
      '<label class="prop-label">Block tile</label><input class="prop-input" id="mapTile" list="mapTiles" value="'+esc(mapState.tile)+'">'+
      '<datalist id="mapTiles">'+Object.keys(api.resources.data.tileOf).map(t=>'<option value="'+esc(t)+'"></option>').join('')+'</datalist>'+
      '<button class="wide-button" id="setMapCell">Set block</button><button class="wide-button" id="eraseMapCell">Remove block</button>'+
      '<button class="wide-button" id="expandMap">Convert to editable blocks</button>'+
      '<p class="prop-help">Conversion supports maps up to 20,000 blocks.</p>';
    if(!html)return;
    const el=document.createElement('div');el.className='prop-section';el.innerHTML='<div class="prop-title">'+(o.type==='actor'?'Pose tools':'Settings')+'</div>'+html;
    $('inspectorContent').append(el);
    if(o.type==='blockmap'){
      const change=erase=>{
        try{
          const point=[0,1,2].map(i=>Number($('mapCell'+i).value)),tile=erase?null:$('mapTile').value.trim();
          if(!erase&&!Object.hasOwn(api.resources.data.tileOf,tile))throw Error('Choose a listed block tile');
          const data=editMapCell(o.mapData,point,tile);
          mapEditState.set(o.id,{point,tile:$('mapTile').value.trim()});
          api.edit(()=>o.mapData=data);api.notify(erase?'Block removed':'Block updated');
        }catch(e){api.notify(e.message);}
      };
      $('setMapCell').onclick=()=>change(false);$('eraseMapCell').onclick=()=>change(true);
    }
    if($('expandMap'))$('expandMap').onclick=()=>{
      try{
        const blocks=expandBlockMap(o.mapData);
        for(const b of blocks)b.parentId=o.id;
        api.edit(()=>{o.type='group';delete o.mapData;api.project.objects.push(...blocks);});
        api.notify(blocks.length+' editable blocks created');
      }catch(e){api.notify(e.message);}
    };
    el.querySelectorAll('[data-wscalar]').forEach(i=>i.onchange=()=>api.edit(()=>{const k=i.dataset.wscalar,n=clamp(+i.value||0,k==='power'?0:.1,120);if(k==='power'||k==='fov')setAtFrame(o,api.project.frame,{[k]:n});else o[k]=n;}));
    if($('lightColor'))$('lightColor').onchange=e=>api.edit(()=>setAtFrame(o,api.project.frame,{color:e.target.value.match(/[\da-f]{2}/gi).map(x=>parseInt(x,16)/255)}));
    if($('textValue'))$('textValue').onchange=async e=>{api.edit(()=>o.text=e.target.value);await loadSurfaces();bump();};
    if($('textColor'))$('textColor').onchange=async e=>{api.edit(()=>o.textColor=e.target.value);await loadSurfaces();bump();};
    if($('soundStart'))$('soundStart').onchange=e=>api.edit(()=>o.startFrame=clamp(Math.round(+e.target.value||1),1,api.project.end));
    if($('soundVolume'))$('soundVolume').onchange=e=>api.edit(()=>o.volume=clamp(+e.target.value||0,0,1));
    if($('viewCamera'))$('viewCamera').onclick=()=>{cameraId=o.id;viewMode='camera';bump();};
    if($('cutCamera'))$('cutCamera').onclick=addCut;
    if($('mirrorPose'))$('mirrorPose').onclick=()=>api.edit(()=>setAtFrame(o,api.project.frame,{pose:mirrorPose(v.pose)}));
    if($('resetPose'))$('resetPose').onclick=()=>api.edit(()=>setAtFrame(o,api.project.frame,{pose:{}}));
    if($('keyPose'))$('keyPose').onclick=()=>api.edit(()=>insertKey(o,api.project.frame,v));
  }
  function startTransform(kind){
    if(!selectedObjects().length&&api.selected())ids.add(api.selected().id);
    const objects=selectedObjects();if(!objects.length)return;
    modal={kind,axis:null,start:[...pointer],number:'',before:objects.map(o=>[o,structuredClone(o)])};
    api.stopPlayback();api.notify(kind+' · X/Y/Z axis · type value · Enter to confirm');bump();
  }
  function preview(amount){
    if(!modal)return;
    for(const [o,old] of modal.before){for(const k of Object.keys(o))delete o[k];Object.assign(o,structuredClone(old));}
    moveSelection(modal.before.map(x=>x[0]),api.project.frame,modal.kind,modal.axis,amount);bump();
  }
  function finish(commit){
    if(!modal)return;
    const m=modal;
    if(commit){
      const after=m.before.map(([o])=>structuredClone(o));
      for(const [o,old] of m.before){for(const k of Object.keys(o))delete o[k];Object.assign(o,old);}
      api.edit(()=>m.before.forEach(([o],i)=>Object.assign(o,after[i])));
    }else for(const [o,old] of m.before){for(const k of Object.keys(o))delete o[k];Object.assign(o,old);}
    modal=null;bump();
  }
  function duplicateSelection(){
    const list=selectedObjects();if(!list.length)return;
    const copies=list.map(o=>({...structuredClone(o),id:crypto.randomUUID(),name:o.name+' copy',keys:[]}));
    api.edit(()=>{api.project.objects.push(...copies);api.select(copies.at(-1).id);ids=new Set(copies.map(o=>o.id));});
    startTransform('move');
  }
  function playMode(){
    if(viewMode==='play'){viewMode='';playState=null;keys.clear();hud.hidden=true;document.exitPointerLock?.();bump();return;}
    api.stopPlayback();viewMode='play';playState={pos:[0,1.35,2.2],yaw:Math.PI,pitch:0,velocity:0,ground:true,fly:false};
    hud.hidden=false;drawHud();bump();
  }
  function drawHud(){
    hud.innerHTML=`<span class="crosshair">+</span><span class="mode-label">Play · WASD move · F fly · Space jump · Esc exit</span>
      <div class="hotbar">${hotbar.map((n,i)=>`<button class="${i===hot?'active':''}" data-hot="${i}">${i+1} ${esc(n.replaceAll('_',' '))}</button>`).join('')}</div>`;
    hud.querySelectorAll('[data-hot]').forEach(b=>b.onclick=()=>{hot=+b.dataset.hot;drawHud();});
  }
  function voxelAction(place,x,y){
    const ray=api.rayAt(x,y),origin=api.eye;let hit=null,best=Infinity;
    for(const o of api.project.objects.filter(o=>o.type==='block'&&o.visible)){
      const b=api.world?.bounds.get(o.id),h=b&&rayBox(origin,ray,b);
      if(h&&h.distance<best){best=h.distance;hit={o,normal:h.normal,p:add(origin,mul(ray,h.distance))};}
    }
    const t=-origin[1]/ray[1],p=add(origin,mul(ray,t));
    const cell=snapBlock(p),cx=Math.round(cell[0]/BLOCK_SIZE),cz=Math.round(cell[2]/BLOCK_SIZE);
    const terrain=api.project.objects.some(o=>o.type==='terrain'&&o.visible);
    if(terrain&&t>0&&t<best&&Math.abs(cx)<=5&&Math.abs(cz)<=4&&(cx/5.2)**2+(cz/4.25)**2<=1.08&&!(api.project.removedCells||[]).includes(cx+','+cz))hit={p,normal:[0,1,0]};
    if(!hit)return;
    api.edit(()=>{
      if(place){
        const q=hit.o?add(evaluate(hit.o,api.project.frame).pos,mul(hit.normal,BLOCK_SIZE)):[cell[0],0,cell[2]];
        const tile=viewMode==='play'?hotbar[hot]:(window.lastTile||'stone');
        api.project.objects.push(entity('block',tile.replaceAll('_',' '),q,{tile}));
      }else if(hit.o)api.project.objects=api.project.objects.filter(o=>o.id!==hit.o.id);
      else{const [x,,z]=snapBlock(hit.p);(api.project.removedCells||=[]).push(Math.round(x/BLOCK_SIZE)+','+Math.round(z/BLOCK_SIZE));}
    });bump();
  }
  function tick(now){
    syncAudio();
    if(viewMode!=='play'||!playState){lastTick=now;return;}
    const dt=clamp((now-lastTick)/1000,0,.05);lastTick=now;
    const p=playState,speed=(keys.has('shift')?4:2.2)*dt,forward=(keys.has('w')?1:0)-(keys.has('s')?1:0),side=(keys.has('d')?1:0)-(keys.has('a')?1:0);
    const dx=(Math.sin(p.yaw)*forward-Math.cos(p.yaw)*side)*speed,dz=(Math.cos(p.yaw)*forward+Math.sin(p.yaw)*side)*speed;
    const blocked=q=>api.project.objects.filter(o=>o.type==='block'&&o.visible).some(o=>{
      const b=api.world?.bounds.get(o.id);return b&&q[0]>b.lo[0]-.12&&q[0]<b.hi[0]+.12&&q[2]>b.lo[2]-.12&&q[2]<b.hi[2]+.12&&q[1]-.95<b.hi[1]&&q[1]>b.lo[1];
    });
    for(const [i,d] of [[0,dx],[2,dz]]){const q=[...p.pos];q[i]+=d;if(!blocked(q))p.pos=q;}
    if(p.fly){p.pos[1]+=((keys.has(' ')||keys.has('e')?1:0)-(keys.has('q')?1:0))*speed;}
    else{
      if(keys.has(' ')&&p.ground){p.velocity=4;p.ground=false;}
      p.velocity-=9.8*dt;p.pos[1]+=p.velocity*dt;
      const [cx,,cz]=snapBlock(p.pos).map(n=>Math.round(n/BLOCK_SIZE));
      const terrain=api.project.objects.some(o=>o.type==='terrain'&&o.visible)&&Math.abs(cx)<=5&&Math.abs(cz)<=4&&(cx/5.2)**2+(cz/4.25)**2<=1.08&&!(api.project.removedCells||[]).includes(cx+','+cz);
      let floor=terrain?1.35:-Infinity;
      for(const o of api.project.objects.filter(o=>o.type==='block'&&o.visible)){
        const b=api.world?.bounds.get(o.id);
        if(b&&p.pos[0]>b.lo[0]-.1&&p.pos[0]<b.hi[0]+.1&&p.pos[2]>b.lo[2]-.1&&p.pos[2]<b.hi[2]+.1&&p.pos[1]-1.35>=b.hi[1]-.1)floor=Math.max(floor,b.hi[1]+1.35);
      }
      p.ground=p.pos[1]<=floor;
      if(p.ground){p.pos[1]=floor;p.velocity=0;}
      if(p.pos[1]<-12){p.pos=[0,1.35,2.2];p.velocity=0;p.ground=true;}
    }revision++;api.redraw();
  }
  function overlay(ctx,screen){
    if(viewMode)return;
    for(const id of ids){
      if(id===api.project.selected)continue;const b=api.world?.bounds.get(id);if(!b)continue;
      const pts=Array.from({length:8},(_,i)=>screen([i&1?b.hi[0]:b.lo[0],i&2?b.hi[1]:b.lo[1],i&4?b.hi[2]:b.lo[2]]));
      ctx.strokeStyle='#b78b63';ctx.lineWidth=1;
      for(let i=0;i<8;i++)for(const bit of [1,2,4])if(!(i&bit)&&pts[i]&&pts[i|bit]){ctx.beginPath();ctx.moveTo(...pts[i].slice(0,2));ctx.lineTo(...pts[i|bit].slice(0,2));ctx.stroke();}
    }
    const o=api.selected();
    if(api.tool==='pose'&&o?.type==='actor'){
      for(const [i,b] of rigBounds(api.resources.rig,o,api.project.frame)){
        if(i===0)continue;const p=screen(b.lo.map((v,k)=>(v+b.hi[k])/2));if(!p)continue;
        ctx.fillStyle=i===api.bone?'#ffc078':'#e1e5e8';ctx.beginPath();ctx.arc(p[0],p[1],i===api.bone?5:3,0,Math.PI*2);ctx.fill();
      }
    }
    if(boxDrag){const {x,y,cx,cy}=boxDrag;ctx.fillStyle='#d99b5e22';ctx.strokeStyle='#d99b5e';ctx.fillRect(x,y,cx-x,cy-y);ctx.strokeRect(x,y,cx-x,cy-y);}
    if(modal){ctx.fillStyle='#242629e8';ctx.fillRect(10,42,220,26);ctx.fillStyle='#efbc88';ctx.font='12px Segoe UI';ctx.fillText(modal.kind+' '+(modal.axis===null?'XYZ':'XYZ'[modal.axis])+'  '+modal.number,18,59);}
  }
  let rangeStart=1,rangeEnd=api.project.end,keyClipboard=[],keySelection=new Set();
  function selectKey(key,extend=false){
    if(!extend)keySelection.clear();
    if(extend&&keySelection.has(key))keySelection.delete(key);else keySelection.add(key);
  }
  function keyEntries(){
    return api.project.objects.flatMap(obj=>(obj.keys||[]).filter(k=>keySelection.has(k)).map(key=>({obj,key})));
  }
  function range(){return [rangeStart,Math.min(rangeEnd,api.project.end)];}
  function fitRange(){rangeStart=1;rangeEnd=api.project.end;api.refreshUI();}
  function selectedKeys(){
    const entries=keyEntries();if(entries.length)return entries;
    const o=api.selected();return o?(o.keys||[]).filter(k=>k.frame===api.project.frame).map(key=>({obj:o,key})):[];
  }
  function keyAction(action){
    const o=api.selected();if(!o)return;
    if(action==='previous'||action==='next'){
      const frames=o.keys.map(k=>k.frame).sort((a,b)=>a-b);
      const f=action==='previous'?frames.filter(n=>n<api.project.frame).at(-1):frames.find(n=>n>api.project.frame);
      if(f)api.changeFrame(f);return;
    }
    if(action==='copy'){
      const entries=selectedKeys();
      keyClipboard=entries.length?entries.map(({obj,key})=>({id:obj.id,key:structuredClone(key)})):[{id:o.id,key:{...structuredClone(evaluate(o,api.project.frame)),frame:api.project.frame}}];
      api.notify('Keyframes copied');return;
    }
    if(action==='paste'&&keyClipboard.length)api.edit(()=>{
      const first=Math.min(...keyClipboard.map(e=>e.key.frame)),single=new Set(keyClipboard.map(e=>e.id)).size===1;
      keySelection.clear();
      for(const e of keyClipboard){
        const dest=single?o:api.project.objects.find(x=>x.id===e.id);if(!dest)continue;
        const frame=api.project.frame+e.key.frame-first;if(frame>api.project.end)continue;
        insertKey(dest,frame,e.key);keySelection.add(dest.keys.find(k=>k.frame===frame));
      }
    });
    if(action==='delete')api.edit(()=>{
      for(const {obj,key} of selectedKeys())obj.keys=obj.keys.filter(k=>k!==key);
      keySelection.clear();
    });
  }
  $('timelineMenu').onclick=e=>api.menu(e.currentTarget,[
    ['Previous key','prev',()=>keyAction('previous')],['Next key','next',()=>keyAction('next')],null,
    ['Copy keyframes','copy',()=>keyAction('copy')],['Paste keyframes','key',()=>keyAction('paste')],
    ['Delete selected keys','trash',()=>keyAction('delete')],['Fit timeline','focus',fitRange],['Timeline settings','sliders',settings]
  ]);
  $('sceneMenu').onclick=e=>api.menu(e.currentTarget,[
    ['Scene settings','sliders',settings],['Add camera','camera',addCamera],['Camera view','eye',toggleCamera],
    ['Cut to camera','key',addCut],['Add point light','sun',()=>addObject('light','Point light',{pos:[1,2,1],power:3,color:[1,.8,.55]})],null,
    ['Add text','image',addText],['Import picture','upload',importPicture],['Import OBJ mesh','box',importMesh],['Import audio','film',importAudio],
    ['Import block scene','folderOpen',importWorld],['Import Bloxd map','folderOpen',importMap],['Import Bloxd schematic','box',importSchematic],
    ['Import recording JSON','film',importRecording],['Import Bloxd replay','film',importNativeReplay],['Import decoded replay','film',importDecodedReplay]
  ]);
  $('addMenu').onclick=e=>api.menu(e.currentTarget,[
    ['Player','person',()=>{const o=addObject('actor','Player',{preset:'bob',scale:[PLAYER_SCALE,PLAYER_SCALE,PLAYER_SCALE]});api.resources.skin('bob').then(([key])=>{o.texture=key;bump();});}],
    ['Camera','camera',addCamera],['Point light','sun',()=>addObject('light','Point light',{pos:[1,2,1],power:3})],
    ['Text','image',addText],['Place blocks','box',()=>api.setTool('block')],null,
    ['Import mesh','upload',importMesh],['Import picture','image',importPicture]
  ]);
  $('playMode').onclick=playMode;
  $('timelineCanvas').addEventListener('wheel',e=>{
    const pane=e.currentTarget.parentElement;
    if(!e.ctrlKey&&!e.shiftKey&&pane.scrollHeight>pane.clientHeight)return;
    e.preventDefault();const end=api.project.end;
    if(e.shiftKey){
      const span=rangeEnd-rangeStart,delta=Math.sign(e.deltaY)*Math.max(1,span*.12);
      rangeStart=clamp(rangeStart+delta,1,Math.max(1,end-span));rangeEnd=Math.min(end,rangeStart+span);
    }else{
      const r=e.currentTarget.getBoundingClientRect(),t=clamp((e.clientX-r.left)/r.width,0,1),span=rangeEnd-rangeStart;
      const next=clamp(span*Math.exp(e.deltaY*.0015),10,Math.max(10,end-1)),anchor=rangeStart+t*span;
      rangeStart=clamp(anchor-t*next,1,Math.max(1,end-next));rangeEnd=Math.min(end,rangeStart+next);
    }api.refreshUI();
  },{passive:false});
  $('timelineCanvas').parentElement.addEventListener('scroll',e=>{$('trackLabels').scrollTop=e.currentTarget.scrollTop;});
  $('timelineCanvas').addEventListener('contextmenu',e=>{e.preventDefault();api.menu($('timelineMenu'),[
    ['Copy pose','copy',()=>keyAction('copy')],['Paste pose','key',()=>keyAction('paste')],['Delete key','trash',()=>keyAction('delete')]
  ]);});
  const coords=e=>{const r=api.canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
  function hitAt(x,y){
    let id=null,best=Infinity;const ray=api.rayAt(x,y);
    for(const [key,b] of api.world?.bounds||[]){const h=rayBox(api.eye,ray,b);if(h&&h.distance<best){best=h.distance;id=key;}}
    return id;
  }
  api.canvas.addEventListener('pointerdown',e=>{
    pointer=coords(e);
    if(modal){e.stopImmediatePropagation();e.preventDefault();finish(e.button===0);return;}
    if(viewMode==='play'){
      e.stopImmediatePropagation();e.preventDefault();
      if(!document.pointerLockElement){api.canvas.requestPointerLock?.();return;}
      voxelAction(e.button===2,api.canvas.clientWidth/2,api.canvas.clientHeight/2);return;
    }
    if(viewMode==='camera'){e.stopImmediatePropagation();return;}
    if(api.tool==='block'&&!e.altKey&&(e.button===0||e.button===2)){
      e.stopImmediatePropagation();e.preventDefault();voxelAction(e.button===0,...pointer);return;
    }
    if(e.button===0&&e.shiftKey&&!e.altKey){
      e.stopImmediatePropagation();e.preventDefault();
      boxDrag={x:pointer[0],y:pointer[1],cx:pointer[0],cy:pointer[1]};api.canvas.setPointerCapture(e.pointerId);bump();return;
    }
    if(e.button===0&&api.tool==='pose'){
      const o=api.selected();
      if(o?.type==='actor'){
        let best=Infinity,part=null;const ray=api.rayAt(...pointer);
        for(const [i,b] of rigBounds(api.resources.rig,o,api.project.frame)){
          const h=rayBox(api.eye,ray,b);if(h&&h.distance<best){best=h.distance;part=i;}
        }
        if(part!==null){e.stopImmediatePropagation();api.bone=part;api.refreshInspector();bump();return;}
      }
    }
  },true);
  api.canvas.addEventListener('pointermove',e=>{
    pointer=coords(e);
    if(viewMode==='play'&&document.pointerLockElement===api.canvas&&playState){
      playState.yaw+=e.movementX*.0025;playState.pitch=clamp(playState.pitch-e.movementY*.0025,-1.5,1.5);bump();return;
    }
    if(boxDrag){boxDrag.cx=pointer[0];boxDrag.cy=pointer[1];bump();}
    if(modal&&!modal.number){
      const dx=pointer[0]-modal.start[0],dy=pointer[1]-modal.start[1];
      preview(modal.kind==='rotate'?dx*.5:modal.kind==='scale'?(dx-dy)*.006:(dx-dy)*.012);
    }
  },true);
  api.canvas.addEventListener('pointerup',e=>{
    if(!boxDrag)return;e.stopImmediatePropagation();
    const b=boxDrag;boxDrag=null;
    if(Math.hypot(b.cx-b.x,b.cy-b.y)<5){
      const id=hitAt(b.x,b.y);if(id){const list=new Set(ids);list.has(id)?list.delete(id):list.add(id);choose([...list]);}
    }else{
      const left=Math.min(b.x,b.cx),right=Math.max(b.x,b.cx),top=Math.min(b.y,b.cy),bottom=Math.max(b.y,b.cy);
      const list=new Set(ids);
      for(const [id,bound] of api.world?.bounds||[]){
        const p=api.screen(bound.lo.map((v,i)=>(v+bound.hi[i])/2));
        if(p&&p[0]>=left&&p[0]<=right&&p[1]>=top&&p[1]<=bottom)list.add(id);
      }choose([...list]);
    }bump();
  },true);
  document.addEventListener('pointerlockchange',()=>{if(!document.pointerLockElement&&viewMode==='play')playMode();});
  document.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()),true);
  window.addEventListener('blur',()=>keys.clear());
  document.addEventListener('keydown',e=>{
    if(e.target.matches('input,select,textarea')||$('dialog').open)return;
    const k=e.key.toLowerCase(),consume=()=>{e.preventDefault();e.stopImmediatePropagation();};
    if(viewMode==='play'){
      if(k==='escape'){playMode();consume();return;}
      if(k==='f'){playState.fly=!playState.fly;api.notify(playState.fly?'Fly enabled':'Fly disabled');consume();return;}
      if(/^[1-9]$/.test(k)){hot=+k-1;drawHud();consume();return;}
      if(['w','a','s','d',' ','shift','q','e'].includes(k)){keys.add(k);consume();return;}
      return;
    }
    if(modal){
      if(k==='escape'){finish(false);consume();return;}
      if(k==='enter'){finish(true);consume();return;}
      if(['x','y','z'].includes(k)){modal.axis=modal.axis==='xyz'.indexOf(k)?null:'xyz'.indexOf(k);preview(Number(modal.number)||0);consume();return;}
      if(/^[0-9.-]$/.test(k)||k==='backspace'){
        modal.number=k==='backspace'?modal.number.slice(0,-1):modal.number+k;preview(Number(modal.number)||0);consume();return;
      }return;
    }
    if(e.shiftKey&&k==='p'){playMode();consume();return;}
    if(e.shiftKey&&k==='d'){duplicateSelection();consume();return;}
    if(e.altKey&&k==='a'){choose([]);consume();return;}
    if(e.ctrlKey&&k==='a'){choose(api.project.objects.filter(o=>o.visible).map(o=>o.id));consume();return;}
    if(e.ctrlKey&&k==='i'){choose(api.project.objects.filter(o=>o.visible&&!ids.has(o.id)).map(o=>o.id));consume();return;}
    if(e.ctrlKey&&k==='c'){keyAction('copy');consume();return;}
    if(e.ctrlKey&&k==='v'){keyAction('paste');consume();return;}
    if(e.altKey&&['g','r','s'].includes(k)){
      const field={g:'pos',r:'rot',s:'scale'}[k],v=field==='scale'?[1,1,1]:[0,0,0];
      api.edit(()=>selectedObjects().forEach(o=>setAtFrame(o,api.project.frame,{[field]:field==='scale'&&o.type==='actor'?[PLAYER_SCALE,PLAYER_SCALE,PLAYER_SCALE]:v})));consume();return;
    }
    if(k==='h'){
      api.edit(()=>{if(e.altKey)api.project.objects.forEach(o=>o.visible=true);else selectedObjects().forEach(o=>o.visible=false);});consume();return;
    }
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&['g','r','s'].includes(k)){
      startTransform({g:'move',r:'rotate',s:'scale'}[k]);consume();return;
    }
    if(k==='a'&&!e.ctrlKey){choose(api.project.objects.filter(o=>o.visible).map(o=>o.id));consume();return;}
    if(k==='c'&&!e.ctrlKey){toggleCamera();consume();return;}
    if(k==='arrowup'||k==='arrowdown'){keyAction(k==='arrowup'?'previous':'next');consume();return;}
    if(k==='escape'&&viewMode){viewMode='';bump();consume();}
  },true);
  applyBackground();
  return {get revision(){return revision;},sync,view,lighting,loadSurfaces,inspector,overlay,tick,range,selectKey,keyEntries,exportAudio,isKeySelected:k=>keySelection.has(k)};
}
