// Scene shader interface: vertex attributes match the studio's interleaved mesh.
export const DEFAULT_SCENE_WGSL = `
struct Scene {
  vp: mat4x4<f32>,
  eye: vec4<f32>,        // xyz camera position, w material opacity
  sun: vec4<f32>,        // xyz direction, w intensity
  ambient: vec4<f32>,    // xyz color, w exposure
  fog: vec4<f32>,        // xyz color, w density
  pointPosition: array<vec4<f32>, 4>, // xyz position, w power
  pointColor: array<vec4<f32>, 4>,
  flags: vec4<f32>,      // x point count, y filmic
};
@group(0) @binding(0) var<uniform> scene: Scene;
@group(1) @binding(0) var surface: texture_2d<f32>;
@group(1) @binding(1) var surfaceSampler: sampler;
struct VertexIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tint: vec3<f32>,
};
struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tint: vec3<f32>,
};
@vertex fn vs(v: VertexIn) -> VertexOut {
  var o: VertexOut;
  var clip = scene.vp * vec4(v.pos, 1.0);
  clip.z = (clip.z + clip.w) * 0.5;
  o.position = clip;
  o.pos = v.pos; o.normal = v.normal; o.uv = v.uv; o.tint = v.tint;
  return o;
}
@fragment fn fs(v: VertexOut) -> @location(0) vec4<f32> {
  let texel = textureSample(surface, surfaceSampler, v.uv);
  if (texel.a < 0.1) { discard; }
  let diffuse = max(dot(normalize(v.normal), normalize(scene.sun.xyz)), 0.0);
  var light = scene.ambient.xyz + vec3<f32>(diffuse * scene.sun.w);
  for (var i = 0u; i < 4u; i++) {
    if (f32(i) >= scene.flags.x) { break; }
    let delta = scene.pointPosition[i].xyz - v.pos;
    let dist = length(delta);
    light += scene.pointColor[i].xyz * scene.pointPosition[i].w *
      max(dot(normalize(v.normal), normalize(delta)), 0.0) / (1.0 + dist * dist * 2.0);
  }
  let linear = pow(max(texel.rgb * v.tint, vec3<f32>(0.0)), vec3<f32>(2.2));
  var litColor = linear * light * scene.ambient.w;
  if (scene.flags.y > 0.5) {
    litColor = clamp((litColor * (2.51 * litColor + 0.03)) / (litColor * (2.43 * litColor + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let col = pow(max(litColor, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2));
  let fogAmount = 1.0 - exp(-scene.fog.w * distance(v.pos, scene.eye.xyz));
  return vec4(mix(col, scene.fog.xyz, fogAmount), texel.a * scene.eye.w);
}
`;

export class SceneGPU {
  constructor(sceneCanvas, sources, onLost) {
    this.sceneCanvas = sceneCanvas; this.sources = sources; this.onLost = onLost;
    this.active = false; this.meshes = []; this.textures = new Map();
  }
  async init() {
    if (this.device) return;
    if (!navigator.gpu) throw Error('WebGPU is unavailable in this browser');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw Error('No WebGPU adapter is available');
    const device = await adapter.requestDevice();
    this.device = device;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gpu-scene';
    Object.assign(this.canvas.style, {position:'absolute', inset:'0', width:'100%', height:'100%', pointerEvents:'none', zIndex:'0', display:'none'});
    this.sceneCanvas.after(this.canvas);
    this.context = this.canvas.getContext('webgpu');
    if (!this.context) { this.dispose(); throw Error('WebGPU canvas is unavailable'); }
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({device, format:this.format, alphaMode:'premultiplied'});
    this.sceneLayout = device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform',minBindingSize:272}}]});
    this.texLayout = device.createBindGroupLayout({entries:[
      {binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},
      {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}}
    ]});
    this.layout = device.createPipelineLayout({bindGroupLayouts:[this.sceneLayout,this.texLayout]});
    this.sampler = device.createSampler({magFilter:'nearest',minFilter:'nearest'});
    device.lost.then(() => {if (this.device === device) {this.dispose(); this.onLost?.();}});
  }
  async compile(source) {
    await this.init();
    const d = this.device, module = d.createShaderModule({code:source});
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter(m => m.type === 'error');
    if (errors.length) throw Error(errors.map(m => m.lineNum + ': ' + m.message).join('\n'));
    const vertex = {module,entryPoint:'vs',buffers:[{arrayStride:44,attributes:[
      {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'float32x3'},
      {shaderLocation:2,offset:24,format:'float32x2'}, {shaderLocation:3,offset:32,format:'float32x3'}
    ]}]};
    const make = transparent => d.createRenderPipelineAsync({
      layout:this.layout, vertex,
      fragment:{module,entryPoint:'fs',targets:[{format:this.format,...(transparent?{blend:{
        color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},
        alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}
      }}:{})}]},
      primitive:{topology:'triangle-list',cullMode:'none'},
      depthStencil:{format:'depth24plus',depthWriteEnabled:!transparent,depthCompare:'less-equal'}
    });
    const [opaque,transparent] = await Promise.all([make(false),make(true)]);
    this.pipelines = {opaque,transparent}; this.active = true;
    this.canvas.style.display = ''; this.sceneCanvas.style.opacity = '0';
  }
  texture(key) {
    const source = this.sources.get(key), old = this.textures.get(key);
    if (old && old.source === source) return old.group;
    old?.texture.destroy();
    const d = this.device, width = source?.width || 1, height = source?.height || 1;
    const texture = d.createTexture({size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
    if (source) d.queue.copyExternalImageToTexture({source},{texture},[width,height]);
    else d.queue.writeTexture({texture},new Uint8Array([255,255,255,255]),{bytesPerRow:4},[1,1]);
    const group = d.createBindGroup({layout:this.texLayout,entries:[{binding:0,resource:texture.createView()},{binding:1,resource:this.sampler}]});
    this.textures.set(key,{source,texture,group}); return group;
  }
  clearMeshes() {
    for (const m of this.meshes) {m.vertices.destroy(); m.uniform.destroy();}
    this.meshes = []; this.batch = null;
  }
  updateBatch(batch) {
    if (this.batch === batch) return;
    this.clearMeshes(); this.batch = batch;
    const d = this.device;
    for (const [key, data] of [...batch.groups].sort(([a],[b])=>Number(a.includes('\x1f'))-Number(b.includes('\x1f')))) {
      if (!data.length) continue;
      const [texture,alpha] = key.split('\x1f'), vertices = d.createBuffer({size:data.length*4,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
      d.queue.writeBuffer(vertices,0,new Float32Array(data));
      const uniform = d.createBuffer({size:272,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
      const group = d.createBindGroup({layout:this.sceneLayout,entries:[{binding:0,resource:{buffer:uniform}}]});
      this.meshes.push({vertices,uniform,group,texture,alpha:alpha===undefined?1:Number(alpha),transparent:alpha!==undefined,count:data.length/11});
    }
  }
  render(batch, vp, eye, lit, settings={}) {
    if (!this.active) return false;
    const d = this.device, c = this.canvas, src = this.sceneCanvas;
    if (c.width !== src.width || c.height !== src.height) {c.width=src.width;c.height=src.height;}
    if (!c.width || !c.height) return false;
    if (!this.depth || this.depthWidth !== c.width || this.depthHeight !== c.height) {
      this.depth?.destroy(); this.depthWidth=c.width;this.depthHeight=c.height;
      this.depth=d.createTexture({size:[c.width,c.height],format:'depth24plus',usage:GPUTextureUsage.RENDER_ATTACHMENT});
    }
    this.updateBatch(batch);
    const sun=settings.sunDirection||[-.55,1,.7], ambient=settings.ambient||[.47,.53,.66], fog=settings.fogColor||[.2,.22,.25];
    for (const m of this.meshes) {
      const u = new Float32Array(68);
      u.set(vp,0);u.set([...eye,m.alpha],16);u.set([...sun,lit?(settings.sunPower??1):0],20);
      u.set([...(lit?ambient:[1,1,1]),settings.exposure??1],24);u.set([...fog,settings.fogDensity??0],28);
      const lights=lit?(settings.lights||[]).slice(0,4):[];
      lights.forEach((l,i)=>{u.set([...l.pos,l.power??2],32+i*4);u.set([...(l.color||[1,1,1]),0],48+i*4);});
      u.set([lights.length,settings.filmic?1:0,0,0],64);
      d.queue.writeBuffer(m.uniform,0,u);
    }
    const encoder=d.createCommandEncoder(), pass=encoder.beginRenderPass({
      colorAttachments:[{view:this.context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}],
      depthStencilAttachment:{view:this.depth.createView(),depthLoadOp:'clear',depthStoreOp:'store',depthClearValue:1}
    });
    for (const m of this.meshes) {
      pass.setPipeline(m.transparent?this.pipelines.transparent:this.pipelines.opaque);
      pass.setBindGroup(0,m.group);pass.setBindGroup(1,this.texture(m.texture));
      pass.setVertexBuffer(0,m.vertices);pass.draw(m.count);
    }
    pass.end();d.queue.submit([encoder.finish()]);return true;
  }
  disable() {
    this.active=false;
    if(this.canvas)this.canvas.style.display='none';
    this.sceneCanvas.style.opacity='';
  }
  dispose() {
    this.disable();this.clearMeshes();this.depth?.destroy();this.depth=null;
    for(const t of this.textures.values())t.texture.destroy();
    this.textures.clear();this.context?.unconfigure();this.canvas?.remove();
    const d=this.device;this.device=null;d?.destroy();
  }
}
