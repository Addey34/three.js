import { implementations, cases, record, U, unionComponents } from './oss-lab-006-fixtures.js';
import V3 from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-v3.js';
import V4 from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-v4.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
const usage=U.VERTEX|U.COPY_SRC|U.COPY_DST;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function verify(){
 const out=[];
 for(const c of cases){
  if(c.shared&&typeof SharedArrayBuffer==='undefined')continue;
  const a=record(c,implementations.Baseline),v2=record(c,implementations.Candidate),v3=record(c,V3),v4=record(c,V4);
  for(const b of [v3,v4]){
  check(same(a.bytes,b.bytes)&&a.error===b.error&&same(a.remaining,b.remaining),c.name+' bytes/error/ranges');
  if(c.fallback)check(same(a.trace,b.trace),c.name+' fallback');
  else{check(b.trace.length<=a.trace.length,c.name+' call count');
   const bytes=x=>x.trace.reduce((s,t)=>s+t.bytes,0);
   check(bytes(b)<=bytes(a),c.name+' byte count');
   if(c.ranges.length){const union=unionComponents(c);for(let i=0;i<b.bytes.length;i++)if(!union.has(i>>2))check(b.bytes[i]===165,c.name+' gap');}
  }
  }
  out.push({name:c.name,a:a.trace.length,v2:v2.trace.length,v3:v3.trace.length,v4:v4.trace.length});
 }
 return out;
}
function shuffle(r){let s=183721;const a=r.slice();for(let i=a.length-1;i>0;i--){s=(Math.imul(s,1664525)+1013904223)>>>0;const j=s%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
const scenarios=[{name:'full',ranges:[]},{name:'single',ranges:[{start:0,count:3}]}];
for(const n of [2,8,64,256])for(const kind of ['contiguous','sparse','clustered']){
 const ranges=Array.from({length:n},(_,i)=>({start:kind==='contiguous'?i*3:kind==='clustered'?Math.floor(i/8)*32+i%8*3:i*4,count:kind==='sparse'?1:3}));
 scenarios.push({name:kind+'-'+n,ranges});
 if(n>=64){scenarios.push({name:kind+'-reverse-'+n,ranges:ranges.slice().reverse()},{name:kind+'-shuffled-'+n,ranges:shuffle(ranges)});}
}
// Held-out adversarial patterns, not used to select the original three-way benchmark.
for(const n of [64,256]){
 const dense=Array.from({length:n},(_,i)=>({start:i*4,count:3}));
 const broad=Array.from({length:n},(_,i)=>({start:i*12,count:1}));
 const duplicates=Array.from({length:n},(_,i)=>({start:(i%16)*3,count:3}));
 const separated=Array.from({length:n},(_,i)=>({start:Math.floor(i/16)*128+(i%16)*3,count:3}));
 const almost=Array.from({length:n},(_,i)=>({start:i*3,count:3}));
 [almost[n/2-1],almost[n/2]]=[almost[n/2],almost[n/2-1]];
 for(const [name,ranges] of [['dense-disjoint',shuffle(dense)],['broad-disjoint',shuffle(broad)],['duplicates',shuffle(duplicates)],['wide-clusters',shuffle(separated)],['nearly-sorted',almost]])scenarios.push({name:name+'-'+n,ranges});
}
const med=xs=>{const s=xs.slice().sort((a,b)=>a-b);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
export async function compare(device=null){
 const modes={baseline:implementations.Baseline,v2:implementations.Candidate,v3:V3,v4:V4},native=device!==null,results=[];
 const n=native?768:16000,warm=native?128:2000,length=4096;
 for(const c of scenarios){
  const buffer=native?device.createBuffer({size:length*4,usage}):{usage,size:length*4};
  try{
   const array=new Float32Array(length).fill(0.75),attr=new BufferAttribute(array,1);
   let calls=0,bytes=0;
   const queue={writeBuffer(target,offset,src,start=0,count=src.length-start){calls++;bytes+=count*src.BYTES_PER_ELEMENT;if(native)device.queue.writeBuffer(target,offset,src,start,count);}};
   const data={buffer},backend={device:{queue},getBufferAttribute:()=>attr,get:()=>data};
   const utils=Object.fromEntries(Object.entries(modes).map(([k,Impl])=>[k,new Impl(backend)]));
   const run=async(mode,count)=>{
    calls=bytes=0;const t=performance.now();
    for(let i=0;i<count;i++){for(const r of c.ranges)attr.updateRanges.push(r);utils[mode].updateAttribute(attr);}
    const ms=performance.now()-t;check(attr.updateRanges.length===0,'range clear');
    if(native)await device.queue.onSubmittedWorkDone();
    return {ms,calls:calls/count,bytes:bytes/count};
   };
   const reference=await run('baseline',warm),expectations={baseline:reference};
   for(const mode of ['v2','v3','v4']){const r=await run(mode,warm);check(r.calls<=reference.calls&&r.bytes<=reference.bytes,c.name+' excess work');expectations[mode]=r;}
   for(const mode of Object.keys(modes))await run(mode,warm);
   const blocks=[];
   const keys=Object.keys(modes),orders=[];for(let i=0;i<4;i++){const order=keys.slice(i).concat(keys.slice(0,i));orders.push(order,order.slice().reverse());}
   for(const order of orders){const block={};for(const mode of order){const r=await run(mode,n);check(r.calls===expectations[mode].calls&&r.bytes===expectations[mode].bytes,c.name+' nondeterministic');block[mode]=r;}blocks.push(block);}
   const summary=Object.fromEntries(Object.keys(modes).map(mode=>[mode,{ms:med(blocks.map(b=>b[mode].ms)),calls:expectations[mode].calls,bytes:expectations[mode].bytes}]));
   results.push({name:c.name,summary,blocks});
  }finally{if(native)buffer.destroy();}
 }
 return {native,updatesPerBlock:n,scenarios:results};
}
