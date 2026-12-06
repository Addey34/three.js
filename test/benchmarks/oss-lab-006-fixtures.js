import Candidate from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.js';
import Baseline from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { InterleavedBuffer } from '../../src/core/InterleavedBuffer.js';
import { InterleavedBufferAttribute } from '../../src/core/InterleavedBufferAttribute.js';
import StorageBufferAttribute from '../../src/renderers/common/StorageBufferAttribute.js';
import IndirectStorageBufferAttribute from '../../src/renderers/common/IndirectStorageBufferAttribute.js';
export const U={MAP_READ:1,COPY_SRC:4,COPY_DST:8,INDEX:16,VERTEX:32,UNIFORM:64,STORAGE:128,INDIRECT:256};
const vertex=U.VERTEX|U.COPY_DST|U.COPY_SRC;
const ranges=(...pairs)=>pairs.map(([start,count])=>({start,count}));
export const cases=[
 {name:'contiguous',ranges:Array.from({length:64},(_,i)=>({start:i*3,count:3})),calls:1},
 {name:'clustered',ranges:Array.from({length:64},(_,i)=>({start:Math.floor(i/8)*32+(i%8)*3,count:3})),calls:8},
 {name:'sparse',ranges:Array.from({length:64},(_,i)=>({start:i*4,count:1})),calls:64},
 {name:'unsorted',ranges:ranges([20,2],[5,4],[8,5],[1,1],[13,7]),calls:2},
 {name:'nested',ranges:ranges([1,20],[3,2],[3,2],[10,1]),calls:1},
 {name:'duplicate',ranges:ranges([8,3],[8,3]),calls:1},
 {name:'first-merge-after-gap',ranges:ranges([0,2],[5,2],[6,2],[12,1]),calls:3},
 {name:'separated-by-one',ranges:ranges([0,3],[4,2]),calls:2},
 {name:'single',ranges:ranges([9,7]),calls:1},
 {name:'full',ranges:[],calls:1},
 {name:'view-offset',ranges:ranges([1,2],[3,2]),offset:true,calls:1},
 {name:'uint32',ranges:ranges([4,3],[7,2]),ctor:Uint32Array,calls:1},
 {name:'int32',ranges:ranges([4,3],[7,2]),ctor:Int32Array,calls:1},
 {name:'normalized32',ranges:ranges([4,3],[7,2]),ctor:Uint32Array,normalized:true,calls:1},
 {name:'zero-count',ranges:ranges([2,0],[2,2],[4,2]),fallback:true},
 {name:'storage',ranges:ranges([2,2],[4,2]),kind:'storage',usage:vertex|U.STORAGE,fallback:true},
 {name:'indirect',ranges:ranges([2,2],[4,2]),kind:'indirect',usage:U.INDIRECT|U.STORAGE|U.COPY_DST|U.COPY_SRC,fallback:true},
 {name:'storage-usage',ranges:ranges([2,2],[4,2]),usage:vertex|U.STORAGE,fallback:true},
 {name:'index',ranges:ranges([2,2],[4,2]),usage:U.INDEX|U.COPY_DST|U.COPY_SRC,fallback:true},
 {name:'interleaved',ranges:ranges([2,2],[4,2]),kind:'interleaved',fallback:true},
 {name:'uint16',ranges:ranges([1,2],[3,3]),ctor:Uint16Array,normalized:true,fallback:true},
 {name:'padded',ranges:ranges([1,2],[3,3]),ctor:Uint16Array,normalized:true,itemSize:3,padded:true,fallback:true},
 {name:'out-of-bounds',ranges:ranges([1,2],[300,2]),fallback:true,invalid:true},
 {name:'negative',ranges:ranges([1,2],[-1,2]),fallback:true,invalid:true},
 {name:'fractional',ranges:ranges([1,2],[2.5,1]),fallback:true,invalid:true},
 {name:'shared',ranges:ranges([1,2],[3,2]),shared:true,fallback:true,recordingOnly:true}
];
let seed=12345678;
function rand(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
for(let k=0;k<200;k++){const rs=Array.from({length:2+rand(40)},()=>{const start=rand(250);return {start,count:1+rand(Math.min(20,256-start))};});cases.push({name:'random-'+k,ranges:rs,recordingOnly:k>=12});}
export function fixture(c){
 const C=c.ctor??Float32Array,n=c.padded?255:256,itemSize=c.itemSize??1;
 const bytes=(n+(c.offset?4:0))*C.BYTES_PER_ELEMENT;
 const backing=c.shared?new SharedArrayBuffer(bytes):new ArrayBuffer(bytes);
 const array=new C(backing,c.offset?4*C.BYTES_PER_ELEMENT:0,n);
 // Nontrivial bit patterns, including signed floats. Different from GPU's initial sentinel.
 for(let i=0;i<n;i++)array[i]=(i*17)%137-49;
 let attribute,bufferAttribute;
 if(c.kind==='interleaved'){bufferAttribute=new InterleavedBuffer(array,4);attribute=new InterleavedBufferAttribute(bufferAttribute,2,1);}
 else if(c.kind==='storage')attribute=bufferAttribute=new StorageBufferAttribute(array,1);
 else if(c.kind==='indirect')attribute=bufferAttribute=new IndirectStorageBufferAttribute(new Uint32Array(array),1);
 else attribute=bufferAttribute=new BufferAttribute(array,itemSize,c.normalized??false);
 for(const r of c.ranges)bufferAttribute.addUpdateRange(r.start,r.count);
 const size=c.padded?bufferAttribute.count*4*C.BYTES_PER_ELEMENT:Math.ceil(bufferAttribute.array.byteLength/4)*4;
 return {attribute,bufferAttribute,size,usage:c.usage??vertex,extra:c.padded?{_itemSize:3,_paddedItemSize:4}:{}};
}
export function runUpdate(Impl,f,buffer,queue){
 const data={buffer,...f.extra};
 const backend={device:{queue},getBufferAttribute:()=>f.bufferAttribute,get:()=>data};
 new Impl(backend).updateAttribute(f.attribute);
}
export const implementations={Baseline,Candidate};
export function record(c,Impl){
 const f=fixture(c),output=new Uint8Array(f.size).fill(165),trace=[];let error=null;
 const buffer={usage:f.usage,size:f.size};
 try{runUpdate(Impl,f,buffer,{writeBuffer(_buffer,offset,array,start=0,count=array.length-start){
  trace.push({offset,start,count,bytes:count*array.BYTES_PER_ELEMENT});
  if(!Number.isInteger(start)||!Number.isInteger(count)||!Number.isInteger(offset)||start<0||count<0||start+count>array.length||offset<0||offset+count*array.BYTES_PER_ELEMENT>output.length)throw Error('invalid range');
  output.set(new Uint8Array(array.buffer,array.byteOffset+start*array.BYTES_PER_ELEMENT,count*array.BYTES_PER_ELEMENT),offset);
 }});}catch(e){error=String(e);}
 return {bytes:Array.from(output),trace,error,remaining:f.bufferAttribute.updateRanges.map(r=>({...r}))};
}
export function unionComponents(c){const set=new Set();for(const r of c.ranges)for(let i=r.start;i<r.start+r.count;i++)set.add(i);return set;}
