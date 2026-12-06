import * as THREE from 'three/webgpu';
import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { BatchedMesh as Baseline } from '../../src/objects/BatchedMesh.lab007-baseline.js';
const p=new URLSearchParams(location.search),kind=p.get('backend'),mode=p.get('mode'),format=p.get('format'),indexed=p.get('indexed')==='1';
const webgpu=kind==='webgpu',legacy=kind==='legacy';
const state=window.lab007Formats={ready:false,error:null,kind,mode,format,indexed,adapter:null,errors:[],lost:[],phases:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');}
async function run(){
 const renderer=legacy?new WebGLRenderer({antialias:false}):new THREE.WebGPURenderer({antialias:false,forceWebGL:!webgpu});
 if(!legacy)await renderer.init();
 const backend=legacy?null:renderer.backend,device=webgpu?backend.device:null,gl=webgpu?null:legacy?renderer.getContext():backend.gl;
 check(legacy|| (webgpu?backend.isWebGPUBackend:backend.isWebGLBackend),'Wrong backend');
 if(webgpu){
  state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
  device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));device.lost.then(e=>state.lost.push(e.reason));
 }else{
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  state.adapter={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION)};
 }
 const formats={f32x3:[Float32Array,3,1,false],u8x3:[Uint8Array,3,255,true],u16x3:[Uint16Array,3,65535,true],u8x4:[Uint8Array,4,255,true]};
 check(formats[format]&&['baseline','candidate'].includes(mode),'invalid parameters');
 const [ArrayType,itemSize,max,normalized]=formats[format],n=16,size=128;
 const palette=[[1,.25,.1],[.1,1,.25],[.25,.1,1],[1,.8,.2]];
 const geometries=palette.map(rgb=>{
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-.38,-.38,0,.38,-.38,0,0,.38,0]),3));
  const color=new ArrayType(3*itemSize);
  for(let i=0;i<3;i++){for(let j=0;j<3;j++)color[i*itemSize+j]=normalized?Math.round(rgb[j]*max):rgb[j];if(itemSize===4)color[i*itemSize+3]=max;}
  g.setAttribute('color',new THREE.BufferAttribute(color,itemSize,normalized));
  if(indexed)g.setIndex([0,1,2]);return g;
 });
 const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
 const Impl=mode==='baseline'?Baseline:THREE.BatchedMesh;
 const mesh=new Impl(n*2,n*2*5,indexed?n*2*5:0,material);
 mesh.frustumCulled=false;mesh.perObjectFrustumCulled=false;mesh.sortObjects=false;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);scene.add(mesh);
 const camera=new THREE.OrthographicCamera(-2,2,2,-2,.1,10);camera.position.z=3;
 renderer.setSize(size,size,false);
 const target=legacy?new WebGLRenderTarget(size,size):new THREE.RenderTarget(size,size,{depthBuffer:true});
 renderer.setRenderTarget(target);
 const at=i=>new THREE.Matrix4().makeTranslation(i%4-1.5,Math.floor(i/4)-1.5,0);
 const ids=Array.from({length:n},(_,i)=>mesh.addGeometry(geometries[i%4],5,indexed?5:-1));
 ids.forEach((id,i)=>mesh.setMatrixAt(mesh.addInstance(id),at(i)));
 const attrs=()=>[...Object.entries(mesh.geometry.attributes),['index',mesh.geometry.index]].filter(([,a])=>a!==null);
 const arrays=new Map(attrs().map(([name,a])=>[a.array,name])),buffers=new Map();
 let active=null;
 const receiver=webgpu?device.queue:gl,method=webgpu?'writeBuffer':'bufferSubData',original=receiver[method],originalData=gl?.bufferData;
 if(gl)gl.bufferData=function(...args){
  const result=originalData.apply(this,args),name=arrays.get(args[1]);
  if(name!==undefined){
   const binding=args[0]===gl.ARRAY_BUFFER?gl.ARRAY_BUFFER_BINDING:args[0]===gl.ELEMENT_ARRAY_BUFFER?gl.ELEMENT_ARRAY_BUFFER_BINDING:null;
   if(binding!==null)buffers.set(name,gl.getParameter(binding));
  }
  return result;
 };
 receiver[method]=function(...args){
  const [,offset,array,start=0,count]=args;
  const name=webgpu?[...buffers].find(([,b])=>b===args[0])?.[0]:arrays.get(array);
  if(active&&name!==undefined){const length=ArrayBuffer.isView(array)?(count??array.length-start)*array.BYTES_PER_ELEMENT:(count??array.byteLength-start);active[name].push({offset,bytes:length});}
  return original.apply(this,args);
 };
 const sync=async()=>{if(webgpu)await device.queue.onSubmittedWorkDone();else{gl.finish();const e=gl.getError();if(e!==gl.NO_ERROR)state.errors.push(e);}};
 const render=async()=>{renderer.render(scene,camera);await sync();};
 async function witness(){
  let bytes;
  if(legacy){bytes=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,bytes);}
  else{const raw=await renderer.readRenderTargetPixelsAsync(target,0,0,size,size);bytes=new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);}
  let nonblack=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]||bytes[i+1]||bytes[i+2])nonblack++;
  return {hash:await hash(bytes),nonblack};
 }
 async function readBuffers(){
  const out={};
  for(const [name,a] of attrs()){
   const buffer=buffers.get(name);check(buffer,'missing '+name);
   let bytes;
   if(webgpu){
    check(backend.get(a).buffer===buffer,'recreated '+name);
    const staging=device.createBuffer({size:buffer.size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    try{
     const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(buffer,0,staging,0,buffer.size);device.queue.submit([encoder.finish()]);
     await staging.mapAsync(GPUMapMode.READ);bytes=new Uint8Array(staging.getMappedRange()).slice();staging.unmap();
    }finally{staging.destroy();}
   }else{
    if(!legacy)check(backend.get(a).bufferGPU===buffer,'recreated '+name);
    const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
    gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);
    try{const length=gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_SIZE);bytes=new Uint8Array(length);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,bytes);}
    finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}
   }
   out[name]={hash:await hash(bytes),size:bytes.length};
  }
  await sync();return out;
 }
 async function phase(name,mutate){
  mutate();
  const pending=Object.fromEntries(attrs().map(([name,a])=>[name,a.updateRanges.map(r=>({...r}))]));
  active=Object.fromEntries(attrs().map(([name])=>[name,[]]));
  await render();
  const writes=active;active=null;
  for(const [name,a] of attrs())check(a.updateRanges.length===0,'uncleared '+name);
  const image=await witness(),gpu=await readBuffers();
  check(image.nonblack>0,'empty frame '+name);
  state.phases.push({name,pending,writes,image,gpu});
 }
 try{
  await render();await render();
  for(const [name,a] of attrs()){
   if(webgpu)buffers.set(name,backend.get(a).buffer);
   else if(!legacy)buffers.set(name,backend.get(a).bufferGPU);
   check(buffers.get(name),'missing initial '+name);a.clearUpdateRanges();
  }
  state.initial={image:await witness(),gpu:await readBuffers()};check(state.initial.image.nonblack>0,'empty initial frame');
  await phase('no-op',()=>mesh.optimize());
  await phase('pending-first-hole',()=>{mesh.setGeometryAt(ids[2],geometries[3]);mesh.setGeometryAt(ids[1],geometries[2]);mesh.deleteGeometry(ids[0]);mesh.optimize();});
  await phase('two-compactions',()=>{mesh.deleteGeometry(ids[3]);mesh.optimize();mesh.deleteGeometry(ids[5]);mesh.optimize();});
  await phase('append',()=>{const id=mesh.addGeometry(geometries[1],5,indexed?5:-1);mesh.setMatrixAt(mesh.addInstance(id),at(0));});
  await phase('unchanged',()=>{});
 }finally{
  receiver[method]=original;if(gl)gl.bufferData=originalData;
  renderer.setRenderTarget(null);target.dispose();mesh.dispose();material.dispose();geometries.forEach(g=>g.dispose());await renderer.dispose();
 }
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
