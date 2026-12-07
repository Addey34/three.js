import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, Color } from '../../src/Three.js';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Original engine required');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-morph-capacity-baseline-results';
await mkdir(dir,{recursive:true});
const rows=[[0.125,0.25],[0.25,0.5],[0.5,0.125],[0.75,0.125]];
const reports=[];
for(const relative of [false,true])for(const mode of ['full','warm-reduce','cold-reduce'])for(let repeat=0;repeat<3;repeat++){
 const geometry=new BufferGeometry();
 geometry.setAttribute('position',new Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
 geometry.morphAttributes.position=[
  new Float32BufferAttribute([0,0,0,1,0,0,0,2,0],3),
  new Float32BufferAttribute([0,0,0,2,0,0,0,1,0],3)
 ];
 geometry.morphTargetsRelative=relative;
 const material=new MeshBasicMaterial();
 const source=new Mesh(geometry,material),reader=new Mesh(geometry,material);
 const object=new InstancedMesh(geometry,material,4);
 const report={relative,mode,repeat,capacity:object.instanceMatrix.count,writes:[]};
 reports.push(report);
 const write=(index,phase)=>{
  source.morphTargetInfluences.splice(0,2,...rows[index]);
  let error=null,returned=false;
  try{returned=object.setMorphAt(index,source)===object;}catch(e){error={name:e.name,message:e.message};}
  reader.morphTargetInfluences.fill(-1);
  object.getMorphAt(index,reader);
  report.writes.push({index,phase,error,returned,actual:[...reader.morphTargetInfluences],expected:rows[index]});
 };
 try{
  if(mode==='cold-reduce')object.count=2;
  for(let i=0;i<2;i++)write(i,'initial');
  if(mode==='warm-reduce')object.count=2;
  report.firstHeight=object.morphTexture.image.height;
  report.firstWidth=object.morphTexture.image.width;
  report.firstLength=object.morphTexture.image.data.length;
  // Color follows allocation capacity even when initialized at a reduced count.
  object.setColorAt(0,new Color(1,0,0));
  report.colorCapacity=object.instanceColor.count;
  object.count=4;
  for(let i=2;i<4;i++)write(i,'restored');
  report.finalHeight=object.morphTexture.image.height;
  report.finalData=Array.from(object.morphTexture.image.data);
  const expected=rows.flatMap(row=>[relative?1:1-row[0]-row[1],...row]);
  const defect=mode==='cold-reduce';
  assert.equal(report.capacity,4);
  assert.equal(report.colorCapacity,4);
  assert.equal(report.firstWidth,3);
  assert.equal(report.firstHeight,defect?2:4);
  assert.equal(report.firstLength,defect?6:12);
  for(const w of report.writes){
   if(defect&&w.phase==='restored'){
    assert.equal(w.error?.name,'RangeError');
    assert.equal(w.returned,false);
    assert.deepEqual(w.actual,[undefined,undefined]);
   }else{
    assert.equal(w.error,null);
    assert.equal(w.returned,true);
    assert.deepEqual(w.actual,w.expected);
   }
  }
  assert.deepEqual(report.finalData,defect?expected.slice(0,6):expected);
  report.reproduced=defect;
  report.passed=true;
 }catch(e){report.error=String(e.stack??e);}
 finally{object.dispose();geometry.dispose();material.dispose();}
}
const summary={head:git('rev-parse','HEAD'),cases:reports.length,completed:reports.filter(r=>r.passed).length,reproductions:reports.filter(r=>r.reproduced).length,failedWrites:reports.flatMap(r=>r.writes).filter(w=>w.error).length,reports};
await writeFile(dir+'/result.json',JSON.stringify(summary,null,2));
console.log('OSS_LAB013_MORPH_CAPACITY_CAPTURED '+JSON.stringify(summary));
assert.equal(summary.cases,18);
assert.equal(summary.completed,18);
assert.equal(summary.reproductions,6);
assert.equal(summary.failedWrites,12);
console.log('OSS_LAB013_MORPH_CAPACITY_BASELINE_PASS');
