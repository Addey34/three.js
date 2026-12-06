import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import Baseline from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js';
import Candidate from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.js';
const p=new URLSearchParams(location.search),n=Number(p.get('n')),repeat=Number(p.get('repeat')),mode=p.get('mode');
const state=window.lab006BatchedPerf={ready:false,error:null,n,repeat,mode,adapter:null,errors:[],lost:[],cases:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 if(mode==='baseline')Candidate.prototype.updateAttribute=Baseline.prototype.updateAttribute;
 else check(mode==='v3','Unknown mode');
 const renderer=new THREE.WebGPURenderer({antialias:false});await renderer.init();
 check(renderer.backend.isWebGPUBackend,'Native WebGPU required');
 const device=renderer.backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 if(p.get('hardware')==='1'){
  check(state.adapter.isFallbackAdapter===false&&state.adapter.vendor&&state.adapter.architecture,'Physical adapter required');
  check(!/swiftshader|llvmpipe|software|warp|basic render/i.test(JSON.stringify(state.adapter)),'Software adapter rejected');
  check(state.adapter.vendor.toLowerCase().includes(p.get('vendor').toLowerCase()),'Unexpected GPU vendor');
 }
 device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));device.lost.then(info=>state.lost.push(info.reason));
 const size=256,side=Math.ceil(Math.sqrt(n)),g=new THREE.BoxGeometry(.78,.78,.12),other=new THREE.BoxGeometry(.48,.55,.12);
 const material=new THREE.MeshBasicNodeMaterial();material.colorNode=vec3(attribute('uv','vec2').mul(.5).add(.25),attribute('normal','vec3').z.mul(.25).add(.5));
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const camera=new THREE.OrthographicCamera(-side/2,side/2,side/2,-side/2,.1,100);camera.position.z=10;
 renderer.setSize(size,size,false);const target=new THREE.RenderTarget(size,size,{depthBuffer:true});renderer.setRenderTarget(target);
 const matrix=new THREE.Matrix4(),at=(i,dx=0)=>matrix.makeTranslation(i%side-(side-1)/2+dx,Math.floor(i/side)-(side-1)/2,0);
 const sync=()=>device.queue.onSubmittedWorkDone();
 const render=async()=>{renderer.render(scene,camera);await sync();};
 async function make(){
  const mesh=new THREE.BatchedMesh(n*2,n*2*g.attributes.position.count,n*2*g.index.count,material);
  mesh.frustumCulled=false;mesh.perObjectFrustumCulled=false;mesh.sortObjects=false;scene.add(mesh);
  const ids=Array.from({length:n},()=>mesh.addGeometry(g)),instances=ids.map((id,i)=>{const j=mesh.addInstance(id);mesh.setMatrixAt(j,at(i));return j;});
  await render();await render();
  for(const a of [...Object.values(mesh.geometry.attributes),mesh.geometry.index])a.clearUpdateRanges();
  return {mesh,ids,instances};
 }
 async function drop(f){scene.remove(f.mesh);f.mesh.dispose();await sync();}
 async function witness(){
  const raw=await renderer.readRenderTargetPixelsAsync(target,0,0,size,size);
  const bytes=new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
  let nonblack=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]||bytes[i+1]||bytes[i+2])nonblack++;
  check(nonblack>0,'empty frame');return {hash,nonblack};
 }
 const cases=['matrix-only','ordered','reverse','sparse','shuffled','compact-first','compact-many'];
 for(const name of cases){
  let f=null;const samples=[],reset=name.startsWith('compact');
  function mutate(f,i){
   const {mesh,ids,instances}=f,geom=i%2===0?other:g;
   if(name==='matrix-only'){for(let j=0;j<n;j++)mesh.setMatrixAt(instances[j],at(j,i%2===0?.04:0));}
   else if(name==='ordered'){for(let j=0;j<n;j++)mesh.setGeometryAt(ids[j],geom);}
   else if(name==='reverse'){for(let j=n-1;j>=0;j--)mesh.setGeometryAt(ids[j],geom);}
   else if(name==='sparse'){for(let j=0;j<n;j+=4)mesh.setGeometryAt(ids[j],geom);}
   else if(name==='shuffled'){for(let j=0;j<n;j++)mesh.setGeometryAt(ids[(j*31)%n],geom);}
   else if(name==='compact-first'){mesh.deleteGeometry(ids[0]);mesh.optimize();}
   else if(name==='compact-many'){for(let j=0;j<n;j+=4)mesh.deleteGeometry(ids[j]);mesh.optimize();}
  }
  try{
   if(!reset)f=await make();
   for(let i=0;i<16;i++){
    if(reset)f=await make();
    await sync();
    const t0=performance.now();mutate(f,i);const t1=performance.now();
    renderer.render(scene,camera);const t2=performance.now();
    await sync();const t3=performance.now();
    // Assert after timing, with no wrappers around GPUQueue or renderer.
    for(const a of [...Object.values(f.mesh.geometry.attributes),f.mesh.geometry.index])check(a.updateRanges.length===0,'pending range '+name);
    if(i>=4)samples.push({mutationMs:t1-t0,submissionMs:t2-t1,totalSubmissionMs:t2-t0,completionWallMs:t3-t0});
    if(i===15)state.cases.push({name,samples,witness:await witness()});
    if(reset){await drop(f);f=null;}
   }
  }finally{if(f)await drop(f);}
 }
 renderer.setRenderTarget(null);target.dispose();g.dispose();other.dispose();material.dispose();await renderer.dispose();
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
