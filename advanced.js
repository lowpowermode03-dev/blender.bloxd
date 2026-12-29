import {channelValue,setChannel,handlesFor,curveValue,transformChannels} from './curves.js';
import {dependsOn} from './scene-graph.js';
import {entity,evaluate,insertKey} from './world.js';
import {exportGLTF,importGLTF,embeddedGLTFTexture} from './gltf.js';
import {DEFAULT_FRAGMENT} from './engine.js';
import {DEFAULT_WGSL,previewWGSL} from './shaders.js';
import {DEFAULT_SCENE_WGSL,SceneGPU} from './webgpu-scene.js';
import {RemoteSession} from './remote-session.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function installAdvanced(api){
  let appliedShader,shaderError,peer=null,peerTimer,lastSent='',receiving=false;
  let remote=null,remoteTimer,remoteLast='',remoteReceiving=false,sceneSource,scenePending;
  const gpu=new SceneGPU(api.renderer.canvas,api.renderer.textureSources,()=>api.notify('WebGPU device lost. Using WebGL.'));
  function syncScene(){
    const source=api.project.renderSettings?.sceneWGSL||'';
    if(source===sceneSource||source===scenePending)return;
    if(!source){sceneSource='';gpu.disable();api.redraw();return;}
    scenePending=source;
    gpu.compile(source).then(()=>{
      if((api.project.renderSettings?.sceneWGSL||'')!==source){gpu.disable();sceneSource=undefined;}
      else sceneSource=source;
      api.redraw();
    }).catch(e=>{sceneSource=source;gpu.disable();api.redraw();api.notify('WGSL scene: '+e.message);})
      .finally(()=>{if(scenePending===source)scenePending=undefined;});
  }
  function syncShader(){
    syncScene();
    const source=api.project.renderSettings?.glsl||'';
    if(source===appliedShader||source===shaderError)return;
    try{api.renderer.setFragment(source);appliedShader=source;shaderError=undefined;}
    catch(e){shaderError=source;api.notify('GLSL: '+e.message);}
  }
  function inspector(o){
    if(!o)return;
    const el=document.createElement('div');el.className='prop-section';
    const lookup=new Map(api.project.objects.map(x=>[x.id,x]));
    const options=api.project.objects.filter(x=>x.id!==o.id&&!dependsOn(api.project,x.id,o.id,new Set(),lookup));
    const opts=id=>'<option value="">None</option>'+options.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===id?'selected':'')+'>'+esc(x.name)+'</option>').join('');
    el.innerHTML='<div class="prop-title">Hierarchy &amp; constraints</div><label class="prop-label">Parent</label><select class="prop-input" id="graphParent">'+opts(o.parentId)+'</select>'+
      '<label class="prop-label">Constraint</label><select class="prop-input" id="constraintType">'+['none','copyLocation','copyRotation','trackTo'].map(t=>'<option '+((o.constraint?.type||'none')===t?'selected':'')+' value="'+t+'">'+({none:'None',copyLocation:'Copy location',copyRotation:'Copy rotation',trackTo:'Track to'}[t])+'</option>').join('')+'</select>'+
      '<label class="prop-label">Target</label><select class="prop-input" id="constraintTarget">'+opts(o.constraint?.target)+'</select><p class="prop-help">Parenting uses local transforms.</p>';
    $('inspectorContent').append(el);
    $('graphParent').onchange=e=>api.edit(()=>{o.parentId=e.target.value||undefined;if(o.parentId)delete o.parentActor;});
    const constraint=()=>api.edit(()=>{const type=$('constraintType').value,target=$('constraintTarget').value;o.constraint=type==='none'||!target?undefined:{type,target};});
    $('constraintType').onchange=constraint;$('constraintTarget').onchange=()=>{
      const target=$('constraintTarget').value;if(target&&$('constraintType').value==='none')$('constraintType').value='trackTo';constraint();
    };
    if(!['sound','group','camera','light'].includes(o.type)){
      const mat=document.createElement('div');mat.className='prop-section';
      const tint='#'+(o.tint||[1,1,1]).map(v=>Math.round(clamp(v,0,1)*255).toString(16).padStart(2,'0')).join('');
      mat.innerHTML='<div class="prop-title">Material</div><label class="prop-label">Opacity</label><input class="prop-input" id="matAlpha" type="number" min="0" max="1" step=".05" value="'+(o.opacity??1)+'">'+
        '<label class="prop-label">Tint</label><input class="prop-input" id="matTint" type="color" value="'+tint+'">'+
        (o.type==='block'?'<label class="prop-label">Block shape</label><select class="prop-input" id="blockShape">'+['cube','slab','stairs','pane','fence'].map(s=>'<option '+((o.shape||'cube')===s?'selected':'')+'>'+s+'</option>').join('')+'</select>':'');
      $('inspectorContent').append(mat);
      $('matAlpha').onchange=e=>api.edit(()=>o.opacity=clamp(+e.target.value,0,1));
      $('matTint').onchange=e=>api.edit(()=>o.tint=e.target.value.slice(1).match(/../g).map(v=>parseInt(v,16)/255));
      if($('blockShape'))$('blockShape').onchange=e=>api.edit(()=>o.shape=e.target.value);
    }
  }
  function graph(){
    const o=api.selected();if(!o){api.notify('Select an object first');return;}
    api.stopPlayback();
    if(!o.keys.length)api.edit(()=>insertKey(o,api.project.frame,evaluate(o,api.project.frame)));
    const channels=[...transformChannels(),...Array.from({length:11},(_,i)=>[0,1,2].map(a=>'pose.'+i+'.'+a)).flat()];
    api.dialog('Graph editor','<div class="advanced-tools"><label>Channel <select id="curveChannel">'+channels.map(c=>'<option value="'+c+'">'+esc(c.replaceAll('.',' / '))+'</option>').join('')+'</select></label>'+
      '<button class="wide-button" id="curveAdd">Insert key</button><button class="wide-button" id="curveReset">Reset handles</button></div>'+
      '<canvas id="curveCanvas" width="760" height="320"></canvas><p class="prop-help">Drag a key to edit its frame and value. Select a key to expose its Bézier handles.</p>');
    const canvas=$('curveCanvas'),g=canvas.getContext('2d');let channel=channels[0],selected=null,drag=null,range,points=[];
    const W=760,H=320,L=48,R=18,T=16,B=30;
    function keys(){return [...o.keys].sort((a,b)=>a.frame-b.frame);}
    function fit(){
      const values=keys().map(k=>channelValue(k,channel));let lo=Math.min(...values),hi=Math.max(...values),pad=Math.max(.5,(hi-lo)*.25);
      range=[lo-pad,hi+pad];
    }
    const X=f=>L+(f-1)/Math.max(1,api.project.end-1)*(W-L-R),Y=v=>T+(range[1]-v)/(range[1]-range[0])*(H-T-B);
    const frameAt=x=>clamp(1+(x-L)/(W-L-R)*(api.project.end-1),1,api.project.end),valueAt=y=>range[1]-(y-T)/(H-T-B)*(range[1]-range[0]);
    function draw(){
      g.fillStyle='#202226';g.fillRect(0,0,W,H);g.font='11px Segoe UI';g.lineWidth=1;
      for(let i=0;i<=8;i++){const y=T+i*(H-T-B)/8;g.strokeStyle='#373a3e';g.beginPath();g.moveTo(L,y);g.lineTo(W-R,y);g.stroke();g.fillStyle='#a8aab0';g.fillText((range[1]-i*(range[1]-range[0])/8).toFixed(1),2,y+4);}
      for(let i=0;i<=10;i++){const f=1+i*(api.project.end-1)/10,x=X(f);g.strokeStyle='#373a3e';g.beginPath();g.moveTo(x,T);g.lineTo(x,H-B);g.stroke();g.fillText(String(Math.round(f)),x-6,H-8);}
      const ks=keys();g.strokeStyle='#e5a565';g.lineWidth=2;g.beginPath();
      for(let i=0;i<ks.length-1;i++)for(let j=0;j<=32;j++){
        const f=ks[i].frame+(ks[i+1].frame-ks[i].frame)*j/32,x=X(f),y=Y(curveValue(ks[i],ks[i+1],channel,f));
        if(i===0&&j===0)g.moveTo(x,y);else g.lineTo(x,y);
      }g.stroke();points=[];
      for(let i=0;i<ks.length;i++){
        const k=ks[i],x=X(k.frame),y=Y(channelValue(k,channel));points.push({x,y,k,kind:'key'});
        if(k===selected){
          const h=handlesFor(k,channel,ks[i+1]?.frame-k.frame||k.frame-ks[i-1]?.frame||12);
          for(const side of ['in','out']){
            if(side==='in'&&i===0||side==='out'&&i===ks.length-1)continue;
            const [dx,dy]=h[side],hx=X(k.frame+dx),hy=Y(channelValue(k,channel)+dy);
            g.strokeStyle='#9ba3ac';g.lineWidth=1;g.beginPath();g.moveTo(x,y);g.lineTo(hx,hy);g.stroke();
            g.fillStyle='#8eb9df';g.fillRect(hx-4,hy-4,8,8);points.push({x:hx,y:hy,k,kind:side});
          }
        }
        g.fillStyle=k===selected?'#ffe0ab':'#d49b62';g.beginPath();g.arc(x,y,5,0,Math.PI*2);g.fill();
      }
      g.strokeStyle='#e4bb8a';g.beginPath();g.moveTo(X(api.project.frame),T);g.lineTo(X(api.project.frame),H-B);g.stroke();
    }
    function point(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height];}
    canvas.onpointerdown=e=>{
      const [x,y]=point(e),p=points.filter(p=>Math.hypot(p.x-x,p.y-y)<12).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
      if(!p)return;api.remember();selected=p.k;drag=p;canvas.setPointerCapture(e.pointerId);draw();
    };
    canvas.onpointermove=e=>{
      if(!drag)return;const [x,y]=point(e),k=drag.k,v=valueAt(y);
      if(drag.kind==='key'){
        const f=Math.round(frameAt(x));if(!o.keys.some(q=>q!==k&&q.frame===f))k.frame=f;
        setChannel(k,channel,v);
      }else{
        const ks=keys(),i=ks.indexOf(k),span=drag.kind==='in'?k.frame-ks[i-1].frame:ks[i+1].frame-k.frame;
        const dx=clamp(frameAt(x)-k.frame,drag.kind==='in'?-span:0,drag.kind==='in'?0:span);
        k.curves||={};k.curves[channel]||=structuredClone(handlesFor(k,channel,span));
        k.curves[channel][drag.kind]=[dx,v-channelValue(k,channel)];
      }
      api.redraw();draw();
    };
    canvas.onpointerup=canvas.onpointercancel=()=>{if(drag){drag=null;o.keys.sort((a,b)=>a.frame-b.frame);api.save();api.refreshUI();draw();}};
    $('curveChannel').onchange=e=>{channel=e.target.value;selected=null;fit();draw();};
    $('curveAdd').onclick=()=>{api.edit(()=>insertKey(o,api.project.frame,evaluate(o,api.project.frame)));selected=o.keys.find(k=>k.frame===api.project.frame);fit();draw();};
    $('curveReset').onclick=()=>{if(!selected)return;api.edit(()=>{if(selected.curves)delete selected.curves[channel];});fit();draw();};
    fit();draw();
  }
  function actions(){
    const o=api.selected();if(!o){api.notify('Select an object first');return;}
    const entries=api.project.actions||[];
    api.dialog('Animation actions','<label class="prop-label">Action name</label><input class="prop-input" id="actionName" value="New action">'+
      '<button class="wide-button" id="saveAction">Save selected keys</button><label class="prop-label">Saved action</label><select class="prop-input" id="actionSelect">'+entries.map((a,i)=>'<option value="'+i+'">'+esc(a.name)+'</option>').join('')+'</select>'+
      '<button class="wide-button" id="applyAction">Apply at current frame</button><button class="wide-button" id="removeAction">Remove action</button>');
    $('saveAction').onclick=()=>{
      if(!o.keys.length){api.notify('Add keyframes first');return;}
      api.edit(()=>{const first=Math.min(...o.keys.map(k=>k.frame));(api.project.actions||=[]).push({name:$('actionName').value||'Action',keys:o.keys.map(k=>({...structuredClone(k),frame:k.frame-first}))});});
      $('dialog').close();api.notify('Action saved');
    };
    $('applyAction').onclick=()=>{const a=entries[+$('actionSelect').value];if(!a)return;
      api.edit(()=>{for(const k of a.keys){const f=api.project.frame+k.frame;if(f<=api.project.end)insertKey(o,f,k);}});$('dialog').close();};
    $('removeAction').onclick=()=>{if(!$('actionSelect').value&&$('actionSelect').value!=='0')return;
      api.edit(()=>api.project.actions.splice(+$('actionSelect').value,1));$('dialog').close();};
  }
  function shaderEditor(){
    const settings=api.project.renderSettings||{};let lang='glsl',stop=null;
    const sources={glsl:settings.glsl||DEFAULT_FRAGMENT,wgsl:settings.wgsl||DEFAULT_WGSL,sceneWGSL:settings.sceneWGSL||DEFAULT_SCENE_WGSL};
    api.dialog('Shader editor','<div class="advanced-tools"><select id="shaderLang"><option value="glsl">GLSL · viewport</option><option value="sceneWGSL">WGSL · scene renderer</option><option value="wgsl">WGSL · preview</option></select></div>'+
      '<textarea id="shaderCode" class="shader-code" spellcheck="false"></textarea><canvas id="shaderPreview" width="480" height="180" hidden></canvas>'+
      '<div class="advanced-tools"><button class="wide-button" id="shaderApply">Compile &amp; save</button><button class="wide-button" id="shaderDefault">Restore default</button></div>'+
      '<button class="wide-button" id="useWebGL">Use WebGL renderer</button><pre id="shaderStatus" class="shader-status"></pre>');
    const code=$('shaderCode'),preview=$('shaderPreview'),status=$('shaderStatus');code.value=sources.glsl;
    $('shaderLang').onchange=e=>{sources[lang]=code.value;lang=e.target.value;code.value=sources[lang];preview.hidden=lang!=='wgsl';stop?.();stop=null;status.textContent='';};
    $('shaderDefault').onclick=()=>{code.value=lang==='glsl'?DEFAULT_FRAGMENT:lang==='sceneWGSL'?DEFAULT_SCENE_WGSL:DEFAULT_WGSL;};
    $('useWebGL').onclick=()=>{
      api.edit(()=>{api.project.renderSettings||={};delete api.project.renderSettings.sceneWGSL;});
      sceneSource='';gpu.disable();api.redraw();status.textContent='WebGL renderer active';
    };
    $('shaderApply').onclick=async()=>{
      try{
        if(lang==='glsl')api.renderer.setFragment(code.value);
        else if(lang==='sceneWGSL'){await gpu.compile(code.value);sceneSource=code.value;api.redraw();}
        else{stop?.();stop=await previewWGSL(preview,code.value);}
        api.edit(()=>{api.project.renderSettings||={};api.project.renderSettings[lang]=code.value;});
        if(lang==='glsl')appliedShader=code.value;
        status.textContent='Compiled successfully';
      }catch(e){status.textContent=e.message;}
    };
    $('dialog').addEventListener('close',()=>stop?.(),{once:true});
  }
  function lighting(){
    const s=api.project.renderSettings||{},d=s.sunDirection||[-.55,1,.7],az=Math.atan2(d[0],d[2])*180/Math.PI,el=Math.asin(d[1]/Math.hypot(...d))*180/Math.PI;
    const hex='#'+(s.fogColor||[.2,.22,.25]).map(v=>Math.round(clamp(v,0,1)*255).toString(16).padStart(2,'0')).join('');
    api.dialog('Advanced lighting','<div class="settings-grid"><label>Sun azimuth<input id="sunAz" type="number" value="'+az.toFixed(1)+'"></label>'+
      '<label>Sun elevation<input id="sunEl" type="number" min="-89" max="89" value="'+el.toFixed(1)+'"></label>'+
      '<label>Fog density<input id="fogDensity" type="number" min="0" max="1" step=".01" value="'+(s.fogDensity||0)+'"></label>'+
      '<label>Fog color<input id="fogColor" type="color" value="'+hex+'"></label>'+
      '<label>Filmic tone mapping<input id="filmic" type="checkbox" '+(s.filmic?'checked':'')+'></label></div><button class="wide-button" id="lightApply">Apply lighting</button>');
    $('lightApply').onclick=()=>{api.edit(()=>{
      const a=+$('sunAz').value*Math.PI/180,b=clamp(+$('sunEl').value,-89,89)*Math.PI/180;
      api.project.renderSettings={...s,sunDirection:[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)],
        fogDensity:clamp(+$('fogDensity').value,0,1),fogColor:$('fogColor').value.slice(1).match(/../g).map(v=>parseInt(v,16)/255),filmic:$('filmic').checked};
    });$('dialog').close();};
  }
  function importGltf(){
    const input=document.createElement('input');input.type='file';input.accept='.gltf,.json';
    input.onchange=async()=>{try{
      const f=input.files[0];if(!f)return;if(f.size>15*1024*1024)throw Error('glTF exceeds 15 MB');
      const doc=JSON.parse(await f.text()),objText=importGLTF(doc),o=entity('mesh',f.name,[0,0,0],{objText,gltfTexture:embeddedGLTFTexture(doc)});
      api.edit(()=>{api.project.objects.push(o);api.select(o.id);});await api.loadSurfaces();api.redraw();
    }catch(e){api.notify(e.message);}};input.click();
  }
  function exportGltf(){
    const doc=exportGLTF(api.snapshotBatch(),api.renderer.textureSources);
    api.download(new Blob([JSON.stringify(doc)],{type:'model/gltf+json'}),'scene.gltf');
  }
  function group(){
    const o=entity('group','Collection');api.edit(()=>{api.project.objects.push(o);api.select(o.id);});api.notify('Group added');
  }
  function collaboration(){
    api.dialog('Local collaboration','<p>Synchronize project edits between tabs on this browser and origin. No files are sent to a server.</p>'+
      '<label class="prop-label">Session name</label><input class="prop-input" id="peerName" value="studio">'+
      '<button class="wide-button" id="peerConnect">'+(peer?'Disconnect':'Connect tabs')+'</button>');
    $('peerConnect').onclick=()=>{
      if(peer){peer.close();peer=null;clearInterval(peerTimer);$('dialog').close();api.notify('Local sync disconnected');return;}
      if(!window.BroadcastChannel){api.notify('BroadcastChannel is unavailable');return;}
      peer=new BroadcastChannel('bloxd-studio-'+$('peerName').value.trim().slice(0,80));lastSent=JSON.stringify(api.project);
      peer.onmessage=async e=>{
        if(e.data?.kind==='request'){peer?.postMessage({kind:'project',data:lastSent});return;}
        if(e.data?.kind!=='project'||typeof e.data.data!=='string'||e.data.data===lastSent)return;
        try{const p=JSON.parse(e.data.data);if(p.version!==1||!Array.isArray(p.objects))return;
          receiving=true;await api.restore(e.data.data);lastSent=JSON.stringify(api.project);
        }catch{}finally{receiving=false;}
      };
      peer.postMessage({kind:'request'});peerTimer=setInterval(()=>{if(receiving||!peer)return;const s=JSON.stringify(api.project);if(s!==lastSent){lastSent=s;peer.postMessage({kind:'project',data:s});}},1000);
      $('dialog').close();api.notify('Local tab sync connected');
    };
  }
  function sharedSnapshot(){
    const p=JSON.parse(api.serialize());delete p.frame;delete p.selected;return JSON.stringify(p);
  }
  function disconnectRemote(){
    clearInterval(remoteTimer);remote?.close();remote=null;
  }
  function remoteCollaboration(){
    api.dialog('Remote collaboration','<p>Exchange an invitation and answer with another editor. Connected peers share project snapshots directly. Incoming snapshots replace the open project.</p>'+
      '<label class="prop-label"><input type="checkbox" id="useStun"> Use public Google STUN for internet connections</label>'+
      '<p class="prop-help">STUN shares your network address with Google. Without it, connections may only work on a local network. Some networks require a relay, which is unavailable here.</p>'+
      '<textarea class="shader-code" id="signalCode" placeholder="Paste an invitation or answer here"></textarea>'+
      '<div class="advanced-tools"><button class="wide-button" id="makeOffer">Create invitation</button><button class="wide-button" id="makeAnswer">Answer invitation</button></div>'+
      '<div class="advanced-tools"><button class="wide-button" id="acceptAnswer">Accept answer</button><button class="wide-button" id="endRemote">Disconnect</button></div>'+
      '<button class="wide-button" id="copySignal">Copy code</button><pre class="shader-status" id="remoteStatus"></pre>');
    const status=s=>{if($('remoteStatus'))$('remoteStatus').textContent=s;};
    const create=initiator=>{
      disconnectRemote();remoteLast=sharedSnapshot();
      remote=new RemoteSession({stun:$('useStun').checked,onStatus:status,onOpen:()=>{
        if(initiator)remote?.send(remoteLast);
        remoteTimer=setInterval(()=>{
          if(remoteReceiving||!remote)return;
          const s=sharedSnapshot();if(s!==remoteLast){remoteLast=s;remote.send(s);}
        },1200);
      },onSnapshot:async text=>{
        remoteReceiving=true;
        try{
          const p=JSON.parse(text);p.frame=api.project.frame;p.selected=api.project.selected;
          await api.restore(JSON.stringify(p));remoteLast=sharedSnapshot();
        }finally{remoteReceiving=false;}
      }});
    };
    const run=fn=>async()=>{try{await fn();}catch(e){status(e.message);}};
    $('makeOffer').onclick=run(async()=>{create(true);status('Gathering network candidates…');$('signalCode').value=await remote.offer();status('Send this invitation to the other editor.');});
    $('makeAnswer').onclick=run(async()=>{const code=$('signalCode').value;create(false);status('Gathering network candidates…');$('signalCode').value=await remote.answer(code);status('Send this answer to the inviting editor.');});
    $('acceptAnswer').onclick=run(async()=>{if(!remote)throw Error('Create an invitation first');await remote.accept($('signalCode').value);status('Connecting…');});
    $('endRemote').onclick=()=>{disconnectRemote();status('Disconnected');};
    $('copySignal').onclick=run(async()=>{await navigator.clipboard.writeText($('signalCode').value);status('Code copied');});
    if(remote)status('A session is active or awaiting connection.');
  }
  function tools(e){
    api.menu(e.currentTarget,[['Shader editor','sliders',shaderEditor],['Advanced lighting','sun',lighting],['Animation actions','film',actions],
      ['Add group','layers',group],['Import glTF','upload',importGltf],['Export glTF snapshot','download',exportGltf],
      ['Local collaboration','person',collaboration],['Remote collaboration','person',remoteCollaboration],['Image sequence','image',api.exportSequence]]);
  }
  $('advancedMenu').onclick=tools;$('graphButton').onclick=graph;
  return {inspector,syncShader,graph,gpuCanvas:()=>gpu.active?gpu.canvas:null,
    renderGPU:(...args)=>gpu.render(...args)};
}
