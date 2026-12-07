import * as THREE from 'three/webgpu';
import { textureLoad, ivec2, vec4, uniform } from 'three/tsl';
import QuadMesh from '../../src/renderers/common/QuadMesh.js';

const state = window.lab008 = { ready: false, error: null, adapter: null, cases: [], gpuErrors: [], lost: [] };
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
 await device.queue.onSubmittedWorkDone();
 await renderer.dispose();
}
run().catch(e=>{state.error=String(e.stack??e);}).finally(()=>{state.ready=true;});
