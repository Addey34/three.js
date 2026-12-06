import * as THREE from 'three';
import { WebGPURenderer, RenderTarget } from 'three/webgpu';
const params=new URLSearchParams(location.search);
const backend=params.get('backend'),mode=params.get('mode'),repeat=Number(params.get('repeat'));
const state=window.ossSpatial={ready:false,error:null,backend,mode,repeat,views:[],gpuErrors:[],lost:[]};
async function run(){
 const common=backend==='webgpu';
 const renderer=common?new WebGPURenderer({antialias:false}):new THREE.WebGLRenderer({antialias:false});
 if(common)await renderer.init();
 if(common&&!renderer.backend.isWebGPUBackend)throw Error('WebGPU unavailable');
 renderer.setSize(128,128,false);
 const device=common?renderer.backend.device:null,gl=common?null:renderer.getContext();
 if(device){
   state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   device.addEventListener('uncapturederror',e=>state.gpuErrors.push(String(e.error.message)));
   device.lost.then(info=>state.lost.push(info.reason));
 }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   state.adapter={renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),version:gl.getParameter(gl.VERSION)};
 }
 const scene=new THREE.Scene();
 scene.background=new THREE.Color(0);
 const geo=new THREE.PlaneGeometry(.5,.5);
 const material=new THREE.MeshBasicMaterial({color:0xff0000});
 const matrix=new THREE.Matrix4(),objects=[];
 function addBatch(points){
   const mesh=new THREE.InstancedMesh(geo,material,points.length);
   points.forEach(([x,y],i)=>mesh.setMatrixAt(i,matrix.makeTranslation(x,y,0)));
   mesh.instanceMatrix.needsUpdate=true;
   mesh.computeBoundingSphere();
   scene.add(mesh);objects.push(mesh);
 }
 const points=[];
 for(let y=0;y<32;y++)for(let x=0;x<32;x++)points.push([x-15.5,y-15.5]);
 if(mode==='individual'){
   for(const [x,y] of points){const m=new THREE.Mesh(geo,material);m.position.set(x,y,0);scene.add(m);objects.push(m);}
 }else if(mode==='global')addBatch(points);
 else if(mode==='chunks'){
   for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++){
     const tile=[];
     for(let y=0;y<8;y++)for(let x=0;x<8;x++)tile.push([tx*8+x-15.5,ty*8+y-15.5]);
     addBatch(tile);
   }
 }else throw Error('unknown mode');
 state.sceneObjects=objects.length;
 scene.updateMatrixWorld(true);
 // Identical frozen world transforms in all three representations.
 scene.matrixWorldAutoUpdate=false;
 const target=common?new RenderTarget(128,128,{depthBuffer:false}):new THREE.WebGLRenderTarget(128,128,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
 async function witness(){
   let bytes;
   if(common)bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));
   else{bytes=new Uint8Array(128*128*4);renderer.readRenderTargetPixels(target,0,0,128,128,bytes);}
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   let red=0;
   for(let i=0;i<bytes.length;i+=4)if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
   return {hash,red,bytes:bytes.length};
 }
 const views=repeat%2?['zoom','full']:['full','zoom'];
 for(const view of views){
   const half=view==='full'?16:4,offset=view==='full'?0:-12;
   const camera=new THREE.OrthographicCamera(-half,half,half,-half,.1,10);
   camera.position.set(offset,offset,2);camera.updateMatrixWorld(true);
   for(let i=0;i<15;i++){renderer.render(scene,camera);await sync();}
   const before=await witness(),samples=[],counts=[];
   for(let i=0;i<40;i++){
     renderer.info.reset();
     const t=performance.now();
     renderer.render(scene,camera);
     samples.push(performance.now()-t);
     counts.push({draws:common?renderer.info.render.drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles});
     await sync();
   }
   const after=await witness();
   state.views.push({view,before,after,samples,counts,glError:gl?gl.getError():0});
 }
 renderer.setRenderTarget(null);target.dispose();
 for(const object of objects){scene.remove(object);if(object.isInstancedMesh||common)object.dispose();}
 geo.dispose();material.dispose();
 await renderer.dispose();
 await new Promise(resolve=>setTimeout(resolve,50));
 state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
