import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3 } from '../../src/Three.js';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/objects/InstancedMesh.js');
assert.equal(git('rev-parse','HEAD:src/objects/InstancedMesh.js'),'695ce05da54f9459b863ac6836bad08458b4b5e0');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-morph-raycast-candidate-results';
await mkdir(dir,{recursive:true});
const reports=[];
for(let repeat=0;repeat<3;repeat++)for(const mode of ['absolute','relative','absolute-multi','relative-multi','plain']){
 const geometry=new PlaneGeometry(0.5,0.5);
 const material=new MeshBasicMaterial();
 const relative=mode.startsWith('relative'),multi=mode.endsWith('multi');
 if(mode!=='plain'){
  const pos=geometry.attributes.position;
  geometry.morphAttributes.position=(multi?[1,3]:[2]).map(dx=>{
   const values=[];
   for(let i=0;i<pos.count;i++)values.push(relative?dx:pos.getX(i)+dx,relative?0:pos.getY(i),relative?0:pos.getZ(i));
   return new Float32BufferAttribute(values,3);
  });
  geometry.morphTargetsRelative=relative;
 }
 const object=new InstancedMesh(geometry,material,3);
 const control=new InstancedMesh(geometry,material,3);
 const refs=Array.from({length:3},()=>new Mesh(geometry,material));
 const r={mode,repeat,checks:[]};reports.push(r);
 try{
  for(let i=0;i<3;i++){
   const matrix=new Matrix4().makeTranslation(i*6,0,0);
   object.setMatrixAt(i,matrix);control.setMatrixAt(i,matrix);
   refs[i].position.x=i*6;refs[i].updateMatrixWorld(true);
  }
  object.updateMatrixWorld(true);control.updateMatrixWorld(true);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  object.computeBoundingBox();object.computeBoundingSphere();
  control.computeBoundingBox();control.computeBoundingSphere();
  for(let phase=0;phase<2;phase++){
   for(let i=0;i<3;i++){
    const shift=phase===0?i:2-i;
    if(mode!=='plain'){
     refs[i].morphTargetInfluences.splice(0,multi?2:1,...(multi?[shift/4,shift/4]:[shift/2]));
     object.setMorphAt(i,refs[i]);
    }
   }
   for(let i=0;i<3;i++)for(let probe=0;probe<3;probe++){
    const ray=new Raycaster(new Vector3(i*6+probe,0.07,5),new Vector3(0,0,-1));
    const hits=ray.intersectObject(object,false);
    const expectedHits=ray.intersectObject(refs[i],false);
    const ids=[...new Set(hits.map(h=>h.instanceId))];
    const expected=mode==='plain'?probe===0:probe===(phase===0?i:2-i);
    // Interleave with a second object sharing the geometry but with no morph texture.
    const controlHits=ray.intersectObject(control,false);
    const controlIds=[...new Set(controlHits.map(h=>h.instanceId))];
    const again=ray.intersectObject(object,false);
    const record={phase,instance:i,probe,expected,referenceHit:expectedHits.length>0,ids,controlIds,againIds:[...new Set(again.map(h=>h.instanceId))],actual:ids.includes(i),distances:hits.map(h=>h.distance),points:hits.map(h=>h.point.toArray())};
    r.checks.push(record);
    assert.equal(record.referenceHit,expected,'Reference mesh must match analytic oracle');
    assert.deepEqual(ids,expected?[i]:[],'Instanced ray must match deformed geometry');
    assert.deepEqual(controlIds,probe===0?[i]:[],'Untextured control must not inherit morph weights');
    assert.deepEqual(record.againIds,ids,'Interleaved raycast must retain its own weights');
    assert.equal(hits.length,expectedHits.length);
    assert(hits.every((h,j)=>h.object===object&&Math.abs(h.distance-expectedHits[j].distance)<1e-6&&h.point.distanceTo(expectedHits[j].point)<1e-6&&h.faceIndex===expectedHits[j].faceIndex),'Invalid intersection metadata');
    assert(controlHits.every(h=>h.object===control&&Math.abs(h.distance-5)<1e-6),'Invalid control metadata');
    record.mismatch=record.actual!==expected;
   }
  }
  r.passed=true;
 }catch(e){r.error=String(e.stack??e);}
 finally{object.dispose();control.dispose();geometry.dispose();material.dispose();}
}
const checks=reports.flatMap(r=>r.checks);
const summary={head:git('rev-parse','HEAD'),cases:reports.length,completed:reports.filter(r=>r.passed).length,checks:checks.length,mismatches:checks.filter(c=>c.mismatch).length,reports};
await writeFile(dir+'/result.json',JSON.stringify(summary,null,2));
console.log('OSS_LAB013_MORPH_RAYCAST_CANDIDATE_CAPTURED '+JSON.stringify(summary));
assert.equal(summary.cases,15);
assert.equal(summary.completed,15);
assert.equal(summary.checks,270);
assert.equal(summary.mismatches,0);
console.log('OSS_LAB013_MORPH_RAYCAST_CANDIDATE_PASS');
