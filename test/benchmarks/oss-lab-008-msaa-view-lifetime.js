import * as THREE from 'three/webgpu';
import { textureLoad, ivec2, vec4, uniform } from 'three/tsl';
import QuadMesh from '../../src/renderers/common/QuadMesh.js';
import { ExternalTexture } from '../../src/textures/ExternalTexture.js';

const state = window.lab008 = { ready: false, error: null, adapter: null, cases: [], lifetime: [], controls: [], gpuErrors: [], lost: [] };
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
  let alias=null,mixedMaterial=null;
  try{
   renderer.initRenderTarget(target);
   const data=backend.get(target.texture),primary=data.texture,msaa=data.msaaTexture;
   check(primary?.sampleCount===1&&msaa?.sampleCount===4&&primary!==msaa,'Original texture layout changed');
   alias=new ExternalTexture(msaa);
   alias.image={width:8,height:8,depth:1};alias.type=type;alias.format=target.texture.format;
   alias.generateMipmaps=false;
   alias.minFilter=THREE.NearestFilter;alias.magFilter=THREE.NearestFilter;
   check(primary.format===msaa.format,'Mismatched formats');
   const layout=backend.utils.getTextureSampleData(target.texture);
   check(layout.samples===4&&layout.primarySamples===1&&layout.isMSAA,'Original metadata changed');
   const aliasLayout=backend.utils.getTextureSampleData(alias);
   check(aliasLayout.samples===4&&aliasLayout.primarySamples===4&&!aliasLayout.isMSAA,'Alias metadata wrong');
   const pipe=device.createRenderPipeline({layout:'auto',vertex:{module:fullScreenShader,entryPoint:'vs'},fragment:{module:fullScreenShader,entryPoint:'fs',targets:[{format:msaa.format}]},primitive:{topology:'triangle-list'},multisample:{count:4}});
   const enc=device.createCommandEncoder();
   const sentinel=enc.beginRenderPass({colorAttachments:[{view:primary.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:1,b:0,a:1}}]});sentinel.end();
   const attachment={view:msaa.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:1}};
   if(resolve)attachment.resolveTarget=primary.createView();
   const pass=enc.beginRenderPass({colorAttachments:[attachment]});pass.setPipeline(pipe);pass.draw(3);pass.end();device.queue.submit([enc.finish()]);
   const samples=await read(msaa,true),resolved=(await read(primary,false))[0];
   for(let i=0;i<4;i++){check(near(samples[i][0],(i+1)/5),'wrong sample '+i);check(near(samples[i][1],0)&&near(samples[i][2],0)&&near(samples[i][3],1),'wrong sample components');}
   const expectedPrimary=resolve?[.5,0,0,1]:[0,1,0,1];
   check(resolved.every((v,i)=>near(v,expectedPrimary[i])),'wrong primary texture '+resolved);
   const index=uniform(0,'uint');
   material.fragmentNode=textureLoad(alias,ivec2(3,3),index);
   const tsl=[];
   for(let i=0;i<4;i++){
    index.value=i;
    renderer.setRenderTarget(output);quad.render(renderer);await device.queue.onSubmittedWorkDone();
    const pixels=await renderer.readRenderTargetPixelsAsync(output,3,3,1,1);
    const value=Array.from(pixels).slice(0,4).map(v=>v/255);
    const expected=samples[i];
    check(value.length===4&&value.every((v,j)=>near(v,expected[j],3/255)),'TSL sample differs '+resolve+':'+i+': '+value);
    tsl.push(value);
   }
   check(backend.get(alias).texture===msaa,'Alias created or bound a different texture');
   mixedMaterial=new THREE.NodeMaterial();
   mixedMaterial.fragmentNode=textureLoad(alias,ivec2(3,3),0).mul(.5).add(textureLoad(target.texture,ivec2(3,3),0).mul(.5));
   const mixedQuad=new QuadMesh(mixedMaterial);
   renderer.setRenderTarget(output);mixedQuad.render(renderer);await device.queue.onSubmittedWorkDone();
   const mixed=Array.from(await renderer.readRenderTargetPixelsAsync(output,3,3,1,1)).slice(0,4).map(v=>v/255);
   check(mixed.every((v,i)=>near(v,(samples[0][i]+resolved[i])*.5,3/255)),'Mixed primary/sample read differs '+mixed);
   if(type===THREE.UnsignedByteType){const bytes=await renderer.readRenderTargetPixelsAsync(target,3,3,1,1);check(Array.from(bytes).slice(0,4).every((v,i)=>near(v/255,resolved[i])),'Primary readback changed');}
   mixedMaterial.dispose();mixedMaterial=null;material.dispose();alias.dispose();alias=null;
   const afterAliasDispose=await read(msaa,true);
   check(JSON.stringify(afterAliasDispose)===JSON.stringify(samples),'Alias destroyed owner resource');
   // A second witness uses the actual Three.js render pass, not a raw pipeline.
   const writer=new THREE.NodeMaterial();
   writer.fragmentNode=vec4(0.25,0,0.75,1);
   const writerQuad=new QuadMesh(writer);
   let engineSamples,enginePrimary;
   try{
    const clear=device.createCommandEncoder();
    clear.beginRenderPass({colorAttachments:[{view:primary.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:1,b:0,a:1}}]}).end();
    device.queue.submit([clear.finish()]);
    renderer.setRenderTarget(target);writerQuad.render(renderer);await device.queue.onSubmittedWorkDone();
    const after=backend.get(target.texture);
    check(after.texture===primary&&after.msaaTexture===msaa,'Engine unexpectedly reallocated textures');
    engineSamples=await read(msaa,true);enginePrimary=(await read(primary,false))[0];
    const expectedSample=[.25,0,.75,1];
    check(engineSamples.every(sample=>sample.every((v,i)=>near(v,expectedSample[i],3/255))),'Engine multisampled render differs: '+JSON.stringify(engineSamples));
    check(enginePrimary.every((v,i)=>near(v,(resolve?expectedSample:[0,1,0,1])[i],3/255)),'Engine resolve state differs: '+enginePrimary);
   }finally{writer.dispose();}
   state.cases.push({resolve,type,layout,aliasLayout,mixed,aliasDisposePreserved:true,format:primary.format,primarySamples:primary.sampleCount,msaaSamples:msaa.sampleCount,samples,resolved,tsl,engineSamples,enginePrimary});
  }finally{renderer.setRenderTarget(null);if(mixedMaterial)mixedMaterial.dispose();material.dispose();if(alias)alias.dispose();output.dispose();target.dispose();}
 }
 // Explicitly managed view: the engine owns every GPU attachment.
 // The helper is deliberately test-only and does not expose a public API.
 function refreshView(target,alias){
  check(target.samples>=4&&target.storeMultisampledColorBuffer===true&&target.depth===1,'Unsupported retained MSAA view');
  renderer.initRenderTarget(target);
  const source=backend.get(target.texture).msaaTexture;
  check(source?.sampleCount===4&&(source.usage&GPUTextureUsage.TEXTURE_BINDING)!==0,'No sampleable attachment');
  if(alias.sourceTexture!==source){
   alias.dispose();
   alias.sourceTexture=source;
   alias.image={width:source.width,height:source.height,depth:1};
   alias.needsUpdate=true;
  }
  return source;
 }
 for(const type of [THREE.UnsignedByteType,THREE.HalfFloatType]){
  const target=new THREE.RenderTarget(8,8,{type,samples:4,resolveColorBuffer:false,depthBuffer:false});
  const output=new THREE.RenderTarget(8,8,{type:THREE.HalfFloatType,depthBuffer:false});
  const alias=new ExternalTexture();
  alias.type=type;alias.format=target.texture.format;alias.generateMipmaps=false;
  alias.minFilter=THREE.NearestFilter;alias.magFilter=THREE.NearestFilter;
  const mat=new THREE.NodeMaterial(),quad=new QuadMesh(mat);
  const weights=[.1,.2,.3,.4],phases=[];
  try{
   refreshView(target,alias);
   const loads=weights.map((w,i)=>textureLoad(alias,ivec2(3,3),i).mul(w));
   mat.fragmentNode=loads.reduce((a,b)=>a.add(b));
   let previous=null;
   for(const [name,color] of [['initial',[.25,.5,.75,1]],['resize',[.75,.25,.5,1]],['dispose-reinit',[.5,.75,.25,1]],['resolve-enabled',[.125,.375,.625,1]],['recover',[.875,.25,.125,1]]]){
    renderer.setRenderTarget(null);
    if(name!=='initial'){
     alias.dispose();
     if(name==='resize')target.setSize(16,12);
     else{
      target.dispose();
      if(name==='resolve-enabled')target.resolveColorBuffer=true;
      if(name==='recover'){
       target.storeMultisampledColorBuffer=false;
       let rejected=false;try{refreshView(target,alias);}catch(e){rejected=String(e).includes('Unsupported retained MSAA view');}
       check(rejected,'Discarded samples accepted');
       target.storeMultisampledColorBuffer=true;target.samples=0;rejected=false;
       try{refreshView(target,alias);}catch(e){rejected=String(e).includes('Unsupported retained MSAA view');}
       check(rejected,'Single sample source accepted');
       target.samples=4;target.resolveColorBuffer=false;
      }
     }
    }
    const source=refreshView(target,alias);
    check(source!==previous,'Expected a new owner allocation '+name);previous=source;
    const owner=backend.get(target.texture);
    check(owner.texture.sampleCount===1&&owner.msaaTexture===source,'Owner layout changed');
    const writer=new THREE.NodeMaterial();writer.fragmentNode=vec4(...color);
    const writerQuad=new QuadMesh(writer);
    try{renderer.setRenderTarget(target);writerQuad.render(renderer);await device.queue.onSubmittedWorkDone();}
    finally{writer.dispose();}
    const raw=await read(source,true);
    check(raw.every(v=>v.every((x,j)=>near(x,color[j],.004))),'Owner values wrong '+name);
    renderer.setRenderTarget(output);quad.render(renderer);
    const actual=(await read(backend.get(output.texture).texture,false))[0];
    const expected=raw.reduce((a,v,i)=>a.map((x,j)=>x+weights[i]*v[j]),[0,0,0,0]);
    check(actual.every((x,j)=>near(x,expected[j],.004)),'Reused view mismatch '+name+': '+actual);
    check(backend.get(alias).texture===source,'Stale alias '+name);
    const version=alias.version;
    check(refreshView(target,alias)===source&&alias.version===version,'Unchanged view refreshed unnecessarily');
    phases.push({name,resolve:target.resolveColorBuffer,width:source.width,height:source.height,raw,expected,actual});
   }
   state.lifetime.push({type,phases});
  }finally{renderer.setRenderTarget(null);mat.dispose();alias.dispose();output.dispose();target.dispose();}
 }
 // Independent externally allocated single-sample control: original sampling
 // layout, ordinary texture load, and non-owning disposal must remain unchanged.
 const external=device.createTexture({size:[8,8],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
 const alias=new ExternalTexture(external),out=new THREE.RenderTarget(8,8,{depthBuffer:false}),mat=new THREE.NodeMaterial();
 alias.image={width:8,height:8,depth:1};alias.generateMipmaps=false;alias.minFilter=THREE.NearestFilter;alias.magFilter=THREE.NearestFilter;
 try{
  const layout=backend.utils.getTextureSampleData(alias);
  check(layout.samples===1&&layout.primarySamples===1&&!layout.isMSAA,'Ordinary external texture metadata changed');
  const enc=device.createCommandEncoder();
  enc.beginRenderPass({colorAttachments:[{view:external.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:.25,g:.5,b:.75,a:1}}]}).end();device.queue.submit([enc.finish()]);
  mat.fragmentNode=textureLoad(alias,ivec2(3,3),0);
  renderer.setRenderTarget(out);new QuadMesh(mat).render(renderer);
  const actual=(await read(backend.get(out.texture).texture,false))[0],expected=(await read(external,false))[0];
  check(actual.every((v,i)=>near(v,expected[i])),'Ordinary external load mismatch');
  mat.dispose();alias.dispose();
  const after=(await read(external,false))[0];
  check(JSON.stringify(expected)===JSON.stringify(after),'External texture unexpectedly destroyed');
  state.controls.push({name:'single-sample-external',layout,expected,actual});
 }finally{renderer.setRenderTarget(null);mat.dispose();alias.dispose();out.dispose();external.destroy();}
 await device.queue.onSubmittedWorkDone();
 await renderer.dispose();
}
run().catch(e=>{state.error=String(e.stack??e);}).finally(()=>{state.ready=true;});
