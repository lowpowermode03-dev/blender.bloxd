// Find a free spot for a newly created scene object. Terrain is a floor,
// while discrete objects reserve their horizontal footprint.
export function freePlacement(project,bounds,preferred=[0,0,1.1]){
  const occupied=[];
  const backgrounds=new Set(['terrain','blockmap','flowers','lights','group','sound','camera','light']);
  for(const o of project.objects){
    if(!o.visible||backgrounds.has(o.type)||o.parentActor)continue;
    const b=bounds?.get(o.id);
    if(b)occupied.push(b);
    else if(Array.isArray(o.pos))occupied.push({lo:[o.pos[0]-.4,o.pos[1],o.pos[2]-.4],hi:[o.pos[0]+.4,o.pos[1]+1.5,o.pos[2]+.4]});
  }
  const radius=.55;
  const free=p=>!occupied.some(b=>p[0]+radius>b.lo[0]&&p[0]-radius<b.hi[0]&&
    p[2]+radius>b.lo[2]&&p[2]-radius<b.hi[2]&&p[1]+1.5>b.lo[1]&&p[1]<b.hi[1]);
  if(free(preferred))return [...preferred];
  for(let ring=1;ring<=32;ring++){
    const candidates=[];
    for(let x=-ring;x<=ring;x++)for(let z=-ring;z<=ring;z++){
      if(Math.max(Math.abs(x),Math.abs(z))!==ring)continue;
      candidates.push([preferred[0]+x*1.35,preferred[1],preferred[2]+z*1.35]);
    }
    candidates.sort((a,b)=>Math.hypot(a[0]-preferred[0],a[2]-preferred[2])-Math.hypot(b[0]-preferred[0],b[2]-preferred[2]));
    for(const p of candidates)if(free(p))return p;
  }
  return [preferred[0],preferred[1]+2,preferred[2]];
}
