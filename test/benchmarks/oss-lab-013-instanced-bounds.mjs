import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { Box3, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Raycaster, Vector3 } from '../../src/Three.js';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Original engine required');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-instanced-bounds-results';
await mkdir(dir,{recursive:true});
const reports=[];
const camera=new OrthographicCamera(-2,2,2,-2,0.1,10);
camera.position.z=5;
camera.updateMatrixWorld(true);
const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
const ray=new Raycaster(new Vector3(0,0,5),new Vector3(0,0,-1));
for(const mode of ['expand','shrink','zero','move'])for(let repeat=0;repeat<3;repeat++){
 const geometry=new PlaneGeometry(0.5,0.5);
 const material=new MeshBasicMaterial();
 const object=new InstancedMesh(geometry,material,4);
 const positions=mode==='move'?[20,21,22,23]:[20,21,0,1];
 const r={mode,repeat,observations:[]};reports.push(r);
 const set=(i,x)=>object.setMatrixAt(i,new Matrix4().makeTranslation(x,0,0));
 const refresh=()=>{object.computeBoundingBox();object.computeBoundingSphere();};
 const snapshot=(phase)=>{
  const box=object.boundingBox,sphere=object.boundingSphere;
  const expectedBox=new Box3();
  const vertices=[];
  const attr=geometry.attributes.position;
  for(let i=0;i<object.count;i++)for(let j=0;j<attr.count;j++){
   const v=new Vector3().fromBufferAttribute(attr,j).applyMatrix4(object.getMatrixAt(i,new Matrix4()));
   vertices.push(v);expectedBox.expandByPoint(v);
  }
  const hits=ray.intersectObject(object,false);
  const ids=[...new Set(hits.map(h=>h.instanceId))];
  const result={phase,count:object.count,visible:frustum.intersectsObject(object),ids,boxMatches:box.equals(expectedBox),sphereContains:vertices.every(v=>v.distanceTo(sphere.center)<=sphere.radius+1e-6),sphereEmpty:sphere.isEmpty(),sphere:{center:sphere.center.toArray(),radius:sphere.radius}};
  r.observations.push(result);return result;
 };
 try{
  positions.forEach((x,i)=>set(i,x));object.instanceMatrix.needsUpdate=true;
  object.updateMatrixWorld(true);
  object.count=mode==='expand'?2:mode==='zero'?0:4;
  refresh();
  const initial=snapshot('initial');
  assert(initial.boxMatches&&initial.sphereContains);
  assert.equal(initial.sphereEmpty,mode==='zero');
  if(mode==='shrink')assert.deepEqual(initial.ids,[2]);
  if(mode==='expand'||mode==='move'){assert.equal(initial.visible,false);assert.deepEqual(initial.ids,[]);}
  if(mode==='zero')assert.deepEqual(initial.ids,[]);
  if(mode==='shrink')object.count=2;
  else if(mode==='move'){set(0,0);object.instanceMatrix.needsUpdate=true;}
  else object.count=4;
  const stale=snapshot('before-recompute');
  refresh();
  const fresh=snapshot('after-recompute');
  const visible=mode!=='shrink';
  assert(fresh.boxMatches&&fresh.sphereContains&&!fresh.sphereEmpty);
  assert.equal(fresh.visible,visible);
  assert.deepEqual(fresh.ids,mode==='shrink'?[]:mode==='move'?[0]:[2]);
  // Capture stale cache behavior, without defining implicit invalidation as an API requirement.
  r.stale={visibilityChanged:stale.visible!==fresh.visible,rayChanged:JSON.stringify(stale.ids)!==JSON.stringify(fresh.ids),boxMatches:stale.boxMatches,sphereContains:stale.sphereContains};
  r.passed=true;
 }catch(e){r.error=String(e.stack??e);}
 finally{object.dispose();geometry.dispose();material.dispose();}
}
const summary={head:git('rev-parse','HEAD'),cases:reports.length,completed:reports.filter(r=>r.passed).length,observations:reports.reduce((n,r)=>n+r.observations.length,0),reports};
await writeFile(dir+'/result.json',JSON.stringify(summary,null,2));
console.log('OSS_LAB013_BOUNDS_CAPTURED '+JSON.stringify(summary));
assert.equal(summary.cases,12);
assert.equal(summary.completed,12);
assert.equal(summary.observations,36);
console.log('OSS_LAB013_BOUNDS_CAPTURE_PASS');
