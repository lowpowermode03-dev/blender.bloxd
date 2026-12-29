import {AssetStore,Renderer,lookAt,perspective,multiply,project,sub,add,mul,norm,cross,rad,sampleClip} from './engine.js';
import {Resources,boneNames,titleCase} from './resources.js';
import {entity,initialProject,evaluate,insertKey,applyClip,buildWorld,migrateProject,BLOCK_SIZE,PLAYER_SCALE} from './world.js';
import {mirrorPose,rigBounds,rayBox,setAtFrame,cameraRotation,cameraView,shotAt,snapBlock,parseSceneImport,parseRecording,moveSelection} from './editor-tools.js';
import {installWorkbench} from './workbench.js';
import {installAdvanced} from './advanced.js';
import {freePlacement} from './placement.js';
import {zipFiles} from './sequence.js';
import {icon,hydrate} from './icons.js';
const $=id=>document.getElementById(id), esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const canvas=$('scene'),overlay=$('overlay'),viewport=$('viewport'),ctx=overlay.getContext('2d');
hydrate();
let projectData=initialProject(),renderer,resources,store,world,dirty=true,grid=true,lit=true,tool='select',category='Actors',bone=2;
let playing=false,recording=false,lastTime=0,accum=0,undoStack=[],redoStack=[],saveTimer,toastTimer,drag=null,handles=[],vp,eye,viewW=1,viewH=1,workbench,advanced,viewTarget=[0,0,0],viewFov=42;
const camera={yaw:.55,pitch:.34,distance:9.6,target:[0,-.05,0],mode:'Perspective'};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function notify(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2300);}
function selected(){return projectData.objects.find(o=>o.id===projectData.selected);}
function snapshot(){return JSON.stringify(projectData,(k,v)=>k==='texture'?undefined:v);}
function remember(){undoStack.push(snapshot());if(undoStack.length>40)undoStack.shift();redoStack=[];historyButtons();}
function historyButtons(){$('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;}
function saveLocal(){
  $('saveDot').style.background='#e4b46c';clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{try{localStorage.setItem('bloxd-studio-project',snapshot());$('saveDot').style.background='';}catch{$('saveDot').title='Local storage unavailable';}},350);
}
function invalidate(){dirty=true;saveLocal();}
async function hydrateProject(){
  for(const obj of projectData.objects){
    if(obj.type==='actor'){if(obj.customSkin)await loadCustomSkin(obj);else [obj.texture]=await resources.skin(obj.appearance||obj.preset||'bob');}
    if(obj.asset&&(obj.type==='mob'||obj.type==='item'))await resources.model(obj.asset);
  }
  if(!selected())projectData.selected=projectData.objects[0]?.id;
  workbench?.sync(projectData.selected);
  await workbench?.loadSurfaces();dirty=true;refreshUI();
}
async function restore(text){
  const p=JSON.parse(text);if(p.version!==1||!Array.isArray(p.objects))throw Error('Unsupported project format');
  playing=false;projectData=migrateProject(p);await hydrateProject();saveLocal();
}
async function historyStep(redo){
  const from=redo?redoStack:undoStack,to=redo?undoStack:redoStack;if(!from.length)return;
  to.push(snapshot());await restore(from.pop());historyButtons();notify(redo?'Redone':'Undone');
}
function edit(fn){remember();fn();invalidate();refreshUI();}
function current(){const o=selected();return o?evaluate(o,projectData.frame):null;}
function updateObject(changes){
  const o=selected();if(!o)return;
  const val={...evaluate(o,projectData.frame),...changes};
  if(o.keys.length)insertKey(o,projectData.frame,val);
  else Object.assign(o,changes);
}
function changeFrame(n){projectData.frame=clamp(Math.round(n),1,projectData.end);dirty=true;refreshTimeline();refreshInspector();saveLocal();}
function setTool(t){tool=t;document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));canvas.style.cursor=t==='block'?'crosshair':t==='pose'?'pointer':'default';if(t==='pose'&&selected()?.type!=='actor')notify('Select a character to pose');}
function section(title,body){return `<div class="prop-section"><div class="prop-title">${title}</div>${body}</div>`;}
function xyz(label,field,values){
  return `<label class="prop-label">${label}</label><div class="xyz">${values.map((v,i)=>`<label class="axis-input"><span>${'XYZ'[i]}</span><input type="number" step="0.1" data-field="${field}" data-axis="${i}" value="${+v.toFixed(2)}"></label>`).join('')}</div>`;
}
function refreshInspector(){
  const o=selected(),v=current(),el=$('inspectorContent');
  if(!o){el.innerHTML='<p class="prop-help">Select an object to inspect it.</p>';return;}
  let html=section('Object',`<label class="prop-label">Name</label><input class="prop-input" id="objectName" value="${esc(o.name)}">
    <p class="prop-help">${esc(titleCase(o.type))} · Scene object</p>`);
  html+=section('Transform',xyz('Location','pos',v.pos)+xyz('Rotation °','rot',v.rot)+xyz('Scale','scale',v.scale));
  if(o.type==='actor'){
    const clips=Object.entries(resources.data.clips);
    html+=section('Character rig',`<label class="prop-label">Skin preset</label><select class="prop-input" id="skinSelect">${Object.keys(resources.data.presets).map(n=>`<option value="${esc(n)}" ${o.preset===n?'selected':''}>${esc(titleCase(n))}</option>`).join('')}</select>
      <label class="prop-label">Bone</label><select class="prop-input" id="boneSelect">${boneNames.map((n,i)=>`<option value="${i}" ${bone===i?'selected':''}>${n}</option>`).join('')}</select>
      ${xyz('Bone rotation °','bone',v.pose?.[bone]||[0,0,0])}
      <label class="prop-label">Motion preset</label><select class="prop-input" id="clipSelect"><option value="">Choose motion…</option>${clips.map(([k,c])=>`<option value="${esc(k)}">${esc(c.name)}</option>`).join('')}</select>
      <button class="wide-button" id="applyClip">Apply motion</button>`);
    const config=o.appearance||resources.data.presets[o.preset]||resources.defaultPreset;
    html+=`<details class="appearance-details"><summary>Appearance slots</summary>${['skin','head','eyebrows','eyes','body','legs','shoes','hat','back','hands'].filter(k=>resources.data.items[k]?.length).map(k=>`<label class="prop-label">${titleCase(k)}</label><select class="prop-input" data-slot="${k}">${resources.data.items[k].map(item=>`<option value="${esc(item[0])}" ${config[k]===item[0]?'selected':''}>${esc(titleCase(item[0]))}</option>`).join('')}</select>`).join('')}</details>`;
  }else if(o.type==='mob'){
    const nodes=resources.models.get(o.asset)?.model.nodes||[];
    html+=section('Creature rig',`<label class="prop-label">Joint</label><select class="prop-input" id="jointSelect">${nodes.map(n=>`<option value="${esc(n.name)}" ${bone===n.name?'selected':''}>${esc(n.name)}</option>`).join('')}</select>
      ${xyz('Joint rotation °','joint',v.pose?.[typeof bone==='string'?bone:nodes[0]?.name]||[0,0,0])}
      <button class="wide-button" id="mobWalk">Create walk cycle</button>`);
  }else if(o.type==='item'){
    html+=section('Held item',`<label class="prop-label">Character</label><select class="prop-input" id="parentActor"><option value="">Unattached</option>${projectData.objects.filter(a=>a.type==='actor').map(a=>`<option value="${esc(a.id)}" ${o.parentActor===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>
      <label class="prop-label">Hand</label><select class="prop-input" id="handSelect"><option value="right">Right</option><option value="left" ${o.hand==='left'?'selected':''}>Left</option></select>
      <p class="prop-help">Attached items follow the selected hand. Location and rotation become local offsets.</p>`);
  }else if(o.type==='block'){
    html+=section('Block',`<label class="prop-label">Material</label><select class="prop-input" id="blockSelect">${Object.keys(resources.data.tileOf).map(n=>`<option ${n===o.tile?'selected':''} value="${esc(n)}">${esc(titleCase(n))}</option>`).join('')}</select>`);
  }
  html+=section('Animation',`<button class="wide-button accent" id="keyButton">${icon('key')} Insert keyframe</button>
    <button class="wide-button" id="deleteKey" ${o.keys.some(k=>k.frame===projectData.frame)?'':'disabled'}>Remove key at frame</button>
    <p class="prop-help">${o.keys.length} key${o.keys.length===1?'':'s'} · Frame ${projectData.frame}</p>`);
  html+=`<div class="prop-actions"><button id="duplicate">Duplicate</button><button class="danger" id="deleteObject">Delete</button></div>`;
  el.innerHTML=html;
  $('objectName').onchange=e=>edit(()=>o.name=e.target.value.trim()||o.name);
  el.querySelectorAll('[data-field]').forEach(input=>input.onchange=()=>{
    const field=input.dataset.field,axis=+input.dataset.axis,n=Number(input.value);if(!Number.isFinite(n))return;
    edit(()=>{
      const v=current();
      if(field==='bone'||field==='joint'){const key=field==='bone'?bone:($('jointSelect')?.value||bone);const pose=structuredClone(v.pose||{});pose[key]||=[0,0,0];pose[key][axis]=n;updateObject({pose});}
      else{const a=[...v[field]];a[axis]=field==='scale'?Math.max(.02,n):n;updateObject({[field]:a});}
    });
  });
  if($('boneSelect'))$('boneSelect').onchange=e=>{bone=+e.target.value;refreshInspector();};
  if($('skinSelect'))$('skinSelect').onchange=async e=>{remember();o.preset=e.target.value;delete o.appearance;delete o.customSkin;[o.texture]=await resources.skin(o.preset);invalidate();refreshUI();};
  el.querySelectorAll('[data-slot]').forEach(s=>s.onchange=async()=>{
    remember();o.appearance={...(o.appearance||resources.data.presets[o.preset]),[s.dataset.slot]:s.value};delete o.customSkin;
    [o.texture]=await resources.skin(o.appearance);invalidate();refreshUI();
  });
  if($('jointSelect'))$('jointSelect').onchange=e=>{bone=e.target.value;refreshInspector();};
  if($('mobWalk'))$('mobWalk').onclick=()=>edit(()=>{
    const nodes=resources.models.get(o.asset)?.model.nodes||[];o.keys=[];
    for(let f=1;f<=projectData.end;f+=4){
      const pose={};for(const n of nodes){if(/leg|arm|wing|tail/i.test(n.name)){const sign=/right|\.R/i.test(n.name)?-1:1;pose[n.name]=[Math.sin((f-1)*Math.PI/12)*35*sign,0,0];}}
      insertKey(o,f,{...o,pose});
    }
    projectData.frame=1;
  });
  if($('blockSelect'))$('blockSelect').onchange=e=>edit(()=>o.tile=e.target.value);
  if($('parentActor'))$('parentActor').onchange=e=>edit(()=>{
    const parent=e.target.value;o.parentActor=parent||undefined;
    if(parent)delete o.parentId;
    o.pos=parent?[0,0,0]:freePlacement(projectData,world?.bounds);
    o.rot=[0,0,0];o.scale=[1,1,1];o.keys=[];
  });
  if($('handSelect'))$('handSelect').onchange=e=>edit(()=>o.hand=e.target.value);
  if($('applyClip'))$('applyClip').onclick=()=>{
    const clip=resources.data.clips[$('clipSelect').value];if(!clip){notify('Choose a motion preset');return;}
    edit(()=>{applyClip(o,clip,1,projectData.end);projectData.frame=1;});notify('Motion added as editable keys');
  };
  $('keyButton').onclick=()=>edit(()=>insertKey(o,projectData.frame,current()));
  $('deleteKey').onclick=()=>edit(()=>o.keys=o.keys.filter(k=>k.frame!==projectData.frame));
  $('duplicate').onclick=duplicate; $('deleteObject').onclick=removeObject;
  workbench?.inspector(o,v);
  advanced?.inspector(o);
}
function duplicate(){const o=selected();if(!o)return;edit(()=>{
  const copy=structuredClone(o);copy.id=crypto.randomUUID();copy.name+=' copy';copy.pos[0]+=.8;copy.keys=[];projectData.objects.push(copy);select(copy.id);
});}
function removeObject(){const o=selected();if(!o)return;edit(()=>{
  for(const x of projectData.objects)if(x.parentActor===o.id){
    delete x.parentActor;x.pos=[...o.pos];x.rot=[...o.rot];x.keys=[];
  }
  projectData.objects=projectData.objects.filter(x=>x.id!==o.id);select(projectData.objects[0]?.id);
});}
function refreshOutliner(){
  const el=$('outlinerList');el.innerHTML=projectData.objects.map(o=>`<div class="out-row ${o.id===projectData.selected?'selected':''}">
    <span class="icon">${icon(o.type==='actor'?'person':o.type==='mob'?'person':'box')}</span>
    <span class="out-name" data-select="${esc(o.id)}">${esc(o.name)}</span>
    <button data-visible="${esc(o.id)}" title="Toggle visibility" style="opacity:${o.visible?1:.35}">${icon('eye')}</button></div>`).join('');
  el.querySelectorAll('[data-select]').forEach(b=>b.onclick=()=>select(b.dataset.select));
  el.querySelectorAll('[data-visible]').forEach(b=>b.onclick=()=>edit(()=>{const o=projectData.objects.find(x=>x.id===b.dataset.visible);o.visible=!o.visible;}));
}
function select(id){projectData.selected=id;workbench?.sync(id);refreshUI();saveLocal();}
function refreshUI(){
  $('projectName').value=projectData.name;refreshOutliner();refreshInspector();refreshTimeline();historyButtons();
  $('sceneStats').textContent=projectData.objects.length+' objects';
}
// Library cards are loaded on demand, with a bounded initial page.
let libraryVersion=0,libraryPage=60;
function libraryEntries(){
  if(category==='Actors')return Object.keys(resources.data.presets).map(n=>({name:titleCase(n),id:n,kind:'actor'}));
  if(category==='Mobs')return Object.keys(store.index.files).filter(p=>/^mobs\/.*\.bin$/.test(p)).map(p=>({name:p.slice(5,-4),id:p,kind:'mob',thumb:'mobpics/'+p.slice(5,-4)+'/0.png'}));
  if(category==='Blocks')return Object.keys(resources.data.tileOf).filter(n=>n!=='?').map(n=>({name:titleCase(n),id:n,kind:'block'}));
  return Object.keys(store.index.files).filter(p=>/^held\/.*\.bin$/.test(p)).map(p=>({name:p.slice(5,-4),id:p,kind:'item'}));
}
function tileThumb(c,tile){
  c.width=120;c.height=100;const g=c.getContext('2d');g.imageSmoothingEnabled=false;
  const x=(tile%32)*16,y=Math.floor(tile/32)*16;
  const face=(p,a,b,d,shade)=>{
    g.save();g.beginPath();g.moveTo(...p);g.lineTo(p[0]+a[0],p[1]+a[1]);g.lineTo(p[0]+a[0]+b[0],p[1]+a[1]+b[1]);g.lineTo(p[0]+b[0],p[1]+b[1]);g.closePath();g.clip();
    g.transform(a[0]/16,a[1]/16,b[0]/16,b[1]/16,p[0],p[1]);g.drawImage(resources.tileImage||resources._tiles,x,y,16,16,0,0,16,16);
    if(shade){g.fillStyle='rgba(15,20,40,'+shade+')';g.fillRect(0,0,16,16);}g.restore();
  };
  face([25,36],[35,19],[0,29],0,.13);face([60,55],[35,-19],[0,29],0,.31);face([60,17],[35,19],[-35,19],0,0);
}
async function renderLibrary(){
  const version=++libraryVersion,query=$('assetSearch').value.toLowerCase().trim(),gridEl=$('assetGrid');
  let entries=libraryEntries().filter(x=>x.name.toLowerCase().includes(query));
  if(category==='Actors'&&!query){const order=['bob','emma','leo','isabel','sanjay','imara'];entries.sort((a,b)=>(order.includes(a.id)?order.indexOf(a.id):100)-(order.includes(b.id)?order.indexOf(b.id):100));}
  $('categoryTitle').textContent={Actors:'Character presets',Mobs:'Creature rigs',Blocks:'Block materials',Props:'Held models'}[category];
  $('assetCount').textContent=entries.length+' assets';gridEl.innerHTML='';
  const cards=[];
  for(const entry of entries.slice(0,libraryPage)){
    const button=document.createElement('button');button.className='asset-card';button.title='Add '+entry.name;
    button.innerHTML=`<span class="asset-art"></span><span class="asset-name">${esc(entry.name)}</span>`;
    button.onclick=()=>addAsset(entry).catch(e=>notify(e.message));gridEl.append(button);cards.push([button,entry]);
  }
  if(entries.length>libraryPage){
    const more=document.createElement('button');more.className='wide-button';more.textContent='Load more assets';more.onclick=()=>{libraryPage+=60;renderLibrary();};gridEl.after(more);more.classList.add('library-more');
  }
  document.querySelectorAll('.library-more').forEach((el,i,a)=>{if(i<a.length-1||entries.length<=libraryPage)el.remove();});
  for(const [button,e] of cards){
    if(version!==libraryVersion)return;
    const art=button.querySelector('.asset-art');
    try{
      if(e.kind==='actor'){
        const [,skin]=await resources.skin(e.id),c=document.createElement('canvas');c.width=160;c.height=160;resources.actorThumbnail(c,skin);art.append(c);
      }else if(e.kind==='block'){
        const c=document.createElement('canvas');tileThumb(c,resources.blockTile(e.id));art.append(c);
      }else{
        const im=document.createElement('img');let path=e.thumb;
        if(e.kind==='item'){
          const clean=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
          path=Object.keys(store.index.files).find(p=>p.startsWith('itempics/')&&clean(p.slice(9,-4))===clean(e.name));
        }
        if(path&&store.index.files[path]){im.src=await store.url(path);art.append(im);}else{art.innerHTML=icon('box');}
      }
    }catch{art.innerHTML=icon('box');}
  }
}
async function addAsset(e){
  const o=entity(e.kind,e.name,[0,0,0]);
  if(e.kind==='actor'){o.preset=e.id;[o.texture]=await resources.skin(e.id);o.scale=[PLAYER_SCALE,PLAYER_SCALE,PLAYER_SCALE];}
  else if(e.kind==='block'){o.tile=e.id;window.lastTile=e.id;}
  else{o.asset=e.id;await resources.model(e.id);}
  o.pos=freePlacement(projectData,world?.bounds);
  edit(()=>{projectData.objects.push(o);select(o.id);});notify(e.name+' added');
}
function setCategory(c){category=c;libraryPage=60;document.querySelectorAll('[data-category]').forEach(b=>b.classList.toggle('active',b.dataset.category===c));renderLibrary();}
function resize(){
  const rect=viewport.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
  viewW=rect.width;viewH=rect.height;if(!viewW||!viewH)return;
  for(const c of [canvas,overlay]){c.width=Math.round(viewW*dpr);c.height=Math.round(viewH*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);drawTimeline();dirty=true;
}
function cameraMatrices(){
  const {yaw,pitch,distance:d,target:t}=camera;
  const view=workbench?.view();
  eye=view?.eye||add(t,[Math.sin(yaw)*Math.cos(pitch)*d,Math.sin(pitch)*d,Math.cos(yaw)*Math.cos(pitch)*d]);
  viewTarget=view?.target||t;viewFov=view?.fov||42;
  vp=multiply(perspective(viewFov,viewW/viewH,.05,Math.max(150,camera.distance*5)),lookAt(eye,viewTarget));
}
function screen(p){return project(vp,p,viewW,viewH);}
const corners=({lo,hi})=>Array.from({length:8},(_,i)=>[i&1?hi[0]:lo[0],i&2?hi[1]:lo[1],i&4?hi[2]:lo[2]]);
function drawOverlay(){
  ctx.clearRect(0,0,viewW,viewH);handles=[];
  const o=selected(),bound=world?.bounds.get(o?.id);
  if(bound&&o.visible&&!workbench?.view()){
    const points=corners(bound).map(screen);
    ctx.strokeStyle='rgba(236,171,107,.9)';ctx.lineWidth=1.2;
    for(let i=0;i<8;i++)for(const bit of [1,2,4]){
      if(i&bit)continue;const a=points[i],b=points[i|bit];if(!a||!b)continue;
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(a[0]+(b[0]-a[0])*.13,a[1]+(b[1]-a[1])*.13);
      ctx.moveTo(b[0],b[1]);ctx.lineTo(b[0]+(a[0]-b[0])*.13,b[1]+(a[1]-b[1])*.13);ctx.stroke();
    }
    if(tool==='move'||tool==='rotate'||tool==='scale'){
      const center=bound.lo.map((v,i)=>(v+bound.hi[i])/2),p=screen(center);
      if(p){
        const colors=['#f0818a','#78d9a5','#82aaff'];
        for(let i=0;i<3;i++){
          const q=[...center];q[i]+=1.15;const s=screen(q);if(!s)continue;
          ctx.strokeStyle=colors[i];ctx.fillStyle=colors[i];ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(s[0],s[1]);ctx.stroke();
          ctx.beginPath();ctx.arc(s[0],s[1],5,0,Math.PI*2);ctx.fill();
          ctx.font='bold 11px Segoe UI';ctx.fillText('XYZ'[i],s[0]+7,s[1]-5);handles.push({axis:i,from:p,to:s});
        }
      }
    }
  }
  workbench?.overlay(ctx,screen);
  const right=norm(cross([0,1,0],sub(eye,viewTarget))),up=norm(cross(norm(sub(eye,viewTarget)),right));
  const axes=[[1,0,0],[0,1,0],[0,0,1]],colors=['#f08a91','#79d7a4','#84aaff'];
  const lines=axes.map((a,i)=>({x:36+23*a.reduce((s,v,k)=>s+v*right[k],0),y:36-23*a.reduce((s,v,k)=>s+v*up[k],0),c:colors[i],label:'XYZ'[i]}));
  $('axisWidget').innerHTML=`<svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="29" fill="#252737" fill-opacity=".65" stroke="#55566a"/>${lines.map(a=>`<path d="M36 36L${a.x} ${a.y}" stroke="${a.c}" stroke-width="2"/><circle cx="${a.x}" cy="${a.y}" r="8" fill="${a.c}"/><text x="${a.x}" y="${a.y+3.5}" font-size="10" font-weight="700" text-anchor="middle" fill="#222536">${a.label}</text>`).join('')}</svg>`;
}
let tracks=[];
function refreshTimeline(){
  $('frameInput').value=projectData.frame;$('frameInput').max=projectData.end;
  const sel=selected();tracks=[...(sel?[sel]:[]),...projectData.objects.filter(o=>o.id!==sel?.id&&o.keys.length)];
  $('trackLabels').innerHTML=tracks.map((o,i)=>`<div class="track-label ${i===0?'selected':''}" title="${esc(o.name)}">${i===0?'◆':'◇'} &nbsp;${esc(o.name)}</div>`).join('');
  drawTimeline();
}
function drawTimeline(){
  const c=$('timelineCanvas'),pane=c.parentElement;
  c.style.height=Math.max(pane.clientHeight,26+tracks.length*25)+'px';
  const r=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
  if(!r.width||!r.height)return;
  c.width=Math.round(r.width*dpr);c.height=Math.round(r.height*dpr);
  const g=c.getContext('2d');g.scale(dpr,dpr);const w=r.width,h=r.height,[start,end]=workbench?.range()||[1,projectData.end],px=f=>12+(f-start)/Math.max(1,end-start)*(w-24);
  g.fillStyle='#242629';g.fillRect(0,0,w,26);
  const step=w<360?20:10;
  for(let f=Math.max(1,Math.floor(start/step)*step);f<=end;f+=step){
    if(f<start)continue;
    const x=px(f);g.strokeStyle='#343642';g.beginPath();g.moveTo(x,23);g.lineTo(x,h);g.stroke();
    g.font='10px Segoe UI';g.fillStyle='#969bad';g.fillText(String(f),x-4,15);
  }
  tracks.forEach((o,i)=>{
    const y=26+i*25;g.fillStyle=i===0?'#41352b':'#292b2e';g.fillRect(0,y,w,24);
    if(o.type==='sound'){
      const x=px(o.startFrame||1),right=px((o.startFrame||1)+(o.duration||1)*projectData.fps);
      g.fillStyle='#527563';g.fillRect(Math.max(0,x),y+3,Math.max(0,Math.min(w,right)-Math.max(0,x)),18);
    }
    g.strokeStyle='#343541';g.beginPath();g.moveTo(0,y+24.5);g.lineTo(w,y+24.5);g.stroke();
    for(const k of o.keys){
      const x=px(k.frame),cy=y+12;g.fillStyle=workbench?.isKeySelected(k)?'#ffdf9d':k.frame===projectData.frame?'#f0c698':'#c58c54';g.beginPath();g.moveTo(x,cy-5);g.lineTo(x+5,cy);g.lineTo(x,cy+5);g.lineTo(x-5,cy);g.closePath();g.fill();
    }
  });
  const x=px(projectData.frame);g.strokeStyle='#e2a66d';g.lineWidth=1.5;g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();
  g.fillStyle='#d99b5e';g.beginPath();g.moveTo(x-6,0);g.lineTo(x+6,0);g.lineTo(x+6,13);g.lineTo(x,19);g.lineTo(x-6,13);g.closePath();g.fill();
}
let timeDrag=null;
function timelineFrame(e){const r=$('timelineCanvas').getBoundingClientRect(),[a,b]=workbench?.range()||[1,projectData.end];return clamp(Math.round(a+(e.clientX-r.left-12)/(r.width-24)*(b-a)),1,projectData.end);}
$('timelineCanvas').onpointerdown=e=>{
  const r=e.currentTarget.getBoundingClientRect(),row=Math.floor((e.clientY-r.top-26)/25),f=timelineFrame(e),o=tracks[row];
  const [a,b]=workbench?.range()||[1,projectData.end];
  const key=o?.keys.find(k=>Math.abs(k.frame-f)<=((b-a)/(r.width-24))*5);
  if(key){remember();e.currentTarget.setPointerCapture(e.pointerId);select(o.id);workbench?.selectKey(key,e.shiftKey);
    const entries=workbench?.keyEntries()||[];timeDrag={key,origin:key.frame,entries:(entries.some(e=>e.key===key)?entries:[{obj:o,key}]).map(e=>({...e,frame:e.key.frame}))};
    projectData.frame=key.frame;dirty=true;drawTimeline();}
  else changeFrame(f);
};
$('timelineCanvas').onpointermove=e=>{if(timeDrag){
  const min=Math.min(...timeDrag.entries.map(e=>e.frame)),max=Math.max(...timeDrag.entries.map(e=>e.frame));
  const delta=clamp(timelineFrame(e)-timeDrag.origin,1-min,projectData.end-max);
  for(const item of timeDrag.entries)item.key.frame=item.frame+delta;
  projectData.frame=timeDrag.key.frame;drawTimeline();dirty=true;
}};
$('timelineCanvas').onpointerup=()=>{if(timeDrag){
  for(const obj of new Set(timeDrag.entries.map(e=>e.obj))){
    const moving=new Set(timeDrag.entries.filter(e=>e.obj===obj).map(e=>e.key)),frames=new Set([...moving].map(k=>k.frame));
    obj.keys=obj.keys.filter(k=>moving.has(k)||!frames.has(k.frame)).sort((a,b)=>a.frame-b.frame);
  }
  timeDrag=null;invalidate();refreshUI();
}};
function togglePlay(){
  playing=!playing;lastTime=0;accum=0;$('play').innerHTML=icon(playing?'pause':'play');if(playing&&projectData.frame>=projectData.end)projectData.frame=1;
}
function rayAt(x,y){
  const forward=norm(sub(viewTarget,eye)),right=norm(cross(forward,[0,1,0])),up=norm(cross(right,forward)),t=Math.tan(rad(viewFov)/2);
  return norm(add(forward,add(mul(right,(x/viewW*2-1)*t*viewW/viewH),mul(up,(1-y/viewH*2)*t))));
}
function intersect(ray,b){
  let near=-Infinity,far=Infinity;
  for(let i=0;i<3;i++){
    if(Math.abs(ray[i])<1e-7){if(eye[i]<b.lo[i]||eye[i]>b.hi[i])return Infinity;continue;}
    const a=(b.lo[i]-eye[i])/ray[i],c=(b.hi[i]-eye[i])/ray[i];near=Math.max(near,Math.min(a,c));far=Math.min(far,Math.max(a,c));
  }return far>=Math.max(near,0)?Math.max(near,0):Infinity;
}
function pick(x,y){
  const ray=rayAt(x,y);let best=Infinity,id=null;
  for(const [key,b] of world.bounds){const t=intersect(ray,b);if(t<best){best=t;id=key;}}
  return id;
}
function handleAt(x,y){
  return handles.find(h=>{const dx=h.to[0]-h.from[0],dy=h.to[1]-h.from[1],t=clamp(((x-h.from[0])*dx+(y-h.from[1])*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(x-h.from[0]-t*dx,y-h.from[1]-t*dy)<9;});
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  if(e.button===2||e.button===1||(e.altKey&&e.button===0)){
    drag={kind:e.button===1||e.shiftKey?'pan':'orbit',x,y,yaw:camera.yaw,pitch:camera.pitch,target:[...camera.target]};
  }else if(e.button===0){
    const h=handleAt(x,y),o=selected();
    if(h&&o){remember();drag={kind:'gizmo',x,y,h,base:structuredClone(current()),obj:o};}
    else if(tool==='block'){
      const ray=rayAt(x,y),t=-eye[1]/ray[1];if(t>0){
        const p=add(eye,mul(ray,t)),o=entity('block','Stone block',[Math.round(p[0]/.72)*.72,0,Math.round(p[2]/.72)*.72],{tile:window.lastTile||'stone'});
        edit(()=>{projectData.objects.push(o);select(o.id);});notify('Block placed');
      }return;
    }else{const id=pick(x,y);if(id){select(id);if(tool==='pose'&&selected()?.type==='actor'){$('boneSelect')?.focus();}}return;}
  }
  if(drag){canvas.setPointerCapture(e.pointerId);e.preventDefault();}
};
canvas.onpointermove=e=>{
  if(!drag)return;const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,dx=x-drag.x,dy=y-drag.y;
  if(drag.kind==='orbit'){camera.yaw=drag.yaw-dx*.008;camera.pitch=clamp(drag.pitch+dy*.008,-1.35,1.35);}
  if(drag.kind==='pan'){
    const right=norm(cross([0,1,0],sub(eye,camera.target))),up=norm(cross(norm(sub(eye,camera.target)),right));
    camera.target=add(drag.target,add(mul(right,-dx*camera.distance/viewH*.8),mul(up,dy*camera.distance/viewH*.8)));
  }
  if(drag.kind==='gizmo'){
    const {axis,from,to}=drag.h,v=[to[0]-from[0],to[1]-from[1]],amount=(dx*v[0]+dy*v[1])/(v[0]**2+v[1]**2||1)*1.15;
    const field=tool==='move'?'pos':tool==='rotate'?'rot':'scale',a=[...drag.base[field]];
    a[axis]=field==='rot'?a[axis]+amount*55:field==='scale'?Math.max(.02,a[axis]+amount*.5):a[axis]+amount;
    updateObject({[field]:a});dirty=true;
  }
};
canvas.onpointerup=canvas.onpointercancel=()=>{if(drag?.kind==='gizmo'){invalidate();refreshUI();}drag=null;};
canvas.addEventListener('wheel',e=>{e.preventDefault();camera.distance=clamp(camera.distance*Math.exp(e.deltaY*.001),2,100000);},{passive:false});
function frameSelection(){
  const b=world?.bounds.get(selected()?.id);if(!b)return;
  camera.target=b.lo.map((v,i)=>(v+b.hi[i])/2);camera.distance=clamp(Math.hypot(...sub(b.hi,b.lo))*1.7,3,100000);
}
function menu(button,items){
  const pop=$('popover'),r=button.getBoundingClientRect();
  if(!pop.hidden&&pop.dataset.owner===button.id){pop.hidden=true;return;}
  pop.innerHTML=items.map((it,i)=>it? `<button data-i="${i}">${icon(it[1])}${esc(it[0])}</button>`:'<hr>').join('');
  pop.dataset.owner=button.id;pop.hidden=false;
  pop.style.left=clamp(r.left,8,innerWidth-200)+'px';pop.style.top=Math.min(r.bottom+6,innerHeight-pop.offsetHeight-8)+'px';
  pop.querySelectorAll('button').forEach(b=>b.onclick=()=>{pop.hidden=true;items[+b.dataset.i][2]();});
}
function dialog(title,body){
  $('dialogTitle').textContent=title;$('dialogBody').innerHTML=body;$('dialog').showModal();
}
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
const filename=()=>projectData.name.replace(/[^a-z0-9_-]+/gi,'_')||'scene';
function saveProject(){download(new Blob([snapshot()],{type:'application/json'}),filename()+'.bws.json');notify('Project downloaded');}
let fileMode='project';
function chooseFile(mode,accept){fileMode=mode;$('fileInput').accept=accept;$('fileInput').value='';$('fileInput').click();}
$('fileInput').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(fileMode==='project'){const text=await file.text();JSON.parse(text);remember();await restore(text);notify('Project opened');}
    else if(fileMode==='skin'){
      const bitmap=await createImageBitmap(file);if(bitmap.width!==64||bitmap.height!==64)throw Error('Skin must be 64 × 64 pixels');
      const data=await new Promise(ok=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').drawImage(bitmap,0,0);ok(c.toDataURL());});
      const o=selected();if(o?.type!=='actor')throw Error('Select a character first');
      remember();o.customSkin=data;await loadCustomSkin(o);invalidate();refreshUI();notify('Custom skin applied');
    }
  }catch(err){notify(err.message);}
};
async function loadCustomSkin(o){
  const key='custom:'+o.id,im=await new Promise((ok,fail)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=fail;i.src=o.customSkin;});
  renderer.texture(key,im);o.texture=key;
}
function exportCanvas(){
  const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;
  const g=out.getContext('2d'),grad=g.createRadialGradient(out.width*.48,out.height*.38,0,out.width*.48,out.height*.38,out.width*.75);
  grad.addColorStop(0,'#51555b');grad.addColorStop(.58,projectData.renderSettings?.background||'#34383e');grad.addColorStop(1,'#292c30');g.fillStyle=grad;g.fillRect(0,0,out.width,out.height);g.drawImage(advanced?.gpuCanvas()||canvas,0,0);return out;
}
function renderScene(batch,matrix,position){
  const settings=workbench?.lighting()||{};
  let rendered=false;
  try{rendered=advanced?.renderGPU(batch,matrix,position,lit,settings)||false;}
  catch(e){notify('WebGPU: '+e.message);}
  if(!rendered)renderer.render(batch,matrix,position,lit,settings);
}
function renderCleanFrame(){
  const shot=shotAt(projectData,projectData.frame)||projectData.objects.find(o=>o.type==='camera'&&o.visible);
  const view=shot?cameraView(shot,projectData.frame):null;
  if(view)renderScene(buildWorld(projectData,resources,false,false).batch,multiply(perspective(view.fov,viewW/viewH,.05,150),lookAt(view.eye,view.target)),view.eye);
  else{
    cameraMatrices();renderScene(buildWorld(projectData,resources,false,false).batch,vp,eye);
  }
  const out=exportCanvas();dirty=true;lastRender='';return out;
}
function exportFrame(){renderCleanFrame().toBlob(b=>{if(b)download(b,filename()+'_f'+projectData.frame+'.png');},'image/png');}
function exportSequence(){
  if(recording)return;
  dialog('Image sequence','<label class="prop-label">First frame</label><input class="prop-input" id="seqStart" type="number" min="1" value="1">'+
    '<label class="prop-label">Last frame</label><input class="prop-input" id="seqEnd" type="number" min="1" value="'+Math.min(projectData.end,240)+'">'+
    '<p class="prop-help">Renders up to 240 PNG frames into a ZIP archive.</p><button class="wide-button" id="seqRender">Render sequence</button><p id="seqStatus"></p>');
  $('seqRender').onclick=async()=>{
    const start=clamp(Math.round(+$('seqStart').value||1),1,projectData.end),end=clamp(Math.round(+$('seqEnd').value||start),start,projectData.end);
    if(end-start>=240){$('seqStatus').textContent='Choose at most 240 frames.';return;}
    const old=projectData.frame,files=[];let cancelled=false;
    const cancel=()=>{cancelled=true;};$('dialog').addEventListener('close',cancel,{once:true});
    recording=true;playing=false;$('seqRender').disabled=true;
    try{
      for(let f=start;f<=end&&!cancelled;f++){
        projectData.frame=f;const c=renderCleanFrame(),blob=await new Promise(ok=>c.toBlob(ok,'image/png'));
        if(!blob)throw Error('PNG encoding failed');
        files.push({name:'frame_'+String(f).padStart(5,'0')+'.png',bytes:new Uint8Array(await blob.arrayBuffer())});
        if(!cancelled)$('seqStatus').textContent='Rendered '+files.length+' / '+(end-start+1);
      }
      if(!cancelled){download(zipFiles(files),filename()+'_frames.zip');$('dialog').close();notify('Sequence exported');}
    }catch(e){notify(e.message);}
    finally{recording=false;projectData.frame=old;dirty=true;refreshUI();}
  };
}
async function exportVideo(){
  if(recording)return;
  if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){notify('WebM recording is unavailable in this browser');return;}
  const out=renderCleanFrame(),g=out.getContext('2d'),stream=out.captureStream(projectData.fps);
  const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
  if(!mime){notify('WebM recording is unavailable in this browser');return;}
  let audio;
  try{audio=await workbench?.exportAudio();}catch(e){notify(e.message);return;}
  if(audio)for(const track of audio.stream.getAudioTracks())stream.addTrack(track);
  const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8000000}),chunks=[],old=projectData.frame;
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  recorder.onstop=()=>{recording=false;playing=false;audio?.close();stream.getTracks().forEach(t=>t.stop());download(new Blob(chunks,{type:'video/webm'}),filename()+'.webm');changeFrame(old);$('play').innerHTML=icon('play');notify('Video exported');};
  recording=true;playing=false;projectData.frame=1;dirty=true;recorder.start();audio?.start();
  const start=performance.now(),duration=projectData.end/projectData.fps*1000;
  notify('Recording animation…');
  function tick(now){
    if(!recording)return;
    projectData.frame=clamp(Math.floor((now-start)*projectData.fps/1000)+1,1,projectData.end);dirty=true;
    const g2=renderCleanFrame();g.drawImage(g2,0,0);
    if(now-start>=duration){recorder.stop();return;}requestAnimationFrame(tick);
  }requestAnimationFrame(tick);
}
function skinHelp(){
  dialog('Character skin import',`<p>Import a transparent 64 × 64 PNG using the Bloxd rig’s UV layout. The image replaces the complete character texture.</p>
  <p>Export the selected character’s current texture to use as a starting template.</p>
  <button class="wide-button" id="skinTemplate">Download current texture</button><button class="wide-button accent" id="skinChoose">Choose PNG</button>`);
  $('skinTemplate').onclick=async()=>{
    const o=selected();const [,c]=await resources.skin(o?.preset||'bob');
    c.toBlob(b=>download(b,'character-skin-template.png'));
  };
  $('skinChoose').onclick=()=>{$('dialog').close();if(selected()?.type==='actor')chooseFile('skin','.png');else notify('Select a character first');};
}
function showHelp(){
  const keys=[['Select','V'],['Move / rotate / scale','G / R / S'],['Place blocks','B'],['Pose character','P'],['Insert keyframe','I'],['Frame selection','F'],['Play / pause','Space'],['Undo / redo','Ctrl Z / Ctrl Shift Z'],['Orbit','Right drag'],['Pan','Middle drag'],['Zoom','Mouse wheel']];
  dialog('Studio shortcuts',keys.map(([a,b])=>`<div class="dialog-row"><span>${a}</span><kbd>${b}</kbd></div>`).join('')+'<p class="prop-help">Select a tool and drag its colored axis handles to transform an object. Choose a bone in the inspector to pose a character.</p>');
}
function bindUI(){
  $('libraryTabs').innerHTML=['Actors','Mobs','Blocks','Props'].map(c=>`<button data-category="${c}" class="${c===category?'active':''}">${c}</button>`).join('');
  document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>setCategory(b.dataset.category));
  $('assetSearch').oninput=()=>{libraryPage=60;renderLibrary();};
  $('importSkin').onclick=skinHelp;$('helpButton').onclick=showHelp;$('closeDialog').onclick=()=>$('dialog').close();
  document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
  $('undo').onclick=()=>historyStep(false);$('redo').onclick=()=>historyStep(true);
  $('projectName').onchange=e=>edit(()=>projectData.name=e.target.value.trim()||'Untitled scene');
  $('projectMenu').onclick=e=>menu(e.currentTarget,[
    ['Save project','save',saveProject],['Open project','folderOpen',()=>chooseFile('project','.json,.bws.json')],null,
    ['New empty scene','plus',()=>{remember();projectData={...initialProject(),name:'Untitled scene',objects:[],selected:null};invalidate();refreshUI();}],
    ['Restore demo scene','box',()=>{remember();projectData=initialProject();hydrateProject();saveLocal();}]
  ]);
  $('exportMenu').onclick=e=>menu(e.currentTarget,[['PNG frame','image',exportFrame],['WebM animation','film',exportVideo],null,['Project JSON','save',saveProject]]);
  $('addMenu').onclick=e=>menu(e.currentTarget,[['Character','person',()=>addAsset({kind:'actor',id:'bob',name:'Bob'})],['Block','box',()=>setTool('block')],['Browse creatures','person',()=>setCategory('Mobs')],['Browse items','layers',()=>setCategory('Props')]]);
  $('viewMenu').onclick=e=>menu(e.currentTarget,['Perspective','Front','Right','Top'].map((n,i)=>[n,'cube',()=>{camera.mode=n;[camera.yaw,camera.pitch]=[[.55,.34],[0,0],[Math.PI/2,0],[0,1.569]][i];$('viewLabel').textContent=n;}]));
  $('axisWidget').onclick=()=>{$('viewMenu').click();};
  $('gridToggle').classList.add('active');$('gridToggle').onclick=()=>{grid=!grid;$('gridToggle').classList.toggle('active',grid);dirty=true;};
  $('shadeToggle').onclick=()=>{lit=!lit;$('shadeToggle').classList.toggle('active',lit);};
  $('frameSelected').onclick=frameSelection;
  $('inspectorToggle').onclick=()=>document.querySelector('.inspector-panel').classList.toggle('open');
  $('libraryToggle').onclick=()=>document.querySelector('.library-panel').classList.toggle('open');
  $('firstFrame').onclick=()=>changeFrame(1);$('lastFrame').onclick=()=>changeFrame(projectData.end);
  $('prevFrame').onclick=()=>changeFrame(projectData.frame-1);$('nextFrame').onclick=()=>changeFrame(projectData.frame+1);
  $('play').onclick=togglePlay;$('frameInput').onchange=e=>changeFrame(+e.target.value);
  document.addEventListener('pointerdown',e=>{if(!$('popover').contains(e.target)&&!e.target.closest('button'))$('popover').hidden=true;});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){$('popover').hidden=true;return;}
    if(e.target.matches('input,select,textarea')||$('dialog').open)return;
    if(e.ctrlKey||e.metaKey){
      if(e.key.toLowerCase()==='z'){e.preventDefault();historyStep(e.shiftKey);}
      else if(e.key.toLowerCase()==='y'){e.preventDefault();historyStep(true);}
      else if(e.key.toLowerCase()==='s'){e.preventDefault();saveProject();}
      return;
    }
    const k=e.key.toLowerCase(),tools={v:'select',g:'move',r:'rotate',s:'scale',b:'block',p:'pose'};
    if(tools[k]){setTool(tools[k]);e.preventDefault();}
    else if(k===' '){e.preventDefault();togglePlay();}
    else if(k==='i'&&selected())edit(()=>insertKey(selected(),projectData.frame,current()));
    else if(k==='f')frameSelection();
    else if(k==='/'){e.preventDefault();$('assetSearch').focus();}
    else if(k==='arrowleft')changeFrame(projectData.frame-1);
    else if(k==='arrowright')changeFrame(projectData.frame+1);
    else if((k==='delete'||k==='x')&&selected())removeObject();
  });
}
let lastRender='';
function loop(now){
  advanced?.syncShader();
  workbench?.tick(now);
  if(!recording){
    if(playing){
      if(!lastTime)lastTime=now;accum+=Math.min(100,now-lastTime);lastTime=now;
      const step=1000/projectData.fps;
      if(accum>=step){const n=Math.floor(accum/step);accum%=step;projectData.frame=(projectData.frame-1+n)%projectData.end+1;dirty=true;$('frameInput').value=projectData.frame;drawTimeline();}
    }
    const signature=JSON.stringify([camera,lit,grid,tool,projectData.selected,viewW,viewH,workbench?.revision]);
    if(dirty||signature!==lastRender){
      cameraMatrices();
      if(dirty){world=buildWorld(projectData,resources,grid&&!workbench?.view(),!workbench?.view());dirty=false;}
      renderScene(world.batch,vp,eye);drawOverlay();lastRender=signature;
    }
  }
  requestAnimationFrame(loop);
}
async function init(){
  try{
    renderer=new Renderer(canvas);store=await new AssetStore().init();resources=await new Resources(store,renderer).init();
    try{const saved=localStorage.getItem('bloxd-studio-project');if(saved){const p=JSON.parse(saved);if(p.version===1&&Array.isArray(p.objects))projectData=migrateProject(p);}}catch{}
    if(!projectData.objects.some(o=>o.keys.length)&&projectData.name==='Aurora Outpost'&&projectData.objects[0]?.type==='actor'){
      const hero=projectData.objects[0],base={...hero};
      for(const [frame,angle] of [[1,0],[25,1],[49,0],[73,1],[97,0],[120,0]]){
        const pose={2:[0,-12+angle*12,0],3:[-12,0,16],5:[-55-angle*25,0,-28-angle*12]};
        insertKey(hero,frame,{...base,pose});
      }
    }
    await hydrateProject();
    for(const o of projectData.objects)if(o.customSkin)await loadCustomSkin(o);
    bindUI();
    workbench=installWorkbench({
      get project(){return projectData;},get resources(){return resources;},get renderer(){return renderer;},
      get world(){return world;},get eye(){return eye;},get camera(){return camera;},get tool(){return tool;},
      get bone(){return bone;},set bone(v){bone=v;},get playing(){return playing;},
      canvas,viewport,select,selected,current,edit,remember,notify,dialog,refreshUI,refreshInspector,
      place:()=>freePlacement(projectData,world?.bounds),
      setTool,changeFrame,rayAt,screen,frameSelection,menu,icon,download,
      redraw(){dirty=true;},save(){invalidate();},stopPlayback(){if(playing)togglePlay();}
    });
    advanced=installAdvanced({
      get project(){return projectData;},get resources(){return resources;},get renderer(){return renderer;},
        selected,select,edit,remember,notify,dialog,menu,download,restore,serialize:snapshot,refreshUI,stopPlayback(){if(playing)togglePlay();},
      redraw(){dirty=true;},save:invalidate,exportSequence,loadSurfaces:()=>workbench.loadSurfaces(),
      snapshotBatch:()=>buildWorld(projectData,resources,false,false).batch
    });
    refreshInspector();
    await workbench.loadSurfaces();resize();new ResizeObserver(resize).observe(viewport);renderLibrary();requestAnimationFrame(loop);
  }catch(err){
    console.error(err);viewport.insertAdjacentHTML('beforeend',`<div class="toast" style="white-space:normal">Studio could not start. ${esc(err.message)}. Open through a local HTTP server.</div>`);
  }
}
init();
