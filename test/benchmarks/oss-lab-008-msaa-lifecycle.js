import * as THREE from 'three/webgpu';
import { textureLoad, ivec2, vec4, uniform } from 'three/tsl';
import QuadMesh from '../../src/renderers/common/QuadMesh.js';

const state = window.lab008 = { ready: false, error: null, adapter: null, cases: [], lifecycle: [], diagnostics: [], gpuErrors: [], lost: [] };
const check = (v, m) => { if (!v) throw Error(m); };
const near = (a,b,t=2/255) => Math.abs(a-b)<=t;
const p = new URLSearchParams(location.search);
async function run(){
 const renderer = new THREE.WebGPURenderer({antialias:false});
 await renderer.init();
 check(renderer.backend.isWebGPUBackend,'Native WebGPU required');
 const backend=renderer.backend,device=backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 if(p.get('hardware')==='1'){
  check(state.adapter.isFallbackAdapter===false&&state.adapter.vendor&&state.adapter.architecture,'Physical adapter required');
  check(!/swiftshader|llvmpipe|software|warp|basic render/i.test(JSON.stringify(state.adapter)),'Software adapter rejected');
  check(state.adapter.vendor.toLowerCase().includes(p.get('vendor').toLowerCase()),'Unexpected vendor');
 }
 device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));
 device.lost.then(e=>state.lost.push(e.reason));
 renderer.setSize(8,8,false);
 const fullScreenShader=device.createShaderModule({code:
  '@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f { var pos=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3)); return vec4f(pos[i],0,1); }\n'+
  '@fragment fn fs(@builtin(sample_index) s:u32)->@location(0) vec4f { return vec4f(f32(s+1u)/5.0,0.0,0.0,1.0); }'
 });
 async function read(texture,msaa){
  const count=msaa?4:1;
  const code='@group(0) @binding(0) var tex: '+(msaa?'texture_multisampled_2d<f32>':'texture_2d<f32>')+';\n'+
   '@group(0) @binding(1) var<storage,read_write> result: array<vec4f>;\n'+
   '@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id:vec3u) { result[id.x]=textureLoad(tex,vec2i(3,3),i32(id.x)); }';
  const pipe=device.createComputePipeline({layout:'auto',compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
  const result=device.createBuffer({size:count*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  const staging=device.createBuffer({size:count*16,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  try{
   const bind=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:texture.createView()},{binding:1,resource:{buffer:result}}]});
   const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipe);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(count);pass.end();
   encoder.copyBufferToBuffer(result,0,staging,0,count*16);device.queue.submit([encoder.finish()]);
   await staging.mapAsync(GPUMapMode.READ);const a=Array.from(new Float32Array(staging.getMappedRange()));staging.unmap();
   return Array.from({length:count},(_,i)=>a.slice(i*4,i*4+4));
  }finally{result.destroy();staging.destroy();}
 }
 for(const type of [THREE.UnsignedByteType,THREE.HalfFloatType])for(const resolve of [true,false]){
  const target=new THREE.RenderTarget(8,8,{type,samples:4,resolveColorBuffer:resolve,storeMultisampledColorBuffer:true,depthBuffer:false});
  const output=new THREE.RenderTarget(8,8,{samples:0,depthBuffer:false});
  const material=new THREE.NodeMaterial(),quad=new QuadMesh(material);
  try{
   renderer.initRenderTarget(target);
   const data=backend.get(target.texture),primary=data.texture,msaa=resolve?data.msaaTexture:primary;
   check(primary?.sampleCount===(resolve?1:4)&&msaa?.sampleCount===4,'Unexpected texture layout');
   check(resolve?primary!==msaa:data.msaaTexture===undefined,'Unexpected duplicate texture');
   check(primary.format===msaa.format,'Mismatched formats');
   const layout=backend.utils.getTextureSampleData(target.texture);
   check(layout.samples===4&&layout.primarySamples===(resolve?1:4)&&layout.isMSAA===resolve,'Unexpected sample metadata');
   const pipe=device.createRenderPipeline({layout:'auto',vertex:{module:fullScreenShader,entryPoint:'vs'},fragment:{module:fullScreenShader,entryPoint:'fs',targets:[{format:msaa.format}]},primitive:{topology:'triangle-list'},multisample:{count:4}});
   const enc=device.createCommandEncoder();
   if(resolve){const sentinel=enc.beginRenderPass({colorAttachments:[{view:primary.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:1,b:0,a:1}}]});sentinel.end();}
   const attachment={view:msaa.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:1}};
   if(resolve)attachment.resolveTarget=primary.createView();
   const pass=enc.beginRenderPass({colorAttachments:[attachment]});pass.setPipeline(pipe);pass.draw(3);pass.end();device.queue.submit([enc.finish()]);
   const samples=await read(msaa,true),resolved=resolve?(await read(primary,false))[0]:null;
   for(let i=0;i<4;i++){check(near(samples[i][0],(i+1)/5),'wrong sample '+i);check(near(samples[i][1],0)&&near(samples[i][2],0)&&near(samples[i][3],1),'wrong sample components');}
   if(resolve)check(resolved.every((v,i)=>near(v,[.5,0,0,1][i])),'wrong resolved texture '+resolved);
   const index=uniform(0,'uint');
   material.fragmentNode=textureLoad(target.texture,ivec2(3,3),index);
   const tsl=[];
   for(let i=0;i<(resolve?1:4);i++){
    index.value=i;
    renderer.setRenderTarget(output);quad.render(renderer);await device.queue.onSubmittedWorkDone();
    const pixels=await renderer.readRenderTargetPixelsAsync(output,3,3,1,1);
    const value=Array.from(pixels).slice(0,4).map(v=>v/255);
    const expected=resolve?resolved:samples[i];
    check(value.length===4&&value.every((v,j)=>near(v,expected[j],3/255)),'TSL sample differs '+resolve+':'+i+': '+value);
    tsl.push(value);
   }
   // A second witness uses the actual Three.js render pass, not a raw pipeline.
   const writer=new THREE.NodeMaterial();
   writer.fragmentNode=vec4(0.25,0,0.75,1);
   const writerQuad=new QuadMesh(writer);
   let engineSamples,enginePrimary;
   try{
    if(resolve){const clear=device.createCommandEncoder();
    clear.beginRenderPass({colorAttachments:[{view:primary.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:1,b:0,a:1}}]}).end();
    device.queue.submit([clear.finish()]);}
    renderer.setRenderTarget(target);writerQuad.render(renderer);await device.queue.onSubmittedWorkDone();
    const after=backend.get(target.texture);
    check(after.texture===primary&&(resolve?after.msaaTexture===msaa:after.msaaTexture===undefined),'Engine unexpectedly reallocated textures');
    engineSamples=await read(msaa,true);enginePrimary=resolve?(await read(primary,false))[0]:null;
    const expectedSample=[.25,0,.75,1];
    check(engineSamples.every(sample=>sample.every((v,i)=>near(v,expectedSample[i],3/255))),'Engine multisampled render differs: '+JSON.stringify(engineSamples));
    check(!resolve||enginePrimary.every((v,i)=>near(v,expectedSample[i],3/255)),'Engine resolve state differs: '+enginePrimary);
   }finally{writer.dispose();}
   state.cases.push({resolve,type,layout,format:primary.format,primarySamples:primary.sampleCount,msaaSamples:msaa.sampleCount,samples,resolved,tsl,engineSamples,enginePrimary});
  }finally{renderer.setRenderTarget(null);material.dispose();output.dispose();target.dispose();}
 }
 // HDR weighted resolve: independent native sample truth and a floating-point
 // output, not the quantized RGBA8 output used by the basic campaign.
 const target=new THREE.RenderTarget(8,8,{type:THREE.HalfFloatType,samples:4,resolveColorBuffer:false,depthBuffer:false});
 const output=new THREE.RenderTarget(8,8,{type:THREE.HalfFloatType,depthBuffer:false});
 const mat=new THREE.NodeMaterial(),quad=new QuadMesh(mat);
 const weights=[.1,.2,.3,.4];
 try{
  renderer.initRenderTarget(target);
  const texture=backend.get(target.texture).texture;
  const shader=device.createShaderModule({code:
   '@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f { var p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3)); return vec4f(p[i],0,1); }\n'+
   '@fragment fn fs(@builtin(sample_index) s:u32)->@location(0) vec4f { var v=array<f32,4>(0.25,1.0,2.0,4.0);return vec4f(v[s],0,0,1); }'
  });
  const pipe=device.createRenderPipeline({layout:'auto',vertex:{module:shader,entryPoint:'vs'},fragment:{module:shader,entryPoint:'fs',targets:[{format:texture.format}]},primitive:{topology:'triangle-list'},multisample:{count:4}});
  const enc=device.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:texture.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:1}}]});pass.setPipeline(pipe);pass.draw(3);pass.end();device.queue.submit([enc.finish()]);
  const raw=await read(texture,true);
  check(raw.every((v,i)=>near(v[0],[.25,1,2,4][i],.001)),'HDR source mismatch');
  const loads=weights.map((w,i)=>textureLoad(target.texture,ivec2(3,3),i).mul(w));
  mat.fragmentNode=loads.reduce((a,b)=>a.add(b));
  async function witness(){
   renderer.setRenderTarget(output);quad.render(renderer);
   const v=(await read(backend.get(output.texture).texture,false))[0];
   return v;
  }
  const expected=raw.reduce((a,v,i)=>a+v[0]*weights[i],0),actual=await witness();
  check(near(actual[0],expected,.004)&&near(actual[3],1,.004),'HDR weighted resolve mismatch '+actual);
  state.lifecycle.push({name:'hdr-weighted',raw,expected,actual});
  // Reuse the consumer material, node graph and output across a source resize
  // and explicit disposal/reinitialization. A constant writer gives a fresh oracle.
  for(const phase of ['resize','dispose-reinit']){
   renderer.setRenderTarget(null);
   const before=backend.get(target.texture).texture;
   if(phase==='resize')target.setSize(16,12);else target.dispose();
   renderer.initRenderTarget(target);
   const after=backend.get(target.texture).texture;
   check(before!==after&&after.sampleCount===4&&after.width===16&&after.height===12,'Lifecycle allocation mismatch '+phase);
   const color=phase==='resize'?[1.5,.5,.25,1]:[3,.25,.5,1];
   // Use a fresh writer material for each stage to isolate consumer rebinding.
   const stageMat=new THREE.NodeMaterial();stageMat.fragmentNode=vec4(...color);
   const stageQuad=new QuadMesh(stageMat);
   try{renderer.setRenderTarget(target);stageQuad.render(renderer);await device.queue.onSubmittedWorkDone();}
   finally{stageMat.dispose();}
   const rawAfter=await read(after,true),actualAfter=await witness();
   check(rawAfter.every(v=>v.every((x,j)=>near(x,color[j],.004))),'Lifecycle source mismatch '+phase);
   check(actualAfter.every((x,j)=>near(x,color[j],.004)),'Lifecycle consumer mismatch '+phase+': '+actualAfter);
   state.lifecycle.push({name:phase,width:after.width,height:after.height,samples:after.sampleCount,raw:rawAfter,actual:actualAfter});
  }
 }finally{renderer.setRenderTarget(null);mat.dispose();output.dispose();target.dispose();}
 // Diagnostic only: a mismatch is recorded, not hidden or considered a pass.
 // Do not submit a draw with inconsistent metadata.
 for(const property of ['resolveColorBuffer','storeMultisampledColorBuffer','samples']){
  const target=new THREE.RenderTarget(8,8,{samples:4,resolveColorBuffer:false,storeMultisampledColorBuffer:true,depthBuffer:false});
  try{
   renderer.initRenderTarget(target);
   const before=backend.get(target.texture).texture;
   target[property]=property==='samples'?0:!target[property];
   renderer.initRenderTarget(target);
   const after=backend.get(target.texture).texture,layout=backend.utils.getTextureSampleData(target.texture);
   state.diagnostics.push({property,before:before.sampleCount,actual:after.sampleCount,expected:layout.primarySamples,reallocated:before!==after,consistent:after.sampleCount===layout.primarySamples});
  }finally{target.dispose();}
 }
 // Layout and usage diagnostics (no invalid GPU copy is attempted).
 for(const options of [
  {name:'ordinary',samples:0},{name:'resolved',samples:4,resolveColorBuffer:true},
  {name:'discard',samples:4,resolveColorBuffer:false,storeMultisampledColorBuffer:false},
  {name:'array',samples:4,resolveColorBuffer:false,depth:2},
  {name:'mips',samples:4,resolveColorBuffer:false,generateMipmaps:true}
 ]){
  const {name,...rest}=options;
  const target=new THREE.RenderTarget(8,8,{depthBuffer:false,...rest});
  try{
   const layout=backend.utils.getTextureSampleData(target.texture);
   check(layout.primarySamples===1,'Excluded configuration changed '+name);
   state.diagnostics.push({name,layout});
  }finally{target.dispose();}
 }
 await device.queue.onSubmittedWorkDone();
 await renderer.dispose();
}
run().catch(e=>{state.error=String(e.stack??e);}).finally(()=>{state.ready=true;});
