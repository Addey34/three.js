import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { BatchedMesh } from '../../src/objects/BatchedMesh.js';
import { BatchedMesh as Baseline } from '../../src/objects/BatchedMesh.lab007-baseline.js';
import { BoxGeometry } from '../../src/geometries/BoxGeometry.js';
import { MeshBasicMaterial } from '../../src/materials/MeshBasicMaterial.js';
import { BufferAttribute } from '../../src/core/BufferAttribute.js';
import { Matrix4 } from '../../src/math/Matrix4.js';

const results=[];
function attrs(mesh){return [...Object.entries(mesh.geometry.attributes),['index',mesh.geometry.index]].filter(([,a])=>a!==null);}
function ranges(a){return a.updateRanges.map(r=>({...r}));}
function union(rs){
 const sorted=rs.filter(r=>r.count>0).map(r=>[r.start,r.start+r.count]).sort((a,b)=>a[0]-b[0]),out=[];
 for(const r of sorted){const last=out.at(-1);if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else out.push(r);}
 return out;
}
function make(Impl,n,indexed,slack,custom){
 const source=new BoxGeometry(1,1,1),base=indexed?source:source.toNonIndexed();
 if(custom)base.setAttribute('marker',new BufferAttribute(new Uint16Array(base.attributes.position.count*2).fill(321),2,true));
 const material=new MeshBasicMaterial(),v=base.attributes.position.count+(slack?3:0),i=indexed?base.index.count+(slack?3:0):0;
 const mesh=new Impl(n*2,n*2*v,n*2*i,material),ids=[],instances=[];
 for(let j=0;j<n;j++){const id=mesh.addGeometry(base,v,indexed?i:-1);ids.push(id);const instance=mesh.addInstance(id);instances.push(instance);mesh.setMatrixAt(instance,new Matrix4().makeTranslation(j,0,0));}
 for(const [,a] of attrs(mesh))a.clearUpdateRanges();
 return {mesh,base,source,material,v,i,ids,instances};
}
function compare(a,b,name,meta){
 const aa=attrs(a.mesh),bb=attrs(b.mesh);assert.deepEqual(aa.map(x=>x[0]),bb.map(x=>x[0]));
 const detail=[];
 for(let j=0;j<aa.length;j++){
  const [key,x]=aa[j],[,y]=bb[j],ar=ranges(x),br=ranges(y);
  assert.deepEqual(y.array,x.array,name+':'+key+' contents');
  assert.equal(y.version,x.version,name+':'+key+' version');
  assert.deepEqual(union(br),union(ar),name+':'+key+' exact component union');
  assert(br.length<=ar.length,name+':'+key+' call count');
  if(key==='index')assert.deepEqual(br,ar,name+' unchanged index path');
  if(meta.prefix){const p=meta.prefix[key];assert.deepEqual(br.slice(0,p.length),p,name+' pending prefix');}
  detail.push({key,original:ar.length,candidate:br.length,originalRanges:ar,candidateRanges:br});
 }
 assert.deepEqual(b.mesh._geometryInfo,a.mesh._geometryInfo,name+' geometry info');
 assert.deepEqual(b.mesh._instanceInfo,a.mesh._instanceInfo,name+' instance info');
 assert.equal(b.mesh._nextVertexStart,a.mesh._nextVertexStart);
 assert.equal(b.mesh._nextIndexStart,a.mesh._nextIndexStart);
 results.push({name,n:meta.n,indexed:meta.indexed,slack:meta.slack,custom:meta.custom,detail});
 return detail;
}
function scenario(n,indexed,slack,custom,name){
 const a=make(Baseline,n,indexed,slack,custom),b=make(BatchedMesh,n,indexed,slack,custom);
 const pair=[a,b],meta={n,indexed,slack,custom};
 try{
  if(name==='no-op'){for(const f of pair)f.mesh.optimize();}
  else if(name==='tail-only'){for(const f of pair){f.mesh.deleteGeometry(f.ids[n-1]);f.mesh.optimize();}}
  else if(name==='all-deleted'){for(const f of pair){for(const id of f.ids)f.mesh.deleteGeometry(id);f.mesh.optimize();}}
  else if(name==='first-hole'){for(const f of pair){f.mesh.deleteGeometry(f.ids[0]);f.mesh.optimize();}}
  else if(name==='many-holes'){for(const f of pair){for(let j=1;j<n;j+=3)f.mesh.deleteGeometry(f.ids[j]);f.mesh.optimize();}}
  else if(name==='pending-prefix'){
   for(const f of pair){f.mesh.setGeometryAt(f.ids[2],f.base);f.mesh.setGeometryAt(f.ids[1],f.base);}
   meta.prefix=Object.fromEntries(attrs(b.mesh).map(([k,x])=>[k,ranges(x)]));
   const objects=attrs(b.mesh).map(([,x])=>x.updateRanges.slice());
   for(const f of pair){f.mesh.deleteGeometry(f.ids[0]);f.mesh.optimize();}
   for(const [j,[,x]] of attrs(b.mesh).entries())for(const [k,r] of objects[j].entries())assert.equal(x.updateRanges[k],r,'pending object identity');
  }else if(name==='reuse-id'){
   for(const f of pair){f.mesh.deleteGeometry(f.ids[2]);f.mesh.optimize();for(const [,x] of attrs(f.mesh))x.clearUpdateRanges();const id=f.mesh.addGeometry(f.base,f.v,indexed?f.i:-1);assert.equal(id,f.ids[2]);f.mesh.addInstance(id);for(const [,x] of attrs(f.mesh))x.clearUpdateRanges();f.mesh.deleteGeometry(f.ids[0]);f.mesh.optimize();}
  }else if(name==='repeat-with-pending'){
   for(const f of pair){f.mesh.deleteGeometry(f.ids[0]);f.mesh.optimize();}
   compare(a,b,name+'-first',meta);
   meta.prefix=Object.fromEntries(attrs(b.mesh).map(([k,x])=>[k,ranges(x)]));
   for(const f of pair){f.mesh.deleteGeometry(f.ids[2]);f.mesh.optimize();}
  }
  const detail=compare(a,b,name,meta);
  const vertex=detail.filter(d=>d.key!=='index');
  if(['no-op','tail-only','all-deleted'].includes(name))assert(vertex.every(d=>d.candidate===0),name);
  if(['first-hole','many-holes','reuse-id'].includes(name))assert(vertex.every(d=>d.original>1&&d.candidate===1),name);
  if(name==='pending-prefix')assert(vertex.every(d=>d.candidate===3));
  if(name==='repeat-with-pending')assert(vertex.every(d=>d.candidate===2));
 }finally{for(const f of pair){f.mesh.dispose();f.material.dispose();f.base.dispose();if(f.source!==f.base)f.source.dispose();}}
}
for(const n of [16,64,256])for(const indexed of [true,false])for(const slack of [true,false])for(const custom of [true,false])for(const name of ['no-op','tail-only','all-deleted','first-hole','many-holes','pending-prefix','reuse-id','repeat-with-pending'])scenario(n,indexed,slack,custom,name);
assert.equal(results.length,216);
await mkdir('oss-lab007-results',{recursive:true});await writeFile('oss-lab007-results/producer.json',JSON.stringify(results,null,2));
console.log('OSS_LAB007_PRODUCER_PASS '+JSON.stringify({cases:results.length,examples:results.filter(x=>x.n===256&&x.indexed&&!x.slack&&!x.custom).map(x=>({name:x.name,attributes:x.detail.map(d=>({name:d.key,original:d.original,candidate:d.candidate}))}))}));
