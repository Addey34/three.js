import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { BatchedMesh as Baseline } from '../../src/objects/BatchedMesh.lab007-baseline.js';
const p=new URLSearchParams(location.search),n=Number(p.get('n')),repeat=Number(p.get('repeat')),mode=p.get('mode');
const kind=p.get('backend'),webgpu=kind==='webgpu',legacy=kind==='legacy';
const state=window.lab007BatchedPerf={ready:false,error:null,n,repeat,mode,kind,adapter:null,errors:[],lost:[],cases:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 check(['baseline','candidate'].includes(mode)&&['webgpu','webgl','legacy'].includes(kind),'Unknown mode/backend');
 const Impl=mode==='baseline'?Baseline:THREE.BatchedMesh;
 const renderer=legacy?new WebGLRenderer({antialias:false}):new THREE.WebGPURenderer({antialias:false,forceWebGL:!webgpu});
 if(!legacy)await renderer.init();
 const backend=legacy?null:renderer.backend,device=webgpu?backend.device:null,gl=webgpu?null:legacy?renderer.getContext():backend.gl;
 check(legacy||(webgpu?backend.isWebGPUBackend:backend.isWebGLBackend),'Wrong backend');
 if(webgpu){
  state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
  device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));device.lost.then(info=>state.lost.push(info.reason));
 }else{
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  state.adapter={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION),unmasked:!!ext};
 }
 if(p.get('hardware')==='1'){
  if(webgpu)check(state.adapter.isFallbackAdapter===false&&state.adapter.vendor&&state.adapter.architecture,'Physical WebGPU adapter required');
  else check(state.adapter.unmasked,'Unmasked WebGL renderer required');
  check(!/swiftshader|llvmpipe|software|warp|basic render/i.test(JSON.stringify(state.adapter)),'Software adapter rejected');
  check(JSON.stringify(state.adapter).toLowerCase().includes(p.get('vendor').toLowerCase()),'Unexpected GPU vendor');
 }
 const size=256,side=Math.ceil(Math.sqrt(n)),g=new THREE.BoxGeometry(.78,.78,.12),other=new THREE.BoxGeometry(.48,.55,.12);
 const map=legacy?new THREE.DataTexture(new Uint8Array([255,255,255,255,180,180,180,255,180,180,180,255,255,255,255,255]),2,2):null;
 if(map)map.needsUpdate=true;
 const material=legacy?new THREE.MeshStandardMaterial({map,roughness:1}):new THREE.MeshBasicNodeMaterial();
 if(!legacy)material.colorNode=vec3(attribute('uv','vec2').mul(.5).add(.25),attribute('normal','vec3').z.mul(.25).add(.5));
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 if(legacy){scene.add(new THREE.AmbientLight(0xffffff,1));const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(1,2,3);scene.add(light);}
 const camera=new THREE.OrthographicCamera(-side/2,side/2,side/2,-side/2,.1,100);camera.position.z=10;
 renderer.setSize(size,size,false);const target=legacy?new WebGLRenderTarget(size,size):new THREE.RenderTarget(size,size,{depthBuffer:true});renderer.setRenderTarget(target);
 const matrix=new THREE.Matrix4(),at=(i,dx=0)=>matrix.makeTranslation(i%side-(side-1)/2+dx,Math.floor(i/side)-(side-1)/2,0);
 const sync=async()=>{if(webgpu)await device.queue.onSubmittedWorkDone();else gl.finish();};
 const render=async()=>{renderer.render(scene,camera);await sync();};
 async function make(){
  const mesh=new Impl(n*2,n*2*g.attributes.position.count,n*2*g.index.count,material);
  mesh.frustumCulled=false;mesh.perObjectFrustumCulled=false;mesh.sortObjects=false;scene.add(mesh);
  const ids=Array.from({length:n},()=>mesh.addGeometry(g)),instances=ids.map((id,i)=>{const j=mesh.addInstance(id);mesh.setMatrixAt(j,at(i));return j;});
  await render();await render();
  for(const a of [...Object.values(mesh.geometry.attributes),mesh.geometry.index])a.clearUpdateRanges();
  return {mesh,ids,instances};
 }
 async function drop(f){scene.remove(f.mesh);f.mesh.dispose();await sync();}
 async function witness(){
  let bytes;
  if(legacy){bytes=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,bytes);}
  else{const raw=await renderer.readRenderTargetPixelsAsync(target,0,0,size,size);bytes=new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
  let nonblack=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]||bytes[i+1]||bytes[i+2])nonblack++;
  check(nonblack>0,'empty frame');return {hash,nonblack};
 }
 const cases=['matrix-only','compact-noop','compact-first','compact-many','compact-pending'];
 for(const name of cases){
  let f=null;const samples=[],reset=['compact-first','compact-many','compact-pending'].includes(name);
  function mutate(f,i){
   const {mesh,ids,instances}=f,geom=i%2===0?other:g;
   if(name==='matrix-only'){for(let j=0;j<n;j++)mesh.setMatrixAt(instances[j],at(j,i%2===0?.04:0));}
   else if(name==='compact-noop'){mesh.optimize();}
   else if(name==='compact-first'){mesh.deleteGeometry(ids[0]);mesh.optimize();}
   else if(name==='compact-many'){for(let j=0;j<n;j+=4)mesh.deleteGeometry(ids[j]);mesh.optimize();}
   else if(name==='compact-pending'){mesh.setGeometryAt(ids[2],other);mesh.setGeometryAt(ids[1],other);mesh.deleteGeometry(ids[0]);mesh.optimize();}
  }
  try{
   if(!reset)f=await make();
   for(let i=0;i<16;i++){
    if(reset)f=await make();
    await sync();
    const t0=performance.now();mutate(f,i);const t1=performance.now();
    renderer.render(scene,camera);const t2=performance.now();
    await sync();const t3=performance.now();
    if(gl){const e=gl.getError();if(e!==gl.NO_ERROR)state.errors.push(e);}
    // Assert after timing, with no wrappers around GPUQueue or renderer.
    for(const a of [...Object.values(f.mesh.geometry.attributes),f.mesh.geometry.index])check(a.updateRanges.length===0,'pending range '+name);
    if(i>=4)samples.push({mutationMs:t1-t0,submissionMs:t2-t1,totalSubmissionMs:t2-t0,completionWallMs:t3-t0});
    if(i===15)state.cases.push({name,samples,witness:await witness()});
    if(reset){await drop(f);f=null;}
   }
  }finally{if(f)await drop(f);}
 }
 renderer.setRenderTarget(null);target.dispose();g.dispose();other.dispose();material.dispose();if(map)map.dispose();await renderer.dispose();
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
