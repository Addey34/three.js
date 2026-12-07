import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { Float32BufferAttribute, InstancedMesh, Matrix4, Matrix3, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Euler, Raycaster, Vector3 } from '../../src/Three.js';

const variant=process.argv[2];
assert(['baseline','candidate'].includes(variant));
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),variant==='baseline'?'':'src/objects/InstancedMesh.js');
assert.equal(git('rev-parse','HEAD:src/objects/InstancedMesh.js'),variant==='baseline'?'3053ccff9e0187222587a34196e7853674651311':'695ce05da54f9459b863ac6836bad08458b4b5e0');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-morph-raycast-qualification-'+variant;
await mkdir(dir,{recursive:true});
const vec=(x,y,z)=>new Vector3(x,y,z);
const quat=(x,y,z)=>new Quaternion().setFromEuler(new Euler(x,y,z));
const makeGeometry=(relative,morphCount)=>{
 const g=new PlaneGeometry(0.5,0.5);
 const pos=g.attributes.position;
 if(morphCount){
  g.morphAttributes.position=[[2,0],[0,2]].slice(0,morphCount).map(([dx,dy])=>{
   const values=[];
   for(let j=0;j<pos.count;j++)values.push(relative?dx:pos.getX(j)+dx,relative?dy:pos.getY(j)+dy,relative?0:pos.getZ(j));
   return new Float32BufferAttribute(values,3);
  });
  g.morphTargetsRelative=relative;
 }
 g.computeBoundingBox();g.computeBoundingSphere();
 return g;
};
const ids=hits=>[...new Set(hits.map(h=>h.instanceId))];
const correctness=[];
for(const relative of [false,true])for(const mode of ['single','multiple'])for(let repeat=0;repeat<3;repeat++){
 const g=makeGeometry(relative,mode==='single'?1:2),m=new MeshBasicMaterial();
 const o=new InstancedMesh(g,m,3),refs=Array.from({length:3},()=>new Mesh(g,m));
 const record={relative,mode,repeat,checks:0,mismatches:0,expectedMismatches:0};correctness.push(record);
 try{
  o.position.set(3,-2,1);o.rotation.set(0.2,-0.4,0.1);o.scale.set(1.2,0.8,1.1);o.updateMatrixWorld(true);
  for(let i=0;i<3;i++){
   const matrix=new Matrix4().compose(vec(i*8,0,0),quat(0.1*i,0.15*i,0.3*i),vec(1+i*0.2,0.8+i*0.1,1));
   o.setMatrixAt(i,matrix);
   refs[i].matrixAutoUpdate=false;refs[i].matrix.multiplyMatrices(o.matrixWorld,matrix);refs[i].updateMatrixWorld(true);
  }
  o.computeBoundingSphere();o.computeBoundingBox();
  for(let phase=0;phase<3;phase++){
   o.count=phase===1?1:3;
   for(let i=0;i<3;i++){
    const weight=(phase===0?i:2-i)/2;
    const w=mode==='single'?[weight]:[weight/2,weight/2];
    refs[i].morphTargetInfluences.splice(0,w.length,...w);o.setMorphAt(i,refs[i]);
    // The full-population bounds are deliberately retained when count shrinks.
   }
   for(let i=0;i<3;i++){
    const ref=refs[i],world=ref.matrixWorld;
    const w=ref.morphTargetInfluences;
    const shift=vec(2*w[0],2*(w[1]??0),0);
    const normal=vec(0,0,1).applyMatrix3(new Matrix3().getNormalMatrix(world)).normalize();
    const points=[vec(0,0.04,0),shift.clone().add(vec(0,0.04,0)),vec(0,-1,0)];
    for(const local of points){
     const point=local.clone().applyMatrix4(world);
     const ray=new Raycaster(point.clone().addScaledVector(normal,5),normal.clone().negate(),0.1,10);
     const h=ray.intersectObject(o,false),expected=i<o.count?ray.intersectObject(ref,false):[];
     const want=expected.length?[i]:[];
     const actual=ids(h);
     const original=i<o.count&&Math.abs(local.x)<0.25&&Math.abs(local.y)<0.25?[i]:[];
     const mismatch=JSON.stringify(actual)!==JSON.stringify(want);
     const predicted=JSON.stringify(original)!==JSON.stringify(want);
     record.checks++;record.mismatches+=Number(mismatch);record.expectedMismatches+=Number(predicted);
     assert.deepEqual(actual,variant==='candidate'?want:original);
     if(variant==='candidate'){
      assert.equal(h.length,expected.length);
      assert(h.every((hit,j)=>hit.object===o&&hit.instanceId===i&&Math.abs(hit.distance-expected[j].distance)<1e-6&&hit.point.distanceTo(expected[j].point)<1e-6&&hit.faceIndex===expected[j].faceIndex));
     }
    }
   }
  }
  assert(record.expectedMismatches>0);
 }finally{o.dispose();g.dispose();m.dispose();}
}
const timings=[];
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
for(const count of [128,1024,8192])for(const morphCount of [0,1,2]){
 const g=makeGeometry(false,morphCount),m=new MeshBasicMaterial(),o=new InstancedMesh(g,m,count),ref=new Mesh(g,m);
 try{
  for(let i=0;i<count;i++){
   o.setMatrixAt(i,new Matrix4().makeTranslation(i*4,0,0));
   if(morphCount){ref.morphTargetInfluences.fill(0.25);o.setMorphAt(i,ref);}
  }
  o.updateMatrixWorld(true);o.computeBoundingSphere();
  // Same workload on both variants: rays through the original or deformed center.
  const shift=morphCount?0.5:0;
  const rays=Array.from({length:8},(_,i)=>new Raycaster(vec(Math.floor((i+1)*count/9)*4+(i%2?shift:0),i%2&&morphCount===2?shift:0.04,5),vec(0,0,-1)));
  const rounds=7,batch=Math.max(8,Math.floor(65536/count));
  const run=()=>{
   let hits=0;
   for(let i=0;i<batch;i++)hits+=rays[i%8].intersectObject(o,false).length;
   return hits;
  };
  for(let i=0;i<3;i++)run();
  const samples=[];let hitCount;
  for(let i=0;i<rounds;i++){
   const start=performance.now(),hits=run();
   samples.push((performance.now()-start)/batch);
   if(hitCount===undefined)hitCount=hits;else assert.equal(hits,hitCount);
  }
  assert(samples.every(v=>Number.isFinite(v)&&v>0));
  timings.push({count,morphCount,batch,rounds,hitCount,medianMs:median(samples),samplesMs:samples});
 }finally{o.dispose();g.dispose();m.dispose();}
}
const sum=(key)=>correctness.reduce((n,r)=>n+r[key],0);
const summary={variant,head:git('rev-parse','HEAD'),scenarios:correctness.length,checks:sum('checks'),mismatches:sum('mismatches'),expectedBaselineMismatches:sum('expectedMismatches'),correctness,timings};
await writeFile(dir+'/result.json',JSON.stringify(summary,null,2));
console.log('OSS_LAB013_RAYCAST_QUALIFICATION_CAPTURED '+JSON.stringify(summary));
assert.equal(summary.scenarios,12);
assert.equal(summary.checks,324);
assert.equal(summary.mismatches,variant==='candidate'?0:summary.expectedBaselineMismatches);
assert.equal(timings.length,9);
console.log('OSS_LAB013_RAYCAST_QUALIFICATION_PASS '+variant);
