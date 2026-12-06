import assert from 'node:assert/strict';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { implementations,U } from './oss-lab-006-fixtures.js';
globalThis.GPUBufferUsage=U;
const usage=U.VERTEX|U.COPY_SRC|U.COPY_DST;
const cases=[
 {name:'short-gpu-buffer',size:16,ranges:[{start:0,count:2},{start:2,count:4}]},
 {name:'null-after-valid',ranges:[{start:0,count:2},null,{start:2,count:2}]},
 {name:'undefined-after-valid',ranges:[{start:0,count:2},undefined,{start:2,count:2}]},
 {name:'negative-after-valid',ranges:[{start:0,count:2},{start:-1,count:1}]},
 {name:'count-overflow',ranges:[{start:0,count:2},{start:2,count:Number.MAX_SAFE_INTEGER}]},
 {name:'resizable-array',resizable:true,ranges:[{start:0,count:2},{start:2,count:2}]},
 {name:'frozen-range-objects',frozen:true,ranges:[{start:3,count:4},{start:0,count:3},{start:10,count:1}]},
 {name:'float-bit-pattern',bits:true,ranges:[{start:0,count:2},{start:2,count:2},{start:7,count:1}]},
 {name:'all-components-split',ranges:[{start:0,count:4},{start:4,count:12}]}
];
function run(c,Impl){
 const backing=c.resizable?new ArrayBuffer(64,{maxByteLength:128}):new ArrayBuffer(64);
 const arr=new Float32Array(backing);arr.fill(0.75);
 if(c.bits)new Uint32Array(backing).set([0x80000000,0x7fc01234,0x7f800000,0xff800000,0x7fa12345,0x00000001,0x7f7fffff,0x7fc0abcd]);
 const attr=new BufferAttribute(arr,1),rs=c.ranges.map(r=>r==null?r:c.frozen?Object.freeze({...r}):{...r});attr.updateRanges.push(...rs);
 const output=new Uint8Array(c.size??64).fill(165),buffer={usage,size:output.length},trace=[];
 let error=null;
 const queue={writeBuffer(_b,offset,data,start=0,count=data.length-start){trace.push([offset,start,count]);if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<0||start+count>data.length||offset+count*4>output.length)throw Error('invalid range');output.set(new Uint8Array(data.buffer,data.byteOffset+start*4,count*4),offset);}};
 const d={buffer},backend={device:{queue},get:()=>d,getBufferAttribute:()=>attr};
 try{new Impl(backend).updateAttribute(attr);}catch(e){error=e.name+': '+e.message;}
 return {output:Array.from(output),trace,error,remaining:attr.updateRanges.length,rangeObjects:rs.map(x=>x==null?x:{...x})};
}
const results=[];
for(const c of cases){const a=run(c,implementations.Baseline),b=run(c,implementations.Candidate);
 assert.deepEqual(b.output,a.output,c.name);assert.equal(b.error,a.error,c.name);assert.equal(b.remaining,a.remaining,c.name);assert.deepEqual(b.rangeObjects,a.rangeObjects,c.name);
 if(!c.frozen&&!c.bits&&c.name!=='all-components-split')assert.deepEqual(b.trace,a.trace,c.name+' fallback');
 else {assert.equal(b.error,null);assert(b.trace.length<a.trace.length);}
 results.push({name:c.name,baseCalls:a.trace.length,newCalls:b.trace.length,error:b.error,remaining:b.remaining});
}
console.log('OSS_LAB006_EDGE_PASS '+JSON.stringify(results));
