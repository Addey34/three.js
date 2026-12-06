import { implementations, U } from './oss-lab-006-fixtures.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
const usage=U.VERTEX|U.COPY_SRC|U.COPY_DST;
const length=4096;
function check(ok,msg){if(!ok)throw Error(msg);}
function scramble(input){const a=input.slice();let s=987654321;for(let i=a.length-1;i>0;i--){s=(Math.imul(s,1664525)+1013904223)>>>0;const j=s%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function make(n,shape){return Array.from({length:n},(_,i)=>({start:shape==='contiguous'?i*3:shape==='clustered'?Math.floor(i/8)*32+(i%8)*3:shape==='overlap'?i:4*i,count:shape==='sparse'?1:3}));}
export const scenarios=[{name:'full',ranges:[]},{name:'single',ranges:[{start:0,count:3}]}];
for(const n of [2,8,64,256])for(const shape of ['contiguous','sparse'])scenarios.push({name:shape+'-'+n,ranges:make(n,shape)});
for(const shape of ['clustered','overlap'])scenarios.push({name:shape+'-64',ranges:make(64,shape)});
scenarios.push({name:'unsorted-contiguous-64',ranges:scramble(make(64,'contiguous'))},{name:'unsorted-sparse-64',ranges:scramble(make(64,'sparse'))});
function expected(c){if(!c.ranges.length)return {baselineCalls:1,candidateCalls:1,baselineBytes:length*4,candidateBytes:length*4};const bits=new Set();for(const r of c.ranges)for(let i=r.start;i<r.start+r.count;i++)bits.add(i);let groups=0;for(const i of bits)if(!bits.has(i-1))groups++;return {baselineCalls:c.ranges.length,candidateCalls:groups,baselineBytes:c.ranges.reduce((s,r)=>s+r.count*4,0),candidateBytes:bits.size*4};}
const med=values=>{const s=values.slice().sort((a,b)=>a-b);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
export async function measure(device=null){
 const native=device!==null,iterations=native?96:2000,warmup=native?32:1000,report={native,iterations,warmup,scenarios:[]};
 for(const c of scenarios){
  const exp=expected(c);
  const buffer=native?device.createBuffer({size:length*4,usage}):{usage,size:length*4};
  try{
   const array=new Float32Array(length);array.fill(1.25);
   const attr=new BufferAttribute(array,1);
   let calls=0,bytes=0,checksum=0;
   const queue={writeBuffer(target,offset,data,start=0,count=data.length-start){calls++;bytes+=count*data.BYTES_PER_ELEMENT;checksum=(checksum+offset+count)>>>0;if(native)device.queue.writeBuffer(target,offset,data,start,count);}};
   const data={buffer},backend={device:{queue},getBufferAttribute:()=>attr,get:()=>data};
   const a=new implementations.Baseline(backend),b=new implementations.Candidate(backend);
   async function batch(impl,n,expectedCalls,expectedBytes){
    calls=bytes=checksum=0;
    const t=performance.now();
    for(let i=0;i<n;i++){for(const r of c.ranges)attr.updateRanges.push(r);impl.updateAttribute(attr);}
    const elapsed=performance.now()-t;
    check(calls===expectedCalls*n,c.name+' call count '+calls);check(bytes===expectedBytes*n,c.name+' byte count '+bytes);check(attr.updateRanges.length===0,c.name+' clear');
    if(native)await device.queue.onSubmittedWorkDone();
    return {ms:elapsed,calls,bytes,checksum};
   }
   for(let j=0;j<2;j++){await batch(a,warmup,exp.baselineCalls,exp.baselineBytes);await batch(b,warmup,exp.candidateCalls,exp.candidateBytes);}
   const result={name:c.name,expected:exp,aa:[],ab:[]};
   for(const kind of ['aa','ab']){
    for(let j=0;j<(kind==='aa'?5:7);j++){
     const row={repeat:j};
     for(const side of (j%2?['b','a']:['a','b'])){
      const candidate=kind==='ab'&&side==='b';
      row[side]=await batch(candidate?b:a,iterations,candidate?exp.candidateCalls:exp.baselineCalls,candidate?exp.candidateBytes:exp.baselineBytes);
     }
     result[kind].push(row);
    }
   }
   result.summary=Object.fromEntries(['aa','ab'].map(kind=>{
    const am=med(result[kind].map(r=>r.a.ms)),bm=med(result[kind].map(r=>r.b.ms));return [kind,{baselineMs:am,otherMs:bm,ratio:am>0?bm/am:null,pairedRatios:result[kind].map(r=>r.a.ms>0?r.b.ms/r.a.ms:null)}];
   }));
   report.scenarios.push(result);
  }finally{if(native)buffer.destroy();}
 }
 return report;
}
