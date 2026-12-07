import { WebGPURenderer, ReadbackBuffer } from 'three/webgpu';
import { Fn, instancedArray, instanceIndex, float, uniform, vec4 } from 'three/tsl';

const backend = new URLSearchParams(location.search).get('backend');
const s = window.lab012 = {ready:false,phase:'init',backend,observations:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
const values=b=>Array.from(new Float32Array(b));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let output,kernel,handle,device,uncaptured;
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
  await renderer.computeAsync(kernel);
  const read=(target=null,offset=0,count=-1)=>renderer.getArrayBufferAsync(output.value,target,offset,count);
  const full=values(await read());
  check(equal(full,[10,10,10,10,11,11,11,11,12,12,12,12,13,13,13,13]),'Compute control');
  s.full=full;
  const cases=[
   ['exact',16,16,16],['larger-offset',16,16,32],['larger-prefix',0,4,64],
   ['default-exact',16,-1,48],['larger-middle',32,4,16],['end-exact',48,16,16],
   ['larger-full-prefix',0,32,64]
  ];
  for(const [name,offset,count,capacity] of cases){
   s.phase=name;
   const dest=new ArrayBuffer(capacity);
   new Float32Array(dest).fill(-99);
   const length=count===-1?64-offset:count;
   const expected=full.slice(offset/4,(offset+length)/4).concat(Array((capacity-length)/4).fill(-99));
   const returned=await read(dest,offset,count);
   const actual=values(dest);
   const glError=gl?gl.getError():0;
   s.observations.push({name,offset,count,capacity,expected,actual,identity:returned===dest,glError});
   check(returned===dest,'Caller buffer identity');
   check(glError===0,'WebGL error '+glError);
  }
  s.phase='other-targets';
  const automatic=values(await read(null,16,16));
  handle=new ReadbackBuffer(64);
  check(await read(handle,16,16)===handle,'Handle identity');
  const reusable=values(handle.buffer);
  check(equal(automatic,[11,11,11,11])&&equal(reusable,automatic),'Other target controls');
  s.other={automatic,reusable};
  handle.release();handle.dispose();kernel.dispose();output.value.dispose();
  if(device)await device.queue.onSubmittedWorkDone();
  s.after=counts();
  check(equal(s.before,s.after),'Resource counter mismatch');
  check(s.gpuErrors.length===0,'GPU errors');
 }finally{
  handle?.dispose();
  if(output&&renderer.info.memoryMap.has(output.value)){kernel?.dispose();output.value.dispose();}
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
