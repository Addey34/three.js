import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {cases,implementations,record,unionComponents,U} from './oss-lab-006-fixtures.js';
globalThis.GPUBufferUsage=U;
const report=[];
try{
 for(const c of cases){
  if(c.shared&&typeof SharedArrayBuffer==='undefined')throw Error('SharedArrayBuffer required for recording test');
  const a=record(c,implementations.Baseline),b=record(c,implementations.Candidate);
  assert.deepEqual(b.bytes,a.bytes,c.name);assert.equal(b.error,a.error,c.name);assert.deepEqual(b.remaining,a.remaining,c.name);
  if(c.fallback)assert.deepEqual(b.trace,a.trace,c.name+' fallback');else{
   assert.equal(a.error,null,c.name);assert.equal(b.remaining.length,0,c.name);
   if(c.calls!==undefined)assert.equal(b.trace.length,c.calls,c.name);
   if(c.ranges.length){
    const union=unionComponents(c);
    const touched=new Set();
    for(const t of b.trace){
     assert.equal(t.offset,t.start*4,c.name+' offsets');
     for(let i=t.start;i<t.start+t.count;i++)touched.add(i);
    }
    assert.deepEqual([...touched].sort((a,b)=>a-b),[...union].sort((a,b)=>a-b),c.name+' exact union');
    assert(b.trace.reduce((s,t)=>s+t.bytes,0)<=a.trace.reduce((s,t)=>s+t.bytes,0),c.name+' no byte increase');
    for(let i=0;i<b.bytes.length;i++)if(!union.has(i>>2))assert.equal(b.bytes[i],165,c.name+' untouched');
   }
   assert(b.trace.length<=a.trace.length,c.name);
  }
  report.push({name:c.name,baseCalls:a.trace.length,newCalls:b.trace.length,baseBytes:a.trace.reduce((s,t)=>s+t.bytes,0),newBytes:b.trace.reduce((s,t)=>s+t.bytes,0),fallback:!!c.fallback});
 }
 assert.equal(report.length,cases.length);
 // Negative control: bridge a one-component gap and witness corruption.
 const c=cases.find(x=>x.name==='separated-by-one');const bad=record({...c,ranges:[{start:0,count:6}]},implementations.Baseline);assert.notDeepEqual(bad.bytes,record(c,implementations.Baseline).bytes);
 console.log('OSS_LAB006_RECORDING_PASS '+JSON.stringify({cases:report.length,representative:report.slice(0,26)}));
}finally{await mkdir('oss-lab006-results',{recursive:true});await writeFile('oss-lab006-results/recording.json',JSON.stringify(report,null,2));}
