import { implementations,U } from './oss-lab-006-fixtures.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { InstancedBufferAttribute } from '../../src/core/InstancedBufferAttribute.js';
import { InterleavedBuffer } from '../../src/core/InterleavedBuffer.js';
import { InterleavedBufferAttribute } from '../../src/core/InterleavedBufferAttribute.js';
import StorageBufferAttribute from '../../src/renderers/common/StorageBufferAttribute.js';
const state=window.lab006Lifecycle={ready:false,error:null,errors:[],adapter:null,cases:[]};
const vertex=U.VERTEX|U.COPY_DST|U.COPY_SRC;
const check=(v,m)=>{if(!v)throw Error(m);};
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const definitions=[
 {name:'float32-vec3',type:Float32Array,item:3,eligible:true},
 {name:'instanced-float32',type:Float32Array,item:3,eligible:true,kind:'instance'},
 {name:'float32-offset',type:Float32Array,item:3,eligible:true,offset:4},
 {name:'uint32',type:Uint32Array,item:1,eligible:true},
 {name:'int32',type:Int32Array,item:1,eligible:true},
 {name:'widen-uint8',type:Uint8Array,item:1,eligible:true},
 {name:'widen-int16',type:Int16Array,item:1,eligible:true},
 {name:'normalized-uint16',type:Uint16Array,item:2,normalized:true},
 {name:'padded-uint16',type:Uint16Array,item:3,normalized:true},
 {name:'interleaved',type:Float32Array,item:4,kind:'interleaved'},
 {name:'storage-vec4',type:Float32Array,item:4,kind:'storage',usage:vertex|U.STORAGE},
 {name:'index-uint32',type:Uint32Array,item:1,usage:U.INDEX|U.COPY_SRC|U.COPY_DST}
];
async function run(){
 const adapter=await navigator.gpu?.requestAdapter();check(adapter,'WebGPU required');const device=await adapter.requestDevice();
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,adapter.info?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));device.pushErrorScope('validation');
 async function execute(c,Impl){
  const n=c.item*32,offset=c.offset??0,array=new c.type(new ArrayBuffer((n+offset)*c.type.BYTES_PER_ELEMENT),offset*c.type.BYTES_PER_ELEMENT,n);
  for(let i=0;i<n;i++)array[i]=(i*13)%79;
  let attr,actual;
  if(c.kind==='interleaved'){actual=new InterleavedBuffer(array,c.item);attr=new InterleavedBufferAttribute(actual,2,1);}
  else if(c.kind==='instance')attr=actual=new InstancedBufferAttribute(array,c.item);
  else if(c.kind==='storage')attr=actual=new StorageBufferAttribute(array,c.item);
  else attr=actual=new BufferAttribute(array,c.item,c.normalized??false);
  const data={},trace=[];
  // createAttribute needs real createBuffer, while updateAttribute uses the recording proxy.
  const queue={writeBuffer(...args){const [_,offset,src,start=0,count=src.length-start]=args;trace.push({offset,count,bytes:count*src.BYTES_PER_ELEMENT});device.queue.writeBuffer(...args);}};
  const backend={device:{createBuffer:d=>device.createBuffer(d),queue},getBufferAttribute:()=>actual,get:()=>data};
  const util=new Impl(backend);util.createAttribute(attr,c.usage??vertex);
  const buffer=data.buffer;check(buffer&&buffer.size>=actual.array.byteLength,c.name+' buffer');
  async function read(){const staging=device.createBuffer({size:buffer.size,usage:U.COPY_DST|U.MAP_READ});try{const e=device.createCommandEncoder();e.copyBufferToBuffer(buffer,0,staging,0,buffer.size);device.queue.submit([e.finish()]);await staging.mapAsync(GPUMapMode.READ);const a=Array.from(new Uint8Array(staging.getMappedRange()));staging.unmap();return a;}finally{staging.destroy();}}
  try{
   const initial=await read(),phases=[];
   if(c.eligible)check(same(initial,Array.from(new Uint8Array(actual.array.buffer,actual.array.byteOffset,actual.array.byteLength))),c.name+' initial');
   for(let cycle=0;cycle<2;cycle++){
    // Seed untouched regions in GPU memory with bytes not present in the CPU array.
    const sentinel=new Uint32Array([0x76543210]);device.queue.writeBuffer(buffer,40,sentinel);
    const before=await read();
    for(let i=0;i<actual.array.length;i++)actual.array[i]=(i*7+cycle*11+23)%97;
    const ranges=[{start:0,count:2},{start:2,count:2},{start:12,count:2},{start:13,count:2}];
    for(const r of ranges)actual.addUpdateRange(r.start,r.count);
    trace.length=0;util.updateAttribute(attr);
    check(data.buffer===buffer,c.name+' buffer replaced');check(actual.updateRanges.length===0,c.name+' ranges remain');
    const after=await read();
    if(c.eligible){const expected=before.slice(),source=new Uint8Array(actual.array.buffer,actual.array.byteOffset,actual.array.byteLength);
     for(const r of ranges)for(let i=r.start*4;i<(r.start+r.count)*4;i++)expected[i]=source[i];
     check(same(after,expected),c.name+' independent byte oracle');
     check(same(after.slice(40,44),before.slice(40,44)),c.name+' gap overwritten');
    }
    phases.push({bytes:after,trace:trace.slice()});
    // Full update with no ranges must still replace the buffer data.
    actual.array.fill(cycle+3);trace.length=0;util.updateAttribute(attr);
    const full=await read();check(trace.length>0,c.name+' full not written');
    if(c.eligible)check(same(full,Array.from(new Uint8Array(actual.array.buffer,actual.array.byteOffset,actual.array.byteLength))),c.name+' full bytes');
    phases.push({bytes:full,trace:trace.slice()});
   }
   return {initial,phases,ctor:actual.array.constructor.name,size:buffer.size};
  }finally{buffer.destroy();}
 }
 try{
  for(const c of definitions){
   const a=await execute(c,implementations.Baseline),b=await execute(c,implementations.Candidate);
   check(same(a.initial,b.initial)&&a.ctor===b.ctor&&a.size===b.size,c.name+' initial mismatch');
   for(let i=0;i<a.phases.length;i++){
    check(same(a.phases[i].bytes,b.phases[i].bytes),c.name+' phase mismatch '+i);
    if(c.eligible&&i%2===0)check(a.phases[i].trace.length===4&&b.phases[i].trace.length===2,c.name+' expected 4 to 2');
    else check(JSON.stringify(a.phases[i].trace)===JSON.stringify(b.phases[i].trace),c.name+' fallback/full trace');
   }
   state.cases.push({name:c.name,ctor:a.ctor,size:a.size,baseCalls:a.phases.map(p=>p.trace.length),newCalls:b.phases.map(p=>p.trace.length)});
  }
  await device.queue.onSubmittedWorkDone();const error=await device.popErrorScope();check(!error,error?.message);
 }finally{device.destroy();}
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
