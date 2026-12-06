import * as THREE from 'three/webgpu';
import { Fn, If, storage, struct, storageStruct, atomicAdd, atomicStore, instanceIndex, uniform, uint, float, vec3, positionLocal } from 'three/tsl';
const state=window.ossIndirect={ready:false,error:null,adapter:null,cases:[],gpuErrors:[],lost:[]};
async function run(){
 const N=256,renderer=new THREE.WebGPURenderer({antialias:false});
 await renderer.init();
 if(!renderer.backend.isWebGPUBackend)throw Error('Native WebGPU required');
 const device=renderer.backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));
 device.lost.then(info=>state.lost.push(info.reason));
 renderer.setSize(128,128,false);
 const camera=new THREE.OrthographicCamera(-8,8,8,-8,.1,10);camera.position.z=2;
 const target=new THREE.RenderTarget(128,128,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const refScene=new THREE.Scene();refScene.background=new THREE.Color(0);
 const source=new THREE.PlaneGeometry(.5,.5);
 const nonindexed=source.toNonIndexed();
 const geometry=new THREE.InstancedBufferGeometry();
 geometry.setAttribute('position',nonindexed.getAttribute('position').clone());
 geometry.instanceCount=N;
 const drawBuffer=new THREE.IndirectStorageBufferAttribute(new Uint32Array(4),4);
 geometry.setIndirect(drawBuffer);
 const layout=struct({vertexCount:'uint',instanceCount:{type:'uint',atomic:true},firstVertex:'uint',firstInstance:'uint'},'LabIndirectArgs');
 const args=storageStruct(drawBuffer,layout);
 const idBuffer=new THREE.StorageBufferAttribute(new Uint32Array(N),1);
 const ids=storage(idBuffer,'uint'),readIds=storage(idBuffer,'uint').toReadOnly();
 const x0=uniform(0,'uint'),x1=uniform(16,'uint'),y0=uniform(0,'uint'),y1=uniform(16,'uint');
 const reset=Fn(()=>{
   args.get('vertexCount').assign(uint(6));
   atomicStore(args.get('instanceCount'),uint(0));
   args.get('firstVertex').assign(uint(0));
   args.get('firstInstance').assign(uint(0));
 })().compute(1).setName('Lab indirect reset');
 const cull=Fn(()=>{
   const x=instanceIndex.mod(uint(16)),y=instanceIndex.div(uint(16));
   If(x.greaterThanEqual(x0).and(x.lessThan(x1)).and(y.greaterThanEqual(y0)).and(y.lessThan(y1)),()=>{
     const slot=atomicAdd(args.get('instanceCount'),uint(1)).toVar();
     ids.element(slot).assign(instanceIndex);
   });
 })().compute(N).setName('Lab compact visible IDs');
 const material=new THREE.MeshBasicNodeMaterial({color:0xff0000});
 const id=readIds.element(instanceIndex);
 material.positionNode=positionLocal.add(vec3(float(id.mod(uint(16))).sub(7.5),float(id.div(uint(16))).sub(7.5),0));
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
 const refMaterial=new THREE.MeshBasicMaterial({color:0xff0000}),refMesh=new THREE.InstancedMesh(source,refMaterial,N);
 refMesh.frustumCulled=false;refScene.add(refMesh);
 const matrix=new THREE.Matrix4();
 const cases=[['full',0,16,0,16],['quarter',0,8,0,8],['none',0,0,0,16],['corner',12,16,13,16],['fullAgain',0,16,0,16],['noneAgain',16,16,16,16]];
 async function witness(){
   const bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));
   let red=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   return {hash,red,bytes:bytes.length};
 }
 let readbacks=0;
 const originalRead=renderer.getArrayBufferAsync,originalPixels=renderer.readRenderTargetPixelsAsync;
 renderer.getArrayBufferAsync=function(...a){readbacks++;return originalRead.apply(this,a);};
 renderer.readRenderTargetPixelsAsync=function(...a){readbacks++;return originalPixels.apply(this,a);};
 for(const [name,l,r,b,t] of cases){
   x0.value=l;x1.value=r;y0.value=b;y1.value=t;
   const before=readbacks;
   // No CPU visibility list, count update or readback between compute and indirect render.
   renderer.compute(reset);
   renderer.compute(cull);
   renderer.render(scene,camera);
   const preReadback=readbacks-before;
   await device.queue.onSubmittedWorkDone();
   const gpuImage=await witness();
   const command=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(drawBuffer)));
   const compacted=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(idBuffer)));
   // CPU reference and checks only AFTER GPU-driven rendering.
   const expected=[];
   for(let y=b;y<t;y++)for(let x=l;x<r;x++)expected.push(y*16+x);
   refMesh.count=expected.length;
   refMesh.visible=expected.length!==0;
   expected.forEach((v,i)=>refMesh.setMatrixAt(i,matrix.makeTranslation(v%16-7.5,Math.floor(v/16)-7.5,0)));
   refMesh.instanceMatrix.needsUpdate=true;
   renderer.render(refScene,camera);await device.queue.onSubmittedWorkDone();
   const cpuImage=await witness();
   state.cases.push({name,expected,command,compacted:compacted.slice(0,Math.min(command[1],N)),gpuImage,cpuImage,preReadback,cpuCommand:Array.from(drawBuffer.array),cpuIdsUnchanged:idBuffer.array.every(v=>v===0)});
 }
 renderer.getArrayBufferAsync=originalRead;renderer.readRenderTargetPixelsAsync=originalPixels;
 renderer.setRenderTarget(null);target.dispose();
 mesh.dispose();refMesh.dispose();geometry.dispose();source.dispose();nonindexed.dispose();material.dispose();refMaterial.dispose();reset.dispose();cull.dispose();
 await renderer.dispose();await new Promise(resolve=>setTimeout(resolve,50));state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
