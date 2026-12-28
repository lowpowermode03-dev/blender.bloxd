import {compose,multiply,norm,sub} from './engine.js';
export function dependsOn(project,start,id,seen=new Set(),lookup=null){
  if(start===id)return true;if(seen.has(start))return false;seen.add(start);
  const o=lookup?lookup.get(start):project.objects.find(x=>x.id===start);
  return !!o&&[o.parentId,o.constraint?.target].some(x=>x&&dependsOn(project,x,id,seen,lookup));
}
export function objectMatrix(project,obj,evaluate,cache=new Map(),visiting=new Set()){
  if(cache.has(obj.id))return cache.get(obj.id);
  const v=evaluate(obj,project.frame);let m=compose(v.pos,v.rot,v.scale);
  if(visiting.has(obj.id))return m;
  const next=new Set(visiting);next.add(obj.id);
  const parent=obj.parentId&&project.objects.find(o=>o.id===obj.parentId);
  if(parent)m=multiply(objectMatrix(project,parent,evaluate,cache,next),m);
  const target=obj.constraint?.target&&project.objects.find(o=>o.id===obj.constraint.target);
  if(target&&!next.has(target.id)){
    const t=objectMatrix(project,target,evaluate,cache,next),p=m.slice(12,15),q=t.slice(12,15);
    if(obj.constraint.type==='copyLocation')for(let i=0;i<3;i++)m[12+i]=q[i];
    if(obj.constraint.type==='trackTo'){
      const d=norm(sub(p,q)),r=[Math.asin(Math.max(-1,Math.min(1,d[1])))*180/Math.PI,Math.atan2(d[0],d[2])*180/Math.PI,0];
      const scale=[0,1,2].map(i=>Math.hypot(m[i*4],m[i*4+1],m[i*4+2]));
      m=compose(p,r,scale);
    }
    if(obj.constraint.type==='copyRotation'){
      for(let i=0;i<3;i++){const a=Math.hypot(m[4*i],m[4*i+1],m[4*i+2]),b=Math.hypot(t[4*i],t[4*i+1],t[4*i+2])||1;
        for(let j=0;j<3;j++)m[4*i+j]=t[4*i+j]/b*a;}
    }
  }
  cache.set(obj.id,m);return m;
}
