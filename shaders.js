export const DEFAULT_WGSL=`
struct Params { resolution: vec2<f32>, time: f32, padding: f32 };
@group(0) @binding(0) var<uniform> params: Params;
struct VertexOut { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex fn vs(@builtin(vertex_index) index: u32) -> VertexOut {
  let p = array<vec2<f32>, 3>(vec2(-1., -1.), vec2(3., -1.), vec2(-1., 3.))[index];
  var out: VertexOut;
  out.position = vec4(p, 0., 1.);
  out.uv = p * 0.5 + vec2(0.5);
  return out;
}
@fragment fn fs(in: VertexOut) -> @location(0) vec4<f32> {
  let c = 0.5 + 0.5 * cos(params.time + in.uv.xyx + vec3(0., 2., 4.));
  return vec4(c, 1.);
}
`;
export async function previewWGSL(canvas,source){
  if(!navigator.gpu)throw Error('WebGPU is unavailable in this browser');
  const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error('No WebGPU adapter');
  const device=await adapter.requestDevice(),context=canvas.getContext('webgpu');
  if(!context){device.destroy();throw Error('WebGPU canvas is unavailable');}
  let running=true;
  try{
    const module=device.createShaderModule({code:source}),info=await module.getCompilationInfo();
    const errors=info.messages.filter(m=>m.type==='error');if(errors.length)throw Error(errors.map(m=>m.lineNum+': '+m.message).join('\n'));
    const format=navigator.gpu.getPreferredCanvasFormat();
    const pipeline=await device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format}]},primitive:{topology:'triangle-list'}});
    context.configure({device,format,alphaMode:'opaque'});
    const buffer=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
    let group;try{group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}}]});}catch{}
    const start=performance.now();
    function draw(now){
      if(!running)return;
      device.queue.writeBuffer(buffer,0,new Float32Array([canvas.width,canvas.height,(now-start)/1000,0]));
      const encoder=device.createCommandEncoder(),pass=encoder.beginRenderPass({colorAttachments:[{view:context.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]}]});
      pass.setPipeline(pipeline);if(group)pass.setBindGroup(0,group);pass.draw(3);pass.end();device.queue.submit([encoder.finish()]);requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
    return ()=>{running=false;context.unconfigure();device.destroy();};
  }catch(e){device.destroy();throw e;}
}
