import * as THREE from 'three/webgpu';
import { Fn, If, storage, struct, storageStruct, atomicAdd, atomicStore, instanceIndex, uniform, uint, float, vec3, positionLocal } from 'three/tsl';
const p=new URLSearchParams(location.search),side=Number(p.get('side')),mode=p.get('mode'),repeat=Number(p.get('repeat'));
const N=side*side;
const state=window.ossDynamic={ready:false,error:null,side,mode,repeat,phases:[],gpuErrors:[],lost:[]};
async function run(){
 if(![32,64].includes(side)||!['cpu','gpu'].includes(mode))throw Error('Invalid parameters');
 const renderer=new THREE.WebGPURenderer({antialias:false});await renderer.init();
 if(!renderer.backend.isWebGPUBackend)throw Error('Native WebGPU required');
 const device=renderer.backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));device.lost.then(info=>state.lost.push(info.reason));
 renderer.setSize(256,256,false);
 const camera=new THREE.OrthographicCamera(-side/2,side/2,side/2,-side/2,.1,10);camera.position.z=2;
 const target=new THREE.RenderTarget(256,256,{depthBuffer:false});renderer.setRenderTarget(target);
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const source=new THREE.PlaneGeometry(.5,.5),matrix=new THREE.Matrix4();
 const geometry=new THREE.InstancedBufferGeometry(),nonindexed=source.toNonIndexed();
 geometry.setAttribute('position',nonindexed.getAttribute('position').clone());geometry.instanceCount=N;
 const drawBuffer=new THREE.IndirectStorageBufferAttribute(new Uint32Array(4),4);geometry.setIndirect(drawBuffer);
 const layout=struct({vertexCount:'uint',instanceCount:{type:'uint',atomic:true},firstVertex:'uint',firstInstance:'uint'},'R06Args');
 const args=storageStruct(drawBuffer,layout),idBuffer=new THREE.StorageBufferAttribute(new Uint32Array(N),1);
 const ids=storage(idBuffer,'uint'),readIds=storage(idBuffer,'uint').toReadOnly();
 const x0=uniform(0,'uint'),x1=uniform(side,'uint'),y0=uniform(0,'uint'),y1=uniform(side,'uint');
 const offset=uniform(0);
 const reset=Fn(()=>{args.get('vertexCount').assign(uint(6));atomicStore(args.get('instanceCount'),uint(0));args.get('firstVertex').assign(uint(0));args.get('firstInstance').assign(uint(0));})().compute(1).setName('R06 reset');
 const cull=Fn(()=>{const x=instanceIndex.mod(uint(side)),y=instanceIndex.div(uint(side));If(x.greaterThanEqual(x0).and(x.lessThan(x1)).and(y.greaterThanEqual(y0)).and(y.lessThan(y1)),()=>{const slot=atomicAdd(args.get('instanceCount'),uint(1)).toVar();ids.element(slot).assign(instanceIndex);});})().compute(N).setName('R06 compact');
 const gpuMaterial=new THREE.MeshBasicNodeMaterial({color:0xff0000}),id=readIds.element(instanceIndex);
 gpuMaterial.positionNode=positionLocal.add(vec3(float(id.mod(uint(side))).sub(side/2-.5).add(offset),float(id.div(uint(side))).sub(side/2-.5),0));
 const gpuMesh=new THREE.Mesh(geometry,gpuMaterial);gpuMesh.frustumCulled=false;
 const cpuMaterial=new THREE.MeshBasicMaterial({color:0xff0000}),cpuMesh=new THREE.InstancedMesh(source,cpuMaterial,N);cpuMesh.frustumCulled=false;
 scene.add(mode==='gpu'?gpuMesh:cpuMesh);
 const half=side/2;
 const cases=[['full',0,side,0,side,0],['quarter',0,half,0,half,.25],['none',0,0,0,side,0],['corner',side-4,side,side-3,side,-.25],['other',half,side,half,side,.25],['fullAgain',0,side,0,side,0],['noneAgain',side,side,side,side,0]];
 function expected(c){const out=[];for(let y=c[3];y<c[4];y++)for(let x=c[1];x<c[2];x++)out.push(y*side+x);return out;}
 function submit(c){
   const [,l,r,b,t,dx]=c;
   if(mode==='gpu'){x0.value=l;x1.value=r;y0.value=b;y1.value=t;offset.value=dx;renderer.compute(reset);renderer.compute(cull);}
   else{
     let k=0;
     // Exhaustive CPU selection, compact visible transforms; no allocation per candidate.
     for(let i=0;i<N;i++){const x=i%side,y=Math.floor(i/side);if(x>=l&&x<r&&y>=b&&y<t)cpuMesh.setMatrixAt(k++,matrix.makeTranslation(x-side/2+.5+dx,y-side/2+.5,0));}
     cpuMesh.count=k;cpuMesh.visible=k>0;
     if(k){cpuMesh.instanceMatrix.addUpdateRange(0,k*16);cpuMesh.instanceMatrix.needsUpdate=true;}
   }
   renderer.render(scene,camera);
 }
 const sync=()=>device.queue.onSubmittedWorkDone();
 async function witness(){
   const bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,256,256));let red=0;
   for(let i=0;i<bytes.length;i+=4)if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');return {hash,red};
 }
 let readbacks=0;const originals=[renderer.getArrayBufferAsync,renderer.readRenderTargetPixelsAsync];
 renderer.getArrayBufferAsync=function(...a){readbacks++;return originals[0].apply(this,a);};
 renderer.readRenderTargetPixelsAsync=function(...a){readbacks++;return originals[1].apply(this,a);};
 try{
   for(let i=0;i<7;i++){submit(cases[i]);await sync();}
   // Repeat changing visibility in sequence, not a series of steady identical frames.
   for(let cycle=0;cycle<6;cycle++){
     for(const c of cases){
       const before=readbacks,t=performance.now();submit(c);const ms=performance.now()-t,preReadback=readbacks-before;
       await sync();
       const row={cycle,name:c[0],ms,preReadback};
       if(cycle===0||cycle===5){
         row.witness=await witness();row.expected=expected(c);
         if(mode==='gpu'){
           row.command=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(drawBuffer)));
           row.ids=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(idBuffer))).slice(0,Math.min(N,row.command[1]));
           row.cpuBackingUnchanged=drawBuffer.array.every(v=>v===0)&&idBuffer.array.every(v=>v===0);
         }else row.count=cpuMesh.count;
       }
       state.phases.push(row);
     }
   }
 }finally{renderer.getArrayBufferAsync=originals[0];renderer.readRenderTargetPixelsAsync=originals[1];}
 renderer.setRenderTarget(null);target.dispose();gpuMesh.dispose();cpuMesh.dispose();geometry.dispose();source.dispose();nonindexed.dispose();gpuMaterial.dispose();cpuMaterial.dispose();reset.dispose();cull.dispose();await renderer.dispose();
 await new Promise(resolve=>setTimeout(resolve,50));state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
