import * as THREE from 'three';
import { WebGPURenderer, MeshBasicNodeMaterial, RenderTarget } from 'three/webgpu';
import { attribute } from 'three/tsl';
import Baseline from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js';
import Candidate from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.js';
import V2 from '../../src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-v2.js';
const params=new URLSearchParams(location.search),mode=params.get('mode'),repeat=Number(params.get('repeat'));
const state=window.lab006Render={ready:false,error:null,mode,repeat,phases:[],gpuErrors:[],lost:[]};
const impl={baseline:Baseline,v2:V2,v3:Candidate}[mode];if(!impl)throw Error('unknown mode');
Candidate.prototype.updateAttribute=impl.prototype.updateAttribute;
async function run(){
 const N=1024,renderer=new WebGPURenderer({antialias:false});await renderer.init();
 if(!renderer.backend.isWebGPUBackend)throw Error('Native WebGPU required');
 const device=renderer.backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));device.lost.then(info=>state.lost.push(info.reason));
 renderer.setSize(128,128,false);
 const camera=new THREE.OrthographicCamera(-16,16,16,-16,.1,10);camera.position.z=2;
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const geometry=new THREE.PlaneGeometry(.5,.5),colors=new THREE.InstancedBufferAttribute(new Float32Array(N*3),3);
 for(let i=0;i<N;i++)colors.setXYZ(i,1,0,0);
 const material=new MeshBasicNodeMaterial();material.colorNode=attribute('labColor','vec3');geometry.setAttribute('labColor',colors);
 const mesh=new THREE.InstancedMesh(geometry,material,N),m=new THREE.Matrix4();
 for(let i=0;i<N;i++)mesh.setMatrixAt(i,m.makeTranslation(i%32-15.5,Math.floor(i/32)-15.5,0));
 mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=false;scene.add(mesh);
 const target=new RenderTarget(128,128,{depthBuffer:false});renderer.setRenderTarget(target);
 const render=async()=>{renderer.render(scene,camera);await device.queue.onSubmittedWorkDone();};
 const queue=device.queue,original=queue.writeBuffer;let writes=[],active=false;
 queue.writeBuffer=function(...args){if(active&&args[2]===colors.array){const start=args[3]??0,count=args[4]??colors.array.length-start;writes.push({offset:args[1],start,count,bytes:count*4});}return original.apply(this,args);};
 async function witness(){const bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');let red=0,green=0,blue=0;for(let i=0;i<bytes.length;i+=4){if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;if(bytes[i]===0&&bytes[i+1]===255&&bytes[i+2]===0)green++;if(bytes[i]===0&&bytes[i+1]===0&&bytes[i+2]===255)blue++;}return {hash,red,green,blue,bytes:bytes.length};}
 const contiguous=Array.from({length:64},(_,i)=>i),sparse=Array.from({length:64},(_,i)=>i*16),cluster=Array.from({length:64},(_,i)=>Math.floor(i/8)*128+i%8);
 const shuffled=Array.from({length:64},(_,i)=>(i*31)%64);
 const phases=[{name:'contiguous',ids:contiguous,color:[0,1,0],calls:[64,1],bytes:768},{name:'sparse',ids:sparse,color:[0,0,1],calls:[64,64],bytes:768},{name:'cluster',ids:cluster,color:[0,1,0],calls:[64,8],bytes:768},{name:'reverse',ids:contiguous.slice().reverse(),color:[0,0,1],calls:[64,1],bytes:768},{name:'duplicates',ids:[...cluster,...cluster],color:[0,1,0],calls:[128,8],bytes:768},{name:'shuffled',ids:shuffled,color:[0,0,1]},{name:'single',ids:[1000],color:[0,0,1],calls:[1,1],bytes:12},{name:'full',ids:Array.from({length:N},(_,i)=>i),color:[1,0,0],calls:[1,1],bytes:N*12},{name:'unchanged',ids:[],calls:[0,0],bytes:0}];
 try{
  for(let i=0;i<8;i++)await render();state.initial=await witness();
  for(let cycle=0;cycle<3;cycle++)for(const p of phases){
   for(const i of p.ids){colors.setXYZ(i,...p.color);if(p.name!=='full')colors.addUpdateRange(i*3,3);}
   if(p.ids.length)colors.needsUpdate=true;
   writes=[];active=true;await render();active=false;
   state.phases.push({cycle,name:p.name,writes:writes.length,totalBytes:writes.reduce((s,w)=>s+w.bytes,0),remaining:colors.updateRanges.length,witness:await witness()});
  }
 }finally{queue.writeBuffer=original;}
 renderer.setRenderTarget(null);target.dispose();mesh.dispose();geometry.dispose();material.dispose();await renderer.dispose();state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
