import { WebGPURenderer, ReadbackBuffer } from 'three/webgpu';
import { Fn, instancedArray, instanceIndex, float, uniform, vec4 } from 'three/tsl';

const backend = new URLSearchParams(location.search).get('backend');
const s = window.lab012 = { ready:false, phase:'init', backend, observations:[], gpuErrors:[] };
const check = (v,m) => { if(!v) throw Error(m); };
const values = b => Array.from(new Float32Array(b));
const expected = seed => Array.from({length:16},(_,i)=>seed+Math.floor(i/4));
const equal = (a,b) => JSON.stringify(a)===JSON.stringify(b);
async function run(){
 const renderer = new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let output,kernel,handle,other,device,uncaptured;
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
  output=instancedArray(4,'vec4');
  const seed=uniform(10);
  kernel=Fn(()=>{output.element(instanceIndex).assign(vec4(seed.add(float(instanceIndex))));})().compute(4);
  const dispatch=async n=>{seed.value=n;await renderer.computeAsync(kernel);};
  const read=(target=null,offset=0,count=-1)=>renderer.getArrayBufferAsync(output.value,target,offset,count);
  const rejected=async fn=>{try{await fn();return null;}catch(e){return String(e.message??e);}};
  const record=(name,data)=>s.observations.push({name,...data});
  s.phase='control';
  await dispatch(10);
  const full=values(await read());
  check(equal(full,expected(10)),'Initial compute control '+JSON.stringify(full));
  const supplied=new ArrayBuffer(16);
  check(await read(supplied,16,16)===supplied,'Caller-owned target identity');
  check(equal(values(supplied),[11,11,11,11]),'Caller-owned range');
  record('control',{full,range:values(supplied)});
  handle=new ReadbackBuffer(64);
  other=new ReadbackBuffer(16);
  s.phase='held';
  check(await read(handle,16,16)===handle,'Readback identity');
  const first=handle.buffer;
  check(equal(values(first),[11,11,11,11]),'First held result');
  const mappedAfterFirst=handle._mapped;
  await dispatch(20);
  check(equal(values(await read()),expected(20)),'Second compute control');
  check(await read(other,32,16)===other,'Independent handle');
  check(equal(values(other.buffer),[22,22,22,22]),'Independent handle result');
  other.release();
  check(other.buffer===null&&!other._mapped,'Independent release');
  const error=await rejected(()=>read(handle,32,16));
  record('held',{mappedAfterFirst,rejected:error!==null,error,sameBuffer:handle.buffer===first,after:values(handle.buffer)});
  handle.release();
  check(handle.buffer===null&&!handle._mapped,'Release clears state');
  check(await read(handle,0,16)===handle,'Reuse after release');
  check(equal(values(handle.buffer),[20,20,20,20]),'Reused result');
  record('release',{result:values(handle.buffer),mapped:handle._mapped});
  s.phase='dispose-reuse';
  handle.dispose();
  check(handle.buffer===null&&!handle._mapped,'Dispose clears state');
  check(!renderer.info.memoryMap.has(handle),'Disposed readback not tracked');
  check(await read(handle,48,16)===handle,'Reuse after disposal');
  check(equal(values(handle.buffer),[23,23,23,23]),'Result after disposal');
  handle.release();
  s.phase='overlapping';
  const p1=read(handle,0,16),p2=read(handle,32,16);
  const results=await Promise.allSettled([p1,p2]);
  check(results[0].status==='fulfilled','First overlapping read');
  record('overlap',{statuses:results.map(r=>r.status),error:results[1].status==='rejected'?String(results[1].reason.message??results[1].reason):null,result:values(handle.buffer),mapped:handle._mapped});
  handle.release();
  check(handle.buffer===null&&!handle._mapped,'Release after overlapping calls');
  s.phase='cleanup';
  handle.dispose();other.dispose();kernel.dispose();output.value.dispose();
  if(device)await device.queue.onSubmittedWorkDone();
  s.after=counts();
  check(equal(s.before,s.after),'Resource counter mismatch '+JSON.stringify({before:s.before,after:s.after}));
  check(!renderer.info.memoryMap.has(handle)&&!renderer.info.memoryMap.has(other)&&!renderer.info.memoryMap.has(output.value),'Tracked resource remains');
  if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
  check(s.gpuErrors.length===0,'GPU errors');
 }finally{
  handle?.dispose();other?.dispose();
  if(output&&renderer.info.memoryMap.has(output.value)){kernel?.dispose();output.value.dispose();}
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
