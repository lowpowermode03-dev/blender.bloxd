import {transform,compose,rotation,multiply,identity,modelGeometry,Batch} from './engine.js';
export const boneNames=['Root','Torso','Head','UpperArm.L','LowerArm.L','UpperArm.R','LowerArm.R','UpperLeg.L','LowerLeg.L','UpperLeg.R','LowerLeg.R'];
export const titleCase=s=>s.replace(/[_-]/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
export class Resources {
  constructor(store,renderer){this.store=store;this.renderer=renderer;this.skins=new Map();this.models=new Map();this.pending=new Map();}
  async init(){
    const [data,rig,atlas,tiles,blocks,models]=await Promise.all([this.store.json('data.json'),this.store.binary('rig.bin'),this.store.image('skins.png'),this.store.image('tiles.png'),this.store.binary('blocks.bin'),this.store.image('models.png')]);
    this.data=data;this.rig=rig;this.atlas=atlas;this.blocks=blocks;this.tileImage=tiles;
    this.renderer.texture('tiles',tiles);this.renderer.texture('models',models);
    this.itemsById=Object.fromEntries(Object.values(data.items).flat().map(x=>[x[0],x]));
    this.defaultPreset=data.presets.bob;
    return this;
  }
  async skin(preset){
    const config=typeof preset==='string'?this.data.presets[preset]||this.defaultPreset:preset;
    const key='skin:'+JSON.stringify(config);
    if(!this.skins.has(key)){
      const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
      const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
      for(const slot of ['skin','body','legs','shoes','head','eyebrows','eyes','hands','back','hat']){
        const item=this.itemsById[config?.[slot]];
        if(item?.[2]){const [x,y]=item[2];ctx.drawImage(this.atlas,x*64,y*64,64,64,0,0,64,64);}
      }
      this.renderer.texture(key,canvas);this.skins.set(key,canvas);
    }
    return [key,this.skins.get(key)];
  }
  async model(path){
    if(!this.pending.has(path))this.pending.set(path,(async()=>{
      const model=await this.store.binary(path), key='model:'+path;
      if(model.refs.tex0){
        const url=URL.createObjectURL(new Blob([model.refs.tex0],{type:'image/png'}));
        try{const image=await new Promise((ok,fail)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=fail;im.src=url;});this.renderer.texture(key,image);}
        finally{URL.revokeObjectURL(url);}
      }
      const b=new Batch();
      if(model.nodes) {
        const {mobGeometry}=await import('./engine.js');mobGeometry(b,model,identity(),key);
      } else modelGeometry(b,model,identity(),key);
      const verts=[...b.groups.values()].flat(), lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      for(let i=0;i<verts.length;i+=11)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],verts[i+k]);hi[k]=Math.max(hi[k],verts[i+k]);}
      const result={model,key,lo,hi};this.models.set(path,result);return result;
    })());
    return this.pending.get(path);
  }
  blockTile(name){return this.data.tileOf[name]??30;}
  actorThumbnail(canvas,skin){
    const ctx=canvas.getContext('2d'), b=new Batch();
    modelGeometry(b,this.rig,identity(),'skin',{3:[0,0,8],5:[0,0,-8]});
    const v=b.groups.get('skin'), rot=rotation([7,-24,0]), tris=[];
    for(let i=0;i<v.length;i+=33){
      const pts=[],uv=[];
      for(let j=0;j<3;j++){
        const k=i+j*11,p=transform(rot,[v[k],v[k+1]-1,v[k+2]]);pts.push(p);uv.push([v[k+6]*64,v[k+7]*64]);
      }
      tris.push({pts,uv,z:pts.reduce((a,p)=>a+p[2],0)/3});
    }
    tris.sort((a,b)=>a.z-b.z);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
    const scale=canvas.height/2.5;
    for(const {pts,uv} of tris){
      const p=pts.map(q=>[canvas.width/2+q[0]*scale,canvas.height*.51-q[1]*scale]);
      const [a,c,d]=uv, den=(c[0]-a[0])*(d[1]-a[1])-(d[0]-a[0])*(c[1]-a[1]);
      if(Math.abs(den)<1e-6)continue;
      const m=[0,1].map(k=>{
        const dx=p[1][k]-p[0][k],dy=p[2][k]-p[0][k];
        return [(dx*(d[1]-a[1])-dy*(c[1]-a[1]))/den,((c[0]-a[0])*dy-(d[0]-a[0])*dx)/den];
      });
      ctx.save();ctx.beginPath();ctx.moveTo(...p[0]);ctx.lineTo(...p[1]);ctx.lineTo(...p[2]);ctx.closePath();ctx.clip();
      ctx.transform(m[0][0],m[1][0],m[0][1],m[1][1],p[0][0]-m[0][0]*a[0]-m[0][1]*a[1],p[0][1]-m[1][0]*a[0]-m[1][1]*a[1]);
      ctx.drawImage(skin,0,0);ctx.restore();
    }
  }
}
