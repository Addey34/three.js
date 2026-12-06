import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { Box3 } from '../../src/math/Box3.js';
import { Vector3 } from '../../src/math/Vector3.js';
import { Frustum } from '../../src/math/Frustum.js';
import { Matrix4 } from '../../src/math/Matrix4.js';
import { OrthographicCamera } from '../../src/cameras/OrthographicCamera.js';
import { PerspectiveCamera } from '../../src/cameras/PerspectiveCamera.js';
import { WebGLCoordinateSystem, WebGPUCoordinateSystem } from '../../src/constants.js';

const size=128, leafSide=4, leaves=[];
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
 const z=((x*17+y*31)%23-11)*.4;
 const center=new Vector3(x-63.5,y-63.5,z);
 const extent=new Vector3(.3+(x%3)*.07,.3+(y%3)*.07,.25);
 leaves.push({id:y*size+x,box:new Box3(center.clone().sub(extent),center.clone().add(extent))});
}
let nodes=0;
function build(x,y,side){
 nodes++;
 const box=new Box3();
 if(side===leafSide){
   const items=[];
   for(let j=y;j<y+side;j++)for(let i=x;i<x+side;i++){const item=leaves[j*size+i];items.push(item);box.union(item.box);}
   return {box,items};
 }
 const half=side/2,children=[build(x,y,half),build(x+half,y,half),build(x,y+half,half),build(x+half,y+half,half)];
 for(const child of children)box.union(child.box);
 return {box,children};
}
const root=build(0,0,size);
function validate(node){
 if(node.items){for(const item of node.items)assert(node.box.containsBox(item.box));}
 else for(const child of node.children){assert(node.box.containsBox(child.box));validate(child);}
}
validate(root);
function flat(f){
 const ids=[];
 for(const item of leaves)if(f.intersectsBox(item.box))ids.push(item.id);
 return {ids,tests:leaves.length};
}
function hierarchy(f,node=root){
 const ids=[];let tests=0,pruned=0,leafTests=0;
 function visit(n){
   tests++;
   if(!f.intersectsBox(n.box)){pruned++;return;}
   if(n.items){for(const item of n.items){tests++;leafTests++;if(f.intersectsBox(item.box))ids.push(item.id);}}
   else for(const child of n.children)visit(child);
 }
 visit(node);
 return {ids,tests,pruned,leafTests};
}
function frustum(camera,system){
 camera.coordinateSystem=system;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
 return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),system,camera.reversedDepth);
}
const cases=[];
for(const [label,system] of [['webgl',WebGLCoordinateSystem],['webgpu',WebGPUCoordinateSystem]]){
 for(const [name,x,y,half] of [['full',0,0,80],['wide',0,0,40],['medium',-16,15,16],['zoom',25,-23,4],['edge',64,64,6],['outside',200,200,4]]){
   const c=new OrthographicCamera(-half,half,half,-half,.1,200);
   c.position.set(x,y,60);c.lookAt(x,y,0);
   cases.push({label,kind:'ortho',name,f:frustum(c,system)});
 }
 for(let i=0;i<18;i++){
   const angle=i*Math.PI*2/18,dist=12+(i%6)*12;
   const c=new PerspectiveCamera(35+(i%3)*15,1.3,.1,250);
   const target=new Vector3(Math.sin(angle)*45,Math.cos(angle)*45,0);
   c.position.copy(target).add(new Vector3(Math.cos(angle)*dist*.65,Math.sin(angle)*dist*.65,dist));
   c.lookAt(target);
   cases.push({label,kind:'perspective',name:'orbit-'+i,f:frustum(c,system)});
 }
}
const results=[];
for(const c of cases){
 const a=flat(c.f),b=hierarchy(c.f);
 assert.deepEqual([...b.ids].sort((x,y)=>x-y),a.ids,c.name+' '+c.label);
 assert.equal(new Set(b.ids).size,b.ids.length);
 if(c.name==='full')assert.equal(a.ids.length,leaves.length);
 if(c.name==='outside'){assert.equal(a.ids.length,0);assert.equal(b.tests,1);}
 results.push({coordinateSystem:c.label,kind:c.kind,name:c.name,visibleCandidates:a.ids.length,flatTests:a.tests,hierarchyTests:b.tests,pruned:b.pruned,leafTests:b.leafTests});
}
assert.equal(results.length,48);
assert(results.filter(r=>r.name==='zoom').every(r=>r.hierarchyTests<r.flatTests/10));
// Negative control: stale root bounds outside the actual scene must be rejected.
// Confirm the comparison also catches the missing candidates if invalid bounds are used.
const broken={...root,box:new Box3(new Vector3(1000,1000,1000),new Vector3(1001,1001,1001))};
assert.throws(()=>validate(broken));
const full=cases[0].f;
assert.notDeepEqual(hierarchy(full,broken).ids,flat(full).ids);
const output={objects:leaves.length,nodes,cases:results,negativeControls:2};
await mkdir('oss-hierarchy-results',{recursive:true});
await writeFile('oss-hierarchy-results/result.json',JSON.stringify(output,null,2));
console.log('OSS_HIERARCHY '+JSON.stringify(output));
