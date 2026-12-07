import { WebGPURenderer } from 'three/webgpu';
import { Fn, instancedArray, instanceIndex, float, uniform, vec4 } from 'three/tsl';

const params=new URLSearchParams(location.search);
const backend=params.get('backend'),mode=params.get('mode');
const s=window.lab012={ready:false,phase:'init',backend,mode,cycles:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const expected=(seed,delta=0)=>Array.from({length:16},(_,i)=>seed+Math.floor(i/4)+delta);
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let source,dest,producer,consumer,device,uncaptured;
 try{
  await renderer.init();
  check(backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=renderer.backend.device;
  const gl=renderer.backend.gl;
  if(device){
   const a=device.adapterInfo;
   s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
   check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
   uncaptured=e=>s.gpuErrors.push(e.error.message);
   device.addEventListener('uncapturederror',uncaptured);
  }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');
  }
  const counts=()=>{const m=renderer.info.memory;return {storage:m.storageAttributes,storageBytes:m.storageAttributesSize,readback:m.readbackBuffers,readbackBytes:m.readbackBuffersSize};};
  s.before=counts();
  source=instancedArray(4,'vec4');
  dest=instancedArray(4,'vec4');
  const seed=uniform(10);
  producer=Fn(()=>{source.element(instanceIndex).assign(vec4(seed.add(float(instanceIndex))));})().compute(4);
  consumer=Fn(()=>{dest.element(instanceIndex).assign(source.element(instanceIndex).add(vec4(7)));})().compute(4);
  const attrs=[source.value,dest.value];
  const generation=a=>renderer._attributes.has(a)?renderer._attributes.get(a).generation:null;
  const handles=a=>{
   const d=renderer.backend.get(renderer.backend.getBufferAttribute(a));
   return device?[d.buffer]:Array.from(d.buffers??[d.bufferGPU]);
  };
  let previousHandles=null,previousGenerations=null;
  for(let i=0;i<7;i++){
   s.phase='cycle-'+i;
   const disposeMask=attrs.map((a,j)=>i>0&&(mode==='both'||mode===(j===0?'source':'dest')));
   if(i>0){
    for(let j=0;j<2;j++)if(disposeMask[j])attrs[j].dispose();
   }
   const record={i,disposeMask,afterDispose:counts(),trackedAfterDispose:attrs.map(a=>renderer.info.memoryMap.has(a))};
   s.cycles.push(record);
   if(device)device.pushErrorScope('validation');
   try{
    seed.value=10+i*20;
    await renderer.computeAsync(producer);
    await renderer.computeAsync(consumer);
    record.generations=attrs.map(generation);
    const currentHandles=attrs.map(handles);
    record.handleCounts=currentHandles.map(a=>a.length);
    check(currentHandles.every(a=>a.length===(device?1:2)&&a.every(Boolean)),'Missing GPU handles');
    if(i>0){
     record.generationChanged=record.generations.map((g,j)=>g!==previousGenerations[j]);
     record.handlesReplaced=currentHandles.map((hs,j)=>hs.every(h=>!previousHandles[j].includes(h)));
     record.handlesPreserved=currentHandles.map((hs,j)=>hs.every(h=>previousHandles[j].includes(h)));
    }
    previousGenerations=record.generations;
    previousHandles=currentHandles;
    record.source=Array.from(new Float32Array(await renderer.getArrayBufferAsync(attrs[0])));
    record.dest=Array.from(new Float32Array(await renderer.getArrayBufferAsync(attrs[1])));
    record.expectedSource=expected(seed.value);
    record.expectedDest=expected(seed.value,7);
    record.afterCompute=counts();
   }catch(e){record.error=String(e.stack??e);}
   finally{
    record.validation=device?(await device.popErrorScope())?.message??null:null;
    record.glError=gl?gl.getError():0;
   }
   record.clean=!record.error&&!record.validation&&!record.glError&&equal(record.source,record.expectedSource)&&equal(record.dest,record.expectedDest)&&equal(record.trackedAfterDispose,i===0?[false,false]:disposeMask.map(v=>!v))&&(i===0||equal(record.generationChanged,disposeMask)&&equal(record.handlesReplaced,disposeMask)&&equal(record.handlesPreserved,disposeMask.map(v=>!v)))&&record.afterCompute?.storage===2&&record.afterCompute?.storageBytes===128&&record.afterDispose.storage===(i===0?0:disposeMask.filter(v=>!v).length);
   if(record.error||record.validation||record.glError)break;
  }
  s.phase='cleanup';
  producer.dispose();consumer.dispose();source.value.dispose();dest.value.dispose();
  if(device)await device.queue.onSubmittedWorkDone();
  s.after=counts();
  check(equal(s.before,s.after),'Resource counter mismatch');
  check(attrs.every(a=>!renderer.info.memoryMap.has(a)),'Tracked storage remains');
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  producer?.dispose();consumer?.dispose();source?.value.dispose();dest?.value.dispose();
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
