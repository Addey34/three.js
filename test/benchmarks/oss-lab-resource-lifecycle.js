import { WebGPURenderer, Scene, OrthographicCamera, Mesh, PlaneGeometry, MeshBasicMaterial, DataTexture, RenderTarget } from 'three/webgpu';
const mode=new URLSearchParams(location.search).get('backend');
const state=window.ossLifecycle={ready:false,error:null,backend:mode,adapter:null,cycles:[],gpuErrors:[],lost:[]};
async function run(){
 const renderer=new WebGPURenderer({forceWebGL:mode==='webgl',antialias:false});
 await renderer.init();
 if(mode==='webgpu'?!renderer.backend.isWebGPUBackend:!renderer.backend.isWebGLBackend)throw Error('Incorrect backend');
 renderer.setSize(16,16,false);
 const device=mode==='webgpu'?renderer.backend.device:null;
 const gl=mode==='webgl'?renderer.backend.gl:null;
 if(device){
   state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   device.addEventListener('uncapturederror',e=>state.gpuErrors.push(String(e.error.message)));
   device.lost.then(info=>state.lost.push(info.reason));
 }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   state.adapter={renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),version:gl.getParameter(gl.VERSION)};
 }
 const scene=new Scene(),camera=new OrthographicCamera(-1,1,1,-1,.1,10);
 camera.position.z=2;
 const target=new RenderTarget(16,16,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const snap=()=>({memory:{...renderer.info.memory},resources:renderer.info.resources.size,pipelines:renderer._pipelines.caches.size,renderObjects:renderer._objects._renderObjects.size});
 const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
 const draw=async()=>{renderer.render(scene,camera);await sync();};
 const read=async(x,y)=>Array.from(await renderer.readRenderTargetPixelsAsync(target,x,y,1,1)).slice(0,4);
 const tracked=x=>renderer.info.memoryMap.has(x);
 await draw();
 state.initial=snap();
 for(let i=0;i<8;i++){
   const texture=new DataTexture(new Uint8Array(Array.from({length:16},()=>[255,0,0,255]).flat()),4,4);
   texture.name='labTexture'+i;
   texture.needsUpdate=true;
   const geometry=new PlaneGeometry(.8,1.6);
   geometry.name='labGeometry'+i;
   const material=new MeshBasicMaterial({map:texture});
   const left=new Mesh(geometry,material),right=new Mesh(geometry,material);
   left.position.x=-.5;right.position.x=.5;
   scene.add(left,right);
   const before=snap();
   await draw();
   const allocated=snap(),initialPixels=[await read(4,8),await read(12,8)];
   const ownResources={texture:tracked(texture),attributes:Object.fromEntries(Object.entries(geometry.attributes).map(([name,attribute])=>[name,tracked(attribute)])),index:tracked(geometry.index)};
   scene.remove(left);
   const removed=snap();
   left.dispose();
   await draw();
   const survivor=await read(12,8),afterOne=snap();
   const survivorResources={texture:tracked(texture),attributes:Object.fromEntries(Object.entries(geometry.attributes).map(([name,attribute])=>[name,tracked(attribute)])),index:tracked(geometry.index)};
   scene.remove(right);right.dispose();material.dispose();geometry.dispose();texture.dispose();
   await draw();
   const released=snap();
   const ownReleased=!tracked(texture)&&Object.values(geometry.attributes).every(a=>!tracked(a))&&!tracked(geometry.index);
   state.cycles.push({i,before,allocated,removed,afterOne,released,initialPixels,survivor,ownResources,survivorResources,ownReleased,glError:gl?gl.getError():0});
 }
 renderer.setRenderTarget(null);
 target.dispose();
 await sync();
 state.targetReleased=snap();
 state.beforeDispose=snap();
 await renderer.dispose();
 state.afterDispose={memory:{...renderer.info.memory},resources:renderer.info.resources.size};
 await new Promise(resolve=>setTimeout(resolve,100));
 state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
