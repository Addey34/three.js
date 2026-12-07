import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3 } from '../../src/Three.js';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Original engine required');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-morph-raycast-baseline-results';
await mkdir(dir,{recursive:true});
const reports=[];
const weights=[0,0.5,1];
for(let repeat=0;repeat<3;repeat++)for(const mode of ['absolute','relative','plain']){
 const geometry=new PlaneGeometry(0.5,0.5);
 const material=new MeshBasicMaterial();
 if(mode!=='plain'){
  const pos=geometry.attributes.position, values=[];
  for(let i=0;i<pos.count;i++)values.push(mode==='relative'?2:pos.getX(i)+2,mode==='relative'?0:pos.getY(i),mode==='relative'?0:pos.getZ(i));
  geometry.morphAttributes.position=[new Float32BufferAttribute(values,3)];
  geometry.morphTargetsRelative=mode==='relative';
 }
 const object=new InstancedMesh(geometry,material,3);
 const refs=weights.map(()=>new Mesh(geometry,material));
 const r={mode,repeat,checks:[]};reports.push(r);
 try{
  for(let i=0;i<3;i++){
   object.setMatrixAt(i,new Matrix4().makeTranslation(i*6,0,0));
   refs[i].position.x=i*6;
   refs[i].updateMatrixWorld(true);
   if(mode!=='plain'){
    refs[i].morphTargetInfluences[0]=weights[i];
    object.setMorphAt(i,refs[i]);
   }
  }
  object.updateMatrixWorld(true);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  object.computeBoundingBox();object.computeBoundingSphere();
  for(let i=0;i<3;i++)for(let probe=0;probe<3;probe++){
   const ray=new Raycaster(new Vector3(i*6+probe,0.07,5),new Vector3(0,0,-1));
   const hits=ray.intersectObject(object,false);
   const expectedHits=ray.intersectObject(refs[i],false);
   const ids=[...new Set(hits.map(h=>h.instanceId))];
   const expected=mode==='plain'?probe===0:probe===i;
   const predicted=probe===0;
   const record={instance:i,weight:mode==='plain'?null:weights[i],probe,expected,referenceHit:expectedHits.length>0,ids,actual:ids.includes(i),distances:hits.map(h=>h.distance),points:hits.map(h=>h.point.toArray())};
   r.checks.push(record);
   assert.equal(record.referenceHit,expected,'Reference mesh must match analytic oracle');
   assert.deepEqual(ids,predicted?[i]:[],'Baseline instanced hit must match undeformed geometry');
   assert(hits.every(h=>h.object===object&&Math.abs(h.distance-5)<1e-6),'Invalid intersection metadata');
   assert(expectedHits.every(h=>Math.abs(h.distance-5)<1e-6),'Invalid reference distance');
   record.mismatch=record.actual!==expected;
  }
  assert.equal(r.checks.filter(c=>c.mismatch).length,mode==='plain'?0:4);
  r.passed=true;
 }catch(e){r.error=String(e.stack??e);}
 finally{object.dispose();geometry.dispose();material.dispose();}
}
const checks=reports.flatMap(r=>r.checks);
const summary={head:git('rev-parse','HEAD'),cases:reports.length,completed:reports.filter(r=>r.passed).length,checks:checks.length,mismatches:checks.filter(c=>c.mismatch).length,falsePositives:checks.filter(c=>c.mismatch&&c.actual).length,falseNegatives:checks.filter(c=>c.mismatch&&!c.actual).length,reports};
await writeFile(dir+'/result.json',JSON.stringify(summary,null,2));
console.log('OSS_LAB013_MORPH_RAYCAST_CAPTURED '+JSON.stringify(summary));
assert.equal(summary.cases,9);
assert.equal(summary.completed,9);
assert.equal(summary.checks,81);
assert.equal(summary.mismatches,24);
assert.equal(summary.falsePositives,12);
assert.equal(summary.falseNegatives,12);
console.log('OSS_LAB013_MORPH_RAYCAST_BASELINE_PASS');
