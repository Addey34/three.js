import * as THREE from 'three';
import { WebGPURenderer, MeshBasicNodeMaterial, RenderTarget } from 'three/webgpu';
import { attribute } from 'three/tsl';
const p=new URLSearchParams(location.search),backend=p.get('backend'),mode=p.get('mode');
const state=window.ossUpdates={ready:false,error:null,backend,mode,phases:[],gpuErrors:[],lost:[]};
async function run(){
 const common=backend==='webgpu',N=1024;
 const renderer=common?new WebGPURenderer({antialias:false}):new THREE.WebGLRenderer({antialias:false});
 if(common)await renderer.init();
 if(common&&!renderer.backend.isWebGPUBackend)throw Error('Native WebGPU required');
 const device=common?renderer.backend.device:null,gl=common?null:renderer.getContext();
 if(device){
   state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));
   device.lost.then(info=>state.lost.push(info.reason));
 }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   state.adapter={renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),version:gl.getParameter(gl.VERSION)};
 }
 renderer.setSize(128,128,false);
 const camera=new THREE.OrthographicCamera(-16,16,16,-16,.1,10);camera.position.z=2;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const geometry=new THREE.PlaneGeometry(.5,.5);
 // Explicit instanced vertex attribute, same RGB Float32 components on both backends.
 const colors=new THREE.InstancedBufferAttribute(new Float32Array(N*3),3);
 for(let i=0;i<N;i++)colors.setXYZ(i,1,0,0);
 const material=common?new MeshBasicNodeMaterial():new THREE.MeshBasicMaterial({vertexColors:true});
 if(common)material.colorNode=attribute('labColor','vec3');
 geometry.setAttribute(common?'labColor':'color',colors);
 const mesh=new THREE.InstancedMesh(geometry,material,N),m=new THREE.Matrix4();
 for(let i=0;i<N;i++)mesh.setMatrixAt(i,m.makeTranslation(i%32-15.5,Math.floor(i/32)-15.5,0));
 mesh.instanceMatrix.needsUpdate=true;
 mesh.frustumCulled=false;scene.add(mesh);
 const target=common?new RenderTarget(128,128,{depthBuffer:false}):new THREE.WebGLRenderTarget(128,128,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
 const render=async()=>{renderer.render(scene,camera);await sync();};
 // Match writes by source-array identity, not all renderer writes. Float32 attribute has no padding.
 let writes=[],active=false;
 const host=common?device.queue:gl,key=common?'writeBuffer':'bufferSubData',original=host[key];
 host[key]=function(...args){
   if(active){
     const array=common?args[2]:args[2];
     if(array===colors.array){
       const start=args[3]??0,count=args[4]??(array.length-start);
       writes.push({offset:args[1],start,count,bytes:count*array.BYTES_PER_ELEMENT});
     }
   }
   return original.apply(this,args);
 };
 async function witness(){
   let bytes;
   if(common)bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));
   else{bytes=new Uint8Array(128*128*4);renderer.readRenderTargetPixels(target,0,0,128,128,bytes);}
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   let red=0,green=0,blue=0;
   for(let i=0;i<bytes.length;i+=4){
     if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
     if(bytes[i]===0&&bytes[i+1]===255&&bytes[i+2]===0)green++;
     if(bytes[i]===0&&bytes[i+1]===0&&bytes[i+2]===255)blue++;
   }
   return {hash,red,green,blue,bytes:bytes.length};
 }
 function mark(ids){
   if(mode==='full')return;
   if(mode==='individual'){for(const i of ids)colors.addUpdateRange(i*3,3);return;}
   if(mode!=='coalesced')throw Error('unknown mode');
   const sorted=[...new Set(ids)].sort((a,b)=>a-b);
   let first=sorted[0],last=first;
   for(const i of sorted.slice(1)){
     if(i===last+1)last=i;
     else{colors.addUpdateRange(first*3,(last-first+1)*3);first=last=i;}
   }
   if(sorted.length)colors.addUpdateRange(first*3,(last-first+1)*3);
 }
 try{
   for(let i=0;i<8;i++)await render();
   const phases=[
     ['contiguous',Array.from({length:64},(_,i)=>i),[0,1,0]],
     ['scattered',Array.from({length:64},(_,i)=>i*16),[0,0,1]],
     ['clustered',Array.from({length:64},(_,i)=>Math.floor(i/8)*128+i%8),[0,1,0]],
     ['unchanged',[],null]
   ];
   state.initial=await witness();
   for(const [name,ids,color] of phases){
     for(const i of ids)colors.setXYZ(i,...color);
     if(ids.length){mark(ids);colors.needsUpdate=true;}
     writes=[];active=true;await render();active=false;
     state.phases.push({name,dirty:ids.length,writes,totalBytes:writes.reduce((s,w)=>s+w.bytes,0),remainingRanges:colors.updateRanges.length,witness:await witness(),glError:gl?gl.getError():0});
   }
 }finally{host[key]=original;}
 renderer.setRenderTarget(null);target.dispose();mesh.dispose();geometry.dispose();material.dispose();await renderer.dispose();
 await new Promise(resolve=>setTimeout(resolve,50));state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
