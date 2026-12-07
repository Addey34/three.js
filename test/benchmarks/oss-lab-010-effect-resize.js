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
 let peer=null;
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
  {
   const expression=scenePass.mul(.5);
   const owner=mode==='explicit'?convertToTexture(expression):null;
   const unused=factory(owner??expression);
   const rt=unused.textureNode.renderTarget;
   let events=0;
   rt.addEventListener('dispose',()=>events++);
   const before=counts();
   unused.dispose();
   const after=counts();
   s.unrendered={before,after,events};
   if(owner)owner.dispose();else if(events===0)unused.textureNode.dispose();
  }
  for(let i=0;i<3;i++){
   s.phase='create-'+i;
   s.currentPhases=[];
   const expression=scenePass.mul(.5);
   external=(mode==='explicit'||mode==='shared')?convertToTexture(expression):null;
   const input=mode==='pass'?scenePass:external??expression;
   effect=factory(input);
   const textureNode=effect.textureNode;
   check(mode==='pass'?textureNode===scenePass.getTextureNode():textureNode?.isRTTNode===true,'Unexpected conversion');
   if(external)check(textureNode===external,'Explicit texture identity changed');
   if(kind==='smaa'){
    await Promise.all([effect._areaTexture.image.decode(),effect._searchTexture.image.decode()]);
   }
   if(mode==='shared'){
    peer=factory(external);
    check(peer.textureNode===external,'Peer changed texture identity');
    if(kind==='smaa')await Promise.all([peer._areaTexture.image.decode(),peer._searchTexture.image.decode()]);
   }
   const rt=textureNode.renderTarget??scenePass.renderTarget;
   const before=counts();
   pipeline=new THREE.RenderPipeline(renderer,effect);
   renderer.setRenderTarget(target);
   let validation=null;
   if(device)device.pushErrorScope('validation');
   try{
    const phases=[];
    let priorDepth=null;
    for(const [w,h] of [[32,32],[48,24],[32,32]]){
     s.phase='resize-'+i+'-'+w+'x'+h;
     renderer.setRenderTarget(null);
     renderer.setSize(w,h,false);
     target.setSize(w,h);
     renderer.setRenderTarget(target);
     // Advance the same node-frame state as Animation, synchronously in this test.
     // A hidden or occluded browser tab can suspend requestAnimationFrame.
     s.phase='frame-'+i+'-'+w+'x'+h;
     const nodeFrame=renderer._nodes.nodeFrame;
     const previousFrame=nodeFrame.frameId;
     nodeFrame.update();
     const frameId=nodeFrame.frameId;
     check(frameId===previousFrame+1,'NodeFrame did not advance');
     s.phase='render-'+i+'-'+w+'x'+h;
     pipeline.render();
     s.phase='drain-'+i+'-'+w+'x'+h;
     if(device)await device.queue.onSubmittedWorkDone();
     s.phase='readback-'+i+'-'+w+'x'+h;
     const pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,Math.floor(w/2),Math.floor(h/2),1,1)).slice(0,4);
     const depth=renderer._textures.get(rt).depthTexture;
     check(rt.width===w&&rt.height===h,'RTT did not resize');
     check(tracked(rt.texture)&&tracked(depth),'Resized input attachments untracked');
     const priorDepthReleased=priorDepth===null||priorDepth===depth||!tracked(priorDepth);
     phases.push({w,h,pixel,rtWidth:rt.width,rtHeight:rt.height,priorDepthReleased,frameId,counts:counts()});
     priorDepth=depth;
     s.currentPhases=phases.slice();
    }
    const pixels=phases.at(-1).pixel;
    check(pixels.length===4&&pixels.some(v=>v>0),'Empty pixel');
    const color=rt.texture,depth=renderer._textures.get(rt).depthTexture;
    const colorEntry=renderer.info.memoryMap.get(color),depthEntry=renderer.info.memoryMap.get(depth);
    let targetDisposals=0;const onDispose=()=>targetDisposals++;
    rt.addEventListener('dispose',onDispose);
    const active={color:tracked(color),depth:tracked(depth)};
    check(active.color&&active.depth,'Input attachments not tracked after render');
    const rendered=counts();
    pipeline.dispose();pipeline=null;
    s.phase='dispose-'+i;effect.dispose();
    const afterEffect=counts(),remaining={color:tracked(color),depth:tracked(depth)};
    // Keep implicit allocations alive across cycles to expose a linear leak.
    const effectDisposals=targetDisposals;
    effect.dispose();effect=null;
    const afterSecondDispose=counts();
    if(mode==='implicit'&&(remaining.color||remaining.depth))retained.push(textureNode);
    let peerPixel=null,peerPreserved=null;
    if(peer){
     check(remaining.color&&remaining.depth,'Shared input freed by first consumer');
     pipeline=new THREE.RenderPipeline(renderer,peer);
     renderer.setRenderTarget(target);pipeline.render();
     if(device)await device.queue.onSubmittedWorkDone();
     peerPixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,16,16,1,1)).slice(0,4);
     pipeline.dispose();pipeline=null;peer.dispose();peer=null;
     peerPreserved=renderer.info.memoryMap.get(color)===colorEntry&&renderer.info.memoryMap.get(depth)===depthEntry&&targetDisposals===0;
    }
    if(external){external.dispose();external=null;}
    const ownerDisposals=targetDisposals;rt.removeEventListener('dispose',onDispose);
    const afterOwner=counts(),ownerRemaining={color:tracked(color),depth:tracked(depth)};
    s.cycles.push({i,before,rendered,afterEffect,afterOwner,active,remaining,ownerRemaining,pixel:pixels,depthPresent:!!depth,effectDisposals,ownerDisposals,peerPixel,peerPreserved,phases,afterSecondDispose});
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
  pipeline?.dispose();effect?.dispose();peer?.dispose();external?.dispose();
  for(const node of retained)node.dispose();
  scenePass?.dispose();renderer.setRenderTarget(null);target?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
