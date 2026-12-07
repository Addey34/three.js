import * as THREE from 'three/webgpu';
import { pass, convertToTexture } from 'three/tsl';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';

const s=window.lab010={ready:false,error:null,phase:'init',adapter:null,backend:null,cycles:[],gpuErrors:[]};
const p=new URLSearchParams(location.search);
const backend=p.get('backend'),kind=p.get('kind'),mode=p.get('mode');
const factory={smaa,fxaa,gaussianBlur}[kind];
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,scenePass,target,pipeline,effect,external;
 const retained=[];
 const counts=()=>({textures:renderer.info.memory.textures,texturesSize:renderer.info.memory.texturesSize,renderTargets:renderer.info.memory.renderTargets});
 const tracked=texture=>!!texture&&renderer.info.memoryMap.has(texture);
 try{
  await renderer.init();
  s.backend=renderer.backend.isWebGPUBackend?'webgpu':'webgl';
  check(s.backend===backend,'Unexpected backend');
  renderer.setSize(32,32,false);
  if(backend==='webgpu'){
   device=renderer.backend.device;
   s.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   check(s.adapter.vendor?.toLowerCase()==='nvidia'&&s.adapter.isFallbackAdapter===false&&s.adapter.architecture,'Physical NVIDIA required');
   device.addEventListener('uncapturederror',e=>s.gpuErrors.push(e.error.message));
  }else{
   gl=renderer.backend.gl;
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
   check(/nvidia/i.test(s.adapter.renderer)&&!/swiftshader|llvmpipe|software/i.test(s.adapter.renderer),'Physical NVIDIA required');
  }
  const scene=new THREE.Scene();scene.background=new THREE.Color().setRGB(.5,.25,.125);
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=2;
  scenePass=pass(scene,camera);
  target=new THREE.RenderTarget(32,32,{depthBuffer:false});
  s.initial=counts();
  for(let i=0;i<3;i++){
   s.phase='create-'+i;
   const expression=scenePass.mul(.5);
   external=mode==='explicit'?convertToTexture(expression):null;
   const input=mode==='pass'?scenePass:external??expression;
   effect=factory(input);
   const textureNode=effect.textureNode;
   check(mode==='pass'?textureNode===scenePass.getTextureNode():textureNode?.isRTTNode===true,'Unexpected conversion');
   if(external)check(textureNode===external,'Explicit texture identity changed');
   if(kind==='smaa'){
    await Promise.all([effect._areaTexture.image.decode(),effect._searchTexture.image.decode()]);
   }
   const rt=textureNode.renderTarget??scenePass.renderTarget;
   const before=counts();
   pipeline=new THREE.RenderPipeline(renderer,effect);
   renderer.setRenderTarget(target);
   let validation=null;
   if(device)device.pushErrorScope('validation');
   try{
    s.phase='render-'+i;pipeline.render();
    s.phase='drain-'+i;if(device)await device.queue.onSubmittedWorkDone();
    s.phase='readback-'+i;
    const pixels=Array.from(await renderer.readRenderTargetPixelsAsync(target,16,16,1,1)).slice(0,4);
    check(pixels.length===4&&pixels.some(v=>v>0),'Empty pixel');
    const color=rt.texture,depth=rt.depthTexture;
    const active={color:tracked(color),depth:tracked(depth)};
    check(active.color,'Input color not tracked after render');
    const rendered=counts();
    pipeline.dispose();pipeline=null;
    s.phase='dispose-'+i;effect.dispose();effect=null;
    const afterEffect=counts(),remaining={color:tracked(color),depth:tracked(depth)};
    // Keep implicit allocations alive across cycles to expose a linear leak.
    if(mode==='implicit')retained.push(textureNode);
    if(external){external.dispose();external=null;}
    const afterOwner=counts(),ownerRemaining={color:tracked(color),depth:tracked(depth)};
    s.cycles.push({i,before,rendered,afterEffect,afterOwner,active,remaining,ownerRemaining,pixel:pixels,depthPresent:!!depth});
   }finally{if(device)validation=(await device.popErrorScope())?.message??null;}
   check(!validation,'GPU validation: '+validation);
   if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
  }
  s.beforeCleanup=counts();
  for(const node of retained)node.dispose();
  retained.length=0;
  s.afterImplicitCleanup=counts();
  scenePass.dispose();scenePass=null;
  renderer.setRenderTarget(null);target.dispose();target=null;
  s.afterOwnerCleanup=counts();
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  pipeline?.dispose();effect?.dispose();external?.dispose();
  for(const node of retained)node.dispose();
  scenePass?.dispose();renderer.setRenderTarget(null);target?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
