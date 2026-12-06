import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { BatchedMesh } from '../../src/objects/BatchedMesh.js';
import { BoxGeometry } from '../../src/geometries/BoxGeometry.js';
import { MeshBasicMaterial } from '../../src/materials/MeshBasicMaterial.js';
import { Matrix4 } from '../../src/math/Matrix4.js';
import Baseline from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js';
import Candidate from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.js';
const U=globalThis.GPUBufferUsage={COPY_SRC:4,COPY_DST:8,INDEX:16,VERTEX:32,STORAGE:128,INDIRECT:256};
const records=[];
function attributes(mesh){return [...Object.entries(mesh.geometry.attributes),['index',mesh.geometry.index]].filter(([,a])=>a!==null);}
function check(mesh,phase,n){
 const details=[];
 for(const [name,attr] of attributes(mesh)){
  const ranges=attr.updateRanges.map(r=>({...r}));
  if(!ranges.length)continue;
  const usage=(name==='index'?U.INDEX:U.VERTEX)|U.COPY_SRC|U.COPY_DST;
  const bytes=new Uint8Array(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength);
  const size=Math.ceil(bytes.length/4)*4;
  function invoke(Impl){
   const output=new Uint8Array(size).fill(165),trace=[],buffer={usage,size};
   const a=attr.clone();a.updateRanges.push(...ranges.map(r=>({...r})));
   const data={buffer};
   const backend={getBufferAttribute:()=>a,get:()=>data,device:{queue:{writeBuffer(_buffer,offset,array,start=0,count=array.length-start){
    const len=count*array.BYTES_PER_ELEMENT;
    assert(offset%4===0&&len%4===0);
    trace.push({offset,bytes:len});
    output.set(new Uint8Array(array.buffer,array.byteOffset+start*array.BYTES_PER_ELEMENT,len),offset);
   }}}};
   new Impl(backend).updateAttribute(a);
   assert.equal(a.updateRanges.length,0);
   return {output,trace};
  }
  const a=invoke(Baseline),b=invoke(Candidate);
  assert.deepEqual(b.output,a.output,phase+':'+name);
  assert(b.trace.length<=a.trace.length);
  const sum=x=>x.trace.reduce((s,t)=>s+t.bytes,0);
  assert(sum(b)<=sum(a));
  if(name==='index')assert.deepEqual(b.trace,a.trace);
  else{
   const expected=new Uint8Array(size).fill(165);
   for(const range of ranges)expected.set(bytes.subarray(range.start*4,(range.start+range.count)*4),range.start*4);
   assert.deepEqual(b.output,expected,phase+':'+name+' union');
  }
  details.push({name,type:attr.array.constructor.name,components:attr.array.length,ranges:ranges.length,ascending:ranges.every((r,i)=>i===0||r.start>=ranges[i-1].start),originalCalls:a.trace.length,candidateCalls:b.trace.length,originalBytes:sum(a),candidateBytes:sum(b)});
 }
 records.push({n,phase,details});
 for(const [,attr] of attributes(mesh))attr.clearUpdateRanges();
}
for(const n of [64,256,1024]){
 const g=new BoxGeometry(1,1,1),other=new BoxGeometry(.8,1.1,.9),material=new MeshBasicMaterial();
 // Capacity includes replacement geometry after compaction.
 const mesh=new BatchedMesh(n*2,n*2*g.attributes.position.count,n*2*g.index.count,material);
 try{
  const ids=Array.from({length:n},()=>mesh.addGeometry(g));
  // Initial creation is a separate path and does not establish a partial-upload benefit.
  for(const [,attr] of attributes(mesh))attr.clearUpdateRanges();
  const instanceIds=ids.map(id=>mesh.addInstance(id));
  for(let i=0;i<n;i++)mesh.setMatrixAt(instanceIds[i],new Matrix4().makeTranslation(i,0,0));
  check(mesh,'matrix-only',n);
  for(let i=0;i<n;i++)mesh.setGeometryAt(ids[i],other);
  check(mesh,'ordered-replacement',n);
  for(let i=n-1;i>=0;i--)mesh.setGeometryAt(ids[i],g);
  check(mesh,'reverse-replacement',n);
  for(let i=0;i<n;i+=4)mesh.setGeometryAt(ids[i],other);
  check(mesh,'sparse-replacement',n);
  // Odd multiplier permutes these power-of-two sizes, without artificial ranges.
  for(let i=0;i<n;i++)mesh.setGeometryAt(ids[(i*31)%n],g);
  check(mesh,'shuffled-replacement',n);
  mesh.deleteGeometry(ids[0]);mesh.optimize();
  check(mesh,'compact-first-hole',n);
  for(let i=4;i<n;i+=4)mesh.deleteGeometry(ids[i]);
  mesh.optimize();check(mesh,'compact-many-holes',n);
  for(let i=0;i<n/4;i++)mesh.addGeometry(g);
  check(mesh,'append-after-compaction',n);
 }finally{mesh.dispose();g.dispose();other.dispose();material.dispose();}
}
assert.equal(records.length,24);
for(const row of records){
 const vertex=row.details.filter(x=>x.name!=='index');
 if(row.phase==='matrix-only'){assert.equal(row.details.length,0);continue;}
 assert.equal(vertex.length,3);
 if(['ordered-replacement','reverse-replacement','compact-first-hole','compact-many-holes','append-after-compaction'].includes(row.phase)){
  assert(vertex.every(x=>x.originalCalls>1&&x.candidateCalls===1),row.phase);
 }
 if(row.phase==='sparse-replacement')assert(vertex.every(x=>x.originalCalls===x.candidateCalls));
}
await mkdir('oss-lab006-producer-results',{recursive:true});
await writeFile('oss-lab006-producer-results/batched-mesh.json',JSON.stringify(records,null,2));
console.log('OSS_LAB006_REAL_PRODUCER_PASS '+JSON.stringify(records.map(({n,phase,details})=>({n,phase,original:details.filter(x=>x.name!=='index').reduce((s,x)=>s+x.originalCalls,0),candidate:details.filter(x=>x.name!=='index').reduce((s,x)=>s+x.candidateCalls,0),indexOriginal:details.find(x=>x.name==='index')?.originalCalls??0,indexCandidate:details.find(x=>x.name==='index')?.candidateCalls??0}))));
