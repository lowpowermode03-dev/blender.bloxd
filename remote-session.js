// Ordered WebRTC data channels carry bounded, fragmented project snapshots.
const CHUNK = 4000, MAX = 16 * 1024 * 1024;
export function splitSnapshot(text, id) {
  if (typeof text !== 'string' || text.length > MAX) throw Error('Project exceeds the 16 MB sync limit');
  const total = Math.max(1, Math.ceil(text.length / CHUNK));
  return Array.from({length:total}, (_, index) => JSON.stringify({
    kind:'snapshot', id, index, total, data:text.slice(index*CHUNK,(index+1)*CHUNK)
  }));
}
export class SnapshotReceiver {
  constructor(){this.pending=null;}
  accept(raw) {
    if (typeof raw !== 'string' || raw.length > CHUNK*6+256) throw Error('Invalid sync packet');
    const m=JSON.parse(raw);
    if(m.kind!=='snapshot'||typeof m.id!=='string'||m.id.length>80||
      !Number.isInteger(m.total)||m.total<1||m.total>Math.ceil(MAX/CHUNK)||
      !Number.isInteger(m.index)||m.index<0||m.index>=m.total||
      typeof m.data!=='string'||m.data.length>CHUNK)throw Error('Invalid sync packet');
    if(m.index===0)this.pending={id:m.id,total:m.total,parts:[],size:0};
    const p=this.pending;
    if(!p||p.id!==m.id||p.total!==m.total||p.parts.length!==m.index)throw Error('Out-of-order sync packet');
    p.parts.push(m.data);p.size+=m.data.length;
    if(p.size>MAX){this.pending=null;throw Error('Project exceeds the sync limit');}
    if(p.parts.length===p.total){this.pending=null;return p.parts.join('');}
    return null;
  }
}
function gather(pc) {
  if(pc.iceGatheringState==='complete')return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const done=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',done);resolve();}};
    const timer=setTimeout(()=>{pc.removeEventListener('icegatheringstatechange',done);reject(Error('Network discovery timed out'));},20000);
    pc.addEventListener('icegatheringstatechange',done);done();
  });
}
export class RemoteSession {
  constructor({stun=false,onStatus=()=>{},onSnapshot=()=>{},onOpen=()=>{}}={}) {
    if(!globalThis.RTCPeerConnection)throw Error('WebRTC is unavailable in this browser');
    this.pc=new RTCPeerConnection({iceServers:stun?[{urls:'stun:stun.l.google.com:19302'}]:[]});
    this.status=onStatus;this.snapshot=onSnapshot;this.open=onOpen;this.receiver=new SnapshotReceiver();
    this.pc.ondatachannel=e=>this.attach(e.channel);
    this.pc.onconnectionstatechange=()=>this.status('Connection '+this.pc.connectionState);
    this.sendChain=Promise.resolve();this.receiveChain=Promise.resolve();
  }
  attach(channel) {
    this.channel=channel;
    channel.onopen=()=>{this.status('Connected');this.open();};
    channel.onclose=()=>this.status('Disconnected');
    channel.onerror=()=>this.status('Data channel error');
    channel.onmessage=e=>{
      this.receiveChain=this.receiveChain.then(async()=>{
        const text=this.receiver.accept(e.data);
        if(text!==null){const p=JSON.parse(text);if(p.version!==1||!Array.isArray(p.objects))throw Error('Unsupported project');await this.snapshot(text);}
      }).catch(err=>this.status('Sync error: '+err.message));
    };
  }
  async offer() {
    this.attach(this.pc.createDataChannel('bloxd-project',{ordered:true}));
    await this.pc.setLocalDescription(await this.pc.createOffer());await gather(this.pc);
    return JSON.stringify(this.pc.localDescription);
  }
  async answer(code) {
    const offer=JSON.parse(code);if(offer.type!=='offer'||typeof offer.sdp!=='string')throw Error('Expected an invitation');
    await this.pc.setRemoteDescription(offer);
    await this.pc.setLocalDescription(await this.pc.createAnswer());await gather(this.pc);
    return JSON.stringify(this.pc.localDescription);
  }
  async accept(code) {
    const answer=JSON.parse(code);if(answer.type!=='answer'||typeof answer.sdp!=='string')throw Error('Expected an answer');
    await this.pc.setRemoteDescription(answer);
  }
  send(text) {
    if(this.channel?.readyState!=='open')return;
    const packets=splitSnapshot(text,crypto.randomUUID());
    this.sendChain=this.sendChain.then(async()=>{
      for(const packet of packets){
        while(this.channel?.readyState==='open'&&this.channel.bufferedAmount>256*1024)await new Promise(r=>setTimeout(r,20));
        if(this.channel?.readyState!=='open')return;
        this.channel.send(packet);
      }
    }).catch(e=>this.status('Sync error: '+e.message));
  }
  close(){this.channel?.close();this.pc.close();this.status('Disconnected');}
}
