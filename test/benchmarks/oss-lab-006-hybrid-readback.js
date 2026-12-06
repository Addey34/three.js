import {cases,fixture,runUpdate,implementations,record} from './oss-lab-006-fixtures.js';
import V3 from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-v3.js';
import V4 from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-v4.js';
const state=window.ossLab006={ready:false,error:null,adapter:null,errors:[],cases:[]};
async function run(){
 const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw Error('Native WebGPU required');const device=await adapter.requestDevice();
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,adapter.info?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));
 async function gpu(c,Impl){
  const f=fixture(c),buffer=device.createBuffer({size:f.size,usage:f.usage,mappedAtCreation:true});
  new Uint8Array(buffer.getMappedRange()).fill(165);buffer.unmap();
  const staging=device.createBuffer({size:f.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});const trace=[];
  device.pushErrorScope('validation');
  try{
   runUpdate(Impl,f,buffer,{writeBuffer(...args){const [_,offset,array,start=0,count=array.length-start]=args;trace.push({offset,start,count,bytes:count*array.BYTES_PER_ELEMENT});device.queue.writeBuffer(...args);}});
   const enc=device.createCommandEncoder();enc.copyBufferToBuffer(buffer,0,staging,0,f.size);device.queue.submit([enc.finish()]);
   await staging.mapAsync(GPUMapMode.READ);const bytes=Array.from(new Uint8Array(staging.getMappedRange()));staging.unmap();
   const err=await device.popErrorScope();if(err)throw Error(err.message);
   return {bytes,trace,remaining:f.bufferAttribute.updateRanges.length};
  }finally{buffer.destroy();staging.destroy();}
 }
 for(const c of cases.filter(c=>!c.recordingOnly&&!c.invalid)){
   const a=await gpu(c,implementations.Baseline);
   for(const [mode,Impl] of [['v3',V3],['v4',V4]]){
   const b=await gpu(c,Impl);
   const oracle=record(c,implementations.Baseline);
   if(JSON.stringify(a.bytes)!==JSON.stringify(b.bytes)||JSON.stringify(b.bytes)!==JSON.stringify(oracle.bytes)||JSON.stringify(b.trace)!==JSON.stringify(record(c,Impl).trace)||b.remaining!==0)throw Error(c.name+' mismatch');
   state.cases.push({mode,name:c.name,baseCalls:a.trace.length,newCalls:b.trace.length,baseBytes:a.trace.reduce((s,t)=>s+t.bytes,0),newBytes:b.trace.reduce((s,t)=>s+t.bytes,0)});
   }
 }
 await device.queue.onSubmittedWorkDone();device.destroy();state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
