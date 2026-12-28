// Cubic curves use handle offsets in frame/value units.
const cubic=(a,b,c,d,t)=>{const u=1-t;return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d;};
export function channelValue(key,channel){
  const p=channel.split('.');
  return p[0]==='pose'?(key.pose?.[p[1]]?.[+p[2]]||0):key[p[0]]?.[+p[1]]||0;
}
export function setChannel(key,channel,value){
  const [field,index,axis]=channel.split('.');
  if(field==='pose'){key.pose||={};key.pose[index]||=[0,0,0];key.pose[index][+axis]=value;}
  else{key[field]||=[0,0,0];key[field][+index]=value;}
}
export function handlesFor(key,channel,span=12){
  return key.curves?.[channel]||{in:[-span/3,0],out:[span/3,0]};
}
export function curveValue(a,b,channel,frame){
  const span=b.frame-a.frame;if(span<=0)return channelValue(a,channel);
  const av=channelValue(a,channel),bv=channelValue(b,channel);
  const ah=handlesFor(a,channel,span).out,bh=handlesFor(b,channel,span).in;
  const x1=a.frame+Math.max(0,Math.min(span,ah[0])),x2=b.frame+Math.min(0,Math.max(-span,bh[0]));
  let lo=0,hi=1;
  for(let i=0;i<24;i++){const t=(lo+hi)/2;if(cubic(a.frame,x1,x2,b.frame,t)<frame)lo=t;else hi=t;}
  return cubic(av,av+ah[1],bv+bh[1],bv,(lo+hi)/2);
}
export function channelsFor(a,b){
  return new Set([...Object.keys(a.curves||{}),...Object.keys(b.curves||{})]);
}
export function transformChannels(){
  return ['pos','rot','scale'].flatMap(f=>[0,1,2].map(i=>f+'.'+i));
}
