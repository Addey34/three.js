import * as THREE from 'three/webgpu';
import { pass, convertToTexture, float } from 'three/tsl';
import { fsr1 } from 'three/addons/tsl/display/FSR1Node.js';
import { lensflare } from 'three/addons/tsl/display/LensflareNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';

const s=window.lab010={ready:false,error:null,phase:'init',adapter:null,backend:null,cycles:[],gpuErrors:[]};
const p=new URLSearchParams(location.search);
const backend=p.get('backend'),kind=p.get('kind'),mode=p.get('mode');
const factory=node=>kind==='fsr1'?fsr1(node):kind==='lensflare'?lensflare(node,{threshold:0.01,ghostAttenuationFactor:2,downSampleRatio:2}):dof(node,float(-2),1,1,1);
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
  const geo=new THREE.PlaneGeometry(1,2);
  const mat=new THREE.MeshBasicMaterial({color:new THREE.Color().setRGB(.1,.8,.4)});
  const mesh=new THREE.Mesh(geo,mat);mesh.position.x=-.5;scene.add(mesh);
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=2;
  scenePass=pass(scene,camera);
  target=new THREE.RenderTarget(32,32,{depthBuffer:false});
  s.initial=counts();
  for(let i=0;i<3;i++){
   s.phase='create-'+i;
   const expression=scenePass.mul(.5);
   external=(mode==='explicit'||mode==='shared')?convertToTexture(expression):null;
   const input=mode==='pass'?scenePass:external??expression;
   effect=factory(input);
   const textureNode=effect.textureNode;
   check(mode==='pass'?textureNode===scenePass.getTextureNode():textureNode?.isRTTNode===true,'Unexpected conversion');
   if(external)check(textureNode===external,'Explicit texture identity changed');
   if(mode==='shared'){
    peer=factory(external);
    check(peer.textureNode===external,'Peer changed texture identity');
   }
   const rt=textureNode.renderTarget??scenePass.renderTarget;
   const before=counts();
   pipeline=new THREE.RenderPipeline(renderer,effect);
   renderer.setRenderTarget(target);
   let validation=null;
   if(device)device.pushErrorScope('validation');
   try{
    s.phase='render-'+i;renderer._nodes.nodeFrame.update();pipeline.render();
    s.phase='drain-'+i;if(device)await device.queue.onSubmittedWorkDone();
    s.phase='readback-'+i;
    const image=Array.from(await renderer.readRenderTargetPixelsAsync(target,0,0,32,32));
    check(image.length===4096,'Incomplete image');
    const pixels=image.slice(4*(16*32+16),4*(16*32+17));
    check(textureNode.value===rt.texture,'Input texture identity changed');

    const distinctRGB=new Set();
    for(let k=0;k<image.length;k+=4)distinctRGB.add(image.slice(k,k+3).join(','));
    check(distinctRGB.size>1,'Uniform output');
    const targets=kind==='fsr1'?[effect._easuRT,effect._rcasRT]:kind==='lensflare'?[effect._renderTarget]:[effect._CoCRT,effect._CoCBlurredRT,effect._blur64RT,effect._blur16NearRT,effect._blur16FarRT,effect._compositeRT];
    const intermediate=targets.flatMap(t=>t.textures);
    check(intermediate.every(tracked),'Blur passes not allocated');
    check(pixels.length===4&&pixels.slice(0,3).some(v=>v>0),'Black output');
    const color=rt.texture,depth=renderer._textures.get(rt).depthTexture;
    const colorEntry=renderer.info.memoryMap.get(color),depthEntry=renderer.info.memoryMap.get(depth);
    let targetDisposals=0;const onDispose=()=>targetDisposals++;
    rt.addEventListener('dispose',onDispose);
    const active={color:tracked(color),depth:tracked(depth)};
    s.lastAllocation={active,counts:counts(),pixel:pixels,width:rt.width,height:rt.height,textureId:color.id,depthId:depth?.id??null,centerNode:effect.centerNode?.getNodeType?'node':String(effect.centerNode)};
    check(active.color&&active.depth,'Input attachments not tracked after render');
    const rendered=counts();
    pipeline.dispose();pipeline=null;
    s.phase='dispose-'+i;effect.dispose();effect=null;
    const afterEffect=counts(),remaining={color:tracked(color),depth:tracked(depth)};
    check(intermediate.every(t=>!tracked(t)),'Internal blur texture retained');
    // Keep implicit allocations alive across cycles to expose a linear leak.
    const effectDisposals=targetDisposals;
    if(mode==='implicit'&&(remaining.color||remaining.depth))retained.push(textureNode);
    let peerPixel=null,peerImage=null,peerPreserved=null;
    if(peer){
     check(remaining.color&&remaining.depth,'Shared input freed by first consumer');
     s.phase='peer-render-'+i;
     pipeline=new THREE.RenderPipeline(renderer,peer);
     renderer.setRenderTarget(target);renderer._nodes.nodeFrame.update();pipeline.render();
     if(device)await device.queue.onSubmittedWorkDone();
     s.phase='peer-readback-'+i;
     peerImage=Array.from(await renderer.readRenderTargetPixelsAsync(target,0,0,32,32));
     peerPixel=peerImage.slice(4*(16*32+16),4*(16*32+17));
     check(peer.textureNode.value===rt.texture,'Peer input identity changed');
     pipeline.dispose();pipeline=null;peer.dispose();peer=null;
     peerPreserved=renderer.info.memoryMap.get(color)===colorEntry&&renderer.info.memoryMap.get(depth)===depthEntry&&targetDisposals===0;
    }
    if(external){external.dispose();external=null;}
    const ownerDisposals=targetDisposals;rt.removeEventListener('dispose',onDispose);
    const afterOwner=counts(),ownerRemaining={color:tracked(color),depth:tracked(depth)};
    s.cycles.push({i,before,rendered,afterEffect,afterOwner,active,remaining,ownerRemaining,pixel:pixels,depthPresent:!!depth,effectDisposals,ownerDisposals,peerPixel,peerPreserved,image,peerImage,distinctRGB:distinctRGB.size});
   }finally{if(device)validation=(await device.popErrorScope())?.message??null;}
   check(!validation,'GPU validation: '+validation);
   if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
  }
  s.beforeCleanup=counts();
  for(const node of retained)node.dispose();
  retained.length=0;
  s.afterImplicitCleanup=counts();
  scenePass.dispose();scenePass=null;geo.dispose();mat.dispose();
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
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
