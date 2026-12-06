import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import { BatchedMesh as Baseline } from '../../src/objects/BatchedMesh.lab007-baseline.js';

const params=new URLSearchParams(location.search),mode=params.get('mode'),n=Number(params.get('n')),repeat=Number(params.get('repeat'));
const kind=params.get('backend'),webgpu=kind==='webgpu';
const state=window.lab007Batched={ready:false,error:null,mode,kind,n,repeat,phases:[],gpuErrors:[],lost:[],adapter:null};
if(!['baseline','candidate'].includes(mode)||!['webgpu','webgl'].includes(kind))throw Error('Unknown mode/backend');
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:!webgpu});await renderer.init();
 const backend=renderer.backend,device=backend.device,gl=backend.gl;
 check(webgpu?backend.isWebGPUBackend:backend.isWebGLBackend,'Wrong backend');
 if(webgpu){
  state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
  device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));device.lost.then(info=>state.lost.push(info.reason));
 }else{
  const info=gl.getExtension('WEBGL_debug_renderer_info');
  state.adapter={renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION)};
 }
 const bufferFor=a=>webgpu?backend.get(a).buffer:backend.get(a).bufferGPU;
 const size=256,side=Math.ceil(Math.sqrt(n)),g=new THREE.BoxGeometry(.78,.78,.12),other=new THREE.BoxGeometry(.48,.55,.12);
 const material=new THREE.MeshBasicNodeMaterial();
 // Force all three ordinary vertex attributes to participate in the rendered geometry.
 material.colorNode=vec3(attribute('uv','vec2').mul(.5).add(.25),attribute('normal','vec3').z.mul(.25).add(.5));
 const Impl=mode==='baseline'?Baseline:THREE.BatchedMesh;
 const mesh=new Impl(n*2,n*2*g.attributes.position.count,n*2*g.index.count,material);
 mesh.frustumCulled=false;mesh.perObjectFrustumCulled=false;mesh.sortObjects=false;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);scene.add(mesh);
 const camera=new THREE.OrthographicCamera(-side/2,side/2,side/2,-side/2,.1,100);camera.position.z=10;
 renderer.setSize(size,size,false);
 const target=new THREE.RenderTarget(size,size,{depthBuffer:true});renderer.setRenderTarget(target);
 const matrix=new THREE.Matrix4(),at=(slot,dx=0)=>matrix.makeTranslation(slot%side-(side-1)/2+dx,Math.floor(slot/side)-(side-1)/2,0);
 const ids=Array.from({length:n},()=>mesh.addGeometry(g)),instanceIds=ids.map((id,i)=>{const instance=mesh.addInstance(id);mesh.setMatrixAt(instance,at(i));return instance;});
 const attributes=()=>[...Object.entries(mesh.geometry.attributes),['index',mesh.geometry.index]];
 const receiver=webgpu?device.queue:gl,method=webgpu?'writeBuffer':'bufferSubData',original=receiver[method];let traces=null,targets=new Map(),arrays=new Map();
 receiver[method]=function(...args){
  const [,offset,array,start=0,count]=args;
  const name=webgpu?targets.get(args[0]):arrays.get(array);
  if(traces&&name!==undefined){
   const len=ArrayBuffer.isView(array)?(count??(array.length-start))*array.BYTES_PER_ELEMENT:(count??(array.byteLength-start));
   traces[name].push({offset,bytes:len});
  }
  return original.apply(this,args);
 };
 const render=async()=>{renderer.render(scene,camera);if(webgpu)await device.queue.onSubmittedWorkDone();else{gl.finish();const e=gl.getError();if(e!==gl.NO_ERROR)state.gpuErrors.push(e);}};
 async function witness(){
  const raw=await renderer.readRenderTargetPixelsAsync(target,0,0,size,size);
  const bytes=new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
  let nonblack=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]||bytes[i+1]||bytes[i+2])nonblack++;
  return {hash,nonblack,bytes:bytes.length};
 }
 async function phase(name,mutate){
  mutate();
  const pending=Object.fromEntries(attributes().map(([name,a])=>[name,a.updateRanges.map(r=>({...r}))]));
  traces=Object.fromEntries(attributes().map(([name])=>[name,[]]));
  await render();
  const writes=Object.fromEntries(Object.entries(traces).map(([name,list])=>[name,{calls:list.length,bytes:list.reduce((s,t)=>s+t.bytes,0)}]));
  traces=null;
  const remaining=Object.fromEntries(attributes().map(([name,a])=>[name,a.updateRanges.length]));
  const image=await witness();check(image.nonblack>0,name+' empty image');
  for(const [name,a] of attributes())check(bufferFor(a)&&targets.get(bufferFor(a))===name,'geometry buffer changed: '+name);
  state.phases.push({name,pending:Object.fromEntries(Object.entries(pending).map(([k,v])=>[k,v.length])),writes,remaining,image});
 }
 try{
  for(let i=0;i<4;i++)await render();
  // Initial creation uploads complete arrays; discard initial pending range metadata
  // explicitly before measuring subsequent update operations, as in G1.
  for(const [name,a] of attributes()){
   const buffer=bufferFor(a);check(buffer,'missing active buffer '+name);
   targets.set(buffer,name);arrays.set(a.array,name);a.clearUpdateRanges();
  }
  state.initial=await witness();check(state.initial.nonblack>0,'empty initial scene');
  await phase('matrix-only',()=>{for(let i=0;i<n;i++)mesh.setMatrixAt(instanceIds[i],at(i,.04));});
  await phase('ordered-replacement',()=>{for(let i=0;i<n;i++)mesh.setGeometryAt(ids[i],other);});
  await phase('reverse-replacement',()=>{for(let i=n-1;i>=0;i--)mesh.setGeometryAt(ids[i],g);});
  await phase('sparse-replacement',()=>{for(let i=0;i<n;i+=4)mesh.setGeometryAt(ids[i],other);});
  await phase('shuffled-replacement',()=>{for(let i=0;i<n;i++)mesh.setGeometryAt(ids[(i*31)%n],g);});
  await phase('compact-first-hole',()=>{mesh.setGeometryAt(ids[2],other);mesh.setGeometryAt(ids[1],other);mesh.deleteGeometry(ids[0]);mesh.optimize();});
  await phase('compact-many-holes',()=>{for(let i=4;i<n;i+=4)mesh.deleteGeometry(ids[i]);mesh.optimize();});
  await phase('append-after-compaction',()=>{for(let i=0;i<n;i+=4){const id=mesh.addGeometry(g),instance=mesh.addInstance(id);mesh.setMatrixAt(instance,at(i,.04));}});
  state.final=await witness();
 }finally{
  receiver[method]=original;renderer.setRenderTarget(null);target.dispose();mesh.dispose();g.dispose();other.dispose();material.dispose();await renderer.dispose();
 }
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
