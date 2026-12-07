import * as THREE from 'three/webgpu';
import { pass, mrt, output, vec4, uniform } from 'three/tsl';

const s=window.lab011={ready:false,error:null,phase:'init',backend:null,adapter:null,cycles:[],gpuErrors:[]};
const p=new URLSearchParams(location.search),backend=p.get('backend'),mode=p.get('mode');
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,scenePass,pipeline,target,owner,geometry,material;
 const glWitnesses=[],resolveWitnesses=[];
 s.sampleWitnesses=[];
 s.lifetimes=[];s.lifetime=-1;
 const lifetimeCount=12;
 const counts=()=>({textures:renderer.info.memory.textures,texturesSize:renderer.info.memory.texturesSize,renderTargets:renderer.info.memory.renderTargets});
 const tracked=t=>!!t&&renderer.info.memoryMap.has(t);
 try{
  await renderer.init();
  s.backend=renderer.backend.isWebGPUBackend?'webgpu':'webgl';
  check(s.backend===backend,'Unexpected backend');
  renderer.setSize(16,16,false);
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
   s.sharedMSAAExtension=!!gl.getExtension('WEBGL_multisampled_render_to_texture');
   let activeResolve=null;
   const originalBlit=gl.blitFramebuffer;
   gl.blitFramebuffer=function(...args){
    if(activeResolve!==null)activeResolve.blits++;
    return originalBlit.apply(this,args);
   };
   const originalResolve=renderer.backend._resolveRenderTarget;
   renderer.backend._resolveRenderTarget=function(descriptor){
    if(!scenePass||descriptor.renderTarget!==scenePass.renderTarget)return originalResolve.call(this,descriptor);
    const witness={blits:0};
    activeResolve=witness;
    try{return originalResolve.call(this,descriptor);}finally{resolveWitnesses.push(witness);activeResolve=null;}
   };
   const original=renderer.backend._setFramebuffer;
   renderer.backend._setFramebuffer=function(descriptor){
    const result=original.call(this,descriptor);
    if(scenePass&&descriptor.renderTarget===scenePass.renderTarget)glWitnesses.push(gl.getParameter(gl.SAMPLES));
    return result;
   };
  }
  for(let lifetime=0;lifetime<lifetimeCount;lifetime++){
  s.lifetime=lifetime;s.phase='lifetime-start';
  const startCounts=counts(),cycleStart=s.cycles.length,witnessStart=s.sampleWitnesses.length;
  check(Object.values(startCounts).every(v=>v===0),'Nonzero lifetime baseline '+JSON.stringify(startCounts));
  renderer.setSize(16,16,false);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color();
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  const borrowed=mode.startsWith('borrowed');
  const useMRT=mode==='mrt';
  const samples=4;
  const sizes=mode==='resize'?[[16,16],[24,20],[12,12]]:[[16,16]];
  target=new THREE.RenderTarget(16,16,{depthBuffer:false});
  s.initial=counts();s.ownerReused=false;
  if(borrowed){
   owner=new THREE.RenderTarget(16,16,{samples,depthTexture:new THREE.DepthTexture(16,16)});
   renderer.setRenderTarget(owner);renderer.render(scene,camera);
   check(tracked(owner.depthTexture),'Borrowed depth not allocated');
  }
  const opts={samples};
  if(borrowed)opts.depthTexture=owner.depthTexture;
  scenePass=pass(scene,camera,opts);
  let colorNode;
  {
   geometry=new THREE.PlaneGeometry(2,2);
   material=new THREE.MeshBasicNodeMaterial();
   colorNode=uniform(new THREE.Color());
   material.colorNode=colorNode;
   scene.add(new THREE.Mesh(geometry,material));
   if(useMRT)scenePass.setMRT(mrt({output,extra:vec4(colorNode,1)}));
  }
  const names=(mode==='resize'||mode==='both')?['output','depth']:mode==='sample'?['output']:useMRT?['output','extra','depth']:mode.startsWith('borrowed-history')?['depth']:[];
  const pairs=names.map(name=>{
   const current=scenePass.getTextureNode(name),previous=scenePass.getPreviousTextureNode(name);
   check(current.value!==previous.value,'History alias '+name);
   if(borrowed&&name==='depth'){
    check(current.value===owner.depthTexture&&current.value.renderTarget===owner,'Borrowed original ownership');
    check(previous.value.renderTarget===scenePass.renderTarget,'History clone must belong to pass');
   }
   return {name,current,previous,textures:[current.value,previous.value]};
  });
  const unique=[...new Set([scenePass.renderTarget.texture,scenePass.renderTarget.depthTexture,...pairs.flatMap(x=>x.textures)].filter(Boolean))];
  pipeline=new THREE.RenderPipeline(renderer,scenePass.getTextureNode());
  const colors=[[1,0,0],[0,1,0],[0,0,1],[1,1,0]];
  let frame=0;
  for(const [w,h] of sizes){
   s.phase='resize-'+w+'x'+h;
   renderer.setSize(w,h,false);target.setSize(w,h);
   const frames=[];
   const frameCount=mode==='borrowed-history-odd'?3:4;
   for(let f=0;f<frameCount;f++,frame++){
    scene.background.setRGB(...colors[f]);
    if(colorNode)colorNode.value.setRGB(...colors[f]);
    const samplePrevious=(mode==='sample'||useMRT)&&f>=2;
    if(f===2&&samplePrevious){
     pipeline.outputNode=scenePass.getPreviousTextureNode(useMRT?'extra':'output');
     pipeline.needsUpdate=true;
    }
    renderer.setRenderTarget(target);
    glWitnesses.length=0;resolveWitnesses.length=0;
    if(device)device.pushErrorScope('validation');
    let validation=null;
    try{
     s.phase='render-'+frame;
     renderer._nodes.nodeFrame.update();pipeline.render();
     s.phase='drain-'+frame;if(device)await device.queue.onSubmittedWorkDone();
     s.phase='readback-'+frame;
     const pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,Math.floor(w/2),Math.floor(h/2),1,1));
     const expected=[...(samplePrevious?colors[f-1]:colors[f]).map(x=>255*x),255];

     for(const pair of pairs){
      check(pair.current.value===pair.textures[(frame+1)%2]&&pair.previous.value===pair.textures[frame%2],'History parity '+pair.name);
     }
     check(scenePass.renderTarget.width===w&&scenePass.renderTarget.height===h,'Pass size mismatch');
     check(scenePass.renderTarget.samples===samples,'Requested samples changed');
     const rt=scenePass.renderTarget;
     const shared=borrowed&&rt.depthTexture===owner.depthTexture;
     if(device){
      const colorSamples=rt.textures.map(t=>{const data=renderer.backend.get(t);return (data.msaaTexture??data.texture)?.sampleCount??null;});
      const depthSamples=renderer.backend.get(rt.depthTexture).texture?.sampleCount??null;
      s.sampleWitnesses.push({frame,shared,colorSamples,depthSamples});
      check(colorSamples.every(v=>v===samples)&&depthSamples===samples,'Unexpected WebGPU samples '+JSON.stringify(s.sampleWitnesses.at(-1)));
     }else{
      const extensionUsed=renderer.backend._useMultisampledExtension(rt);
      const expectedSamples=shared&&!extensionUsed?0:samples;
      const expectedBlits=expectedSamples>0&&!extensionUsed?rt.textures.length:0;
      const blits=resolveWitnesses.reduce((n,w)=>n+w.blits,0);
      s.sampleWitnesses.push({frame,shared,extensionUsed,expectedSamples,actual:[...glWitnesses],expectedBlits,blits,resolves:resolveWitnesses.length,pixel,expected});
      check(glWitnesses.length>0&&glWitnesses.every(v=>v===expectedSamples),'Unexpected WebGL samples '+JSON.stringify(s.sampleWitnesses.at(-1)));
      check(resolveWitnesses.length===1&&blits===expectedBlits,'Unexpected WebGL resolve '+JSON.stringify(s.sampleWitnesses.at(-1)));
     }
     check(pixel.length===4&&pixel.every((v,k)=>Math.abs(v-expected[k])<=2),'Pixel mismatch '+JSON.stringify({pixel,expected,frame}));
     frames.push({frame,pixel,expected,counts:counts(),textures:unique.map(t=>({id:t.id,tracked:tracked(t),width:t.image?.width,height:t.image?.height,owner:t.renderTarget===scenePass.renderTarget?'pass':t.renderTarget===owner?'borrowed':t.renderTarget===null?'detached':'other'}))});
    }finally{if(device)validation=(await device.popErrorScope())?.message??null;}
    check(!validation,'GPU validation '+validation);
    if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
   }
   check(unique.every(tracked),'All history attachments must be allocated');
   s.cycles.push({w,h,frames,allocated:counts()});
  }
  pipeline.dispose();pipeline=null;
  s.phase='dispose';
  scenePass.dispose();
  const owned=unique.filter(t=>!borrowed||t!==owner.depthTexture);
  s.remaining=owned.filter(tracked).map(t=>({id:t.id,depth:t.isDepthTexture===true,owner:t.renderTarget===owner?'borrowed':t.renderTarget===scenePass.renderTarget?'pass':'other'}));
  s.borrowedPreserved=borrowed?tracked(owner.depthTexture)&&owner.depthTexture.renderTarget===owner:null;
  s.afterPass=counts();
  scenePass=null;
  renderer.setRenderTarget(null);target.dispose();target=null;
  if(owner){
   const originalDepth=owner.depthTexture;
   check(tracked(originalDepth)&&originalDepth.renderTarget===owner,'Borrowed depth lost before owner reuse');
   renderer.setRenderTarget(owner);renderer.render(scene,camera);
   if(device)await device.queue.onSubmittedWorkDone();
   if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error on owner reuse');
   check(owner.depthTexture===originalDepth&&tracked(originalDepth)&&originalDepth.renderTarget===owner,'Borrowed owner reuse failed');
   s.ownerReused=true;
   renderer.setRenderTarget(null);owner.dispose();owner=null;
  }
  geometry.dispose();geometry=null;material.dispose();material=null;
  if(device)await device.queue.onSubmittedWorkDone();
  s.afterTargetCleanup=counts();
  s.lifetimes.push({lifetime,startCounts,afterTargetCleanup:s.afterTargetCleanup,remaining:s.remaining,borrowedPreserved:s.borrowedPreserved,ownerReused:borrowed?s.ownerReused:null,frames:s.cycles.slice(cycleStart).flatMap(c=>c.frames).length,witnesses:s.sampleWitnesses.length-witnessStart});
  check(s.remaining.length===0,'Retained owned textures '+JSON.stringify(s.remaining));
  check(!borrowed||(s.borrowedPreserved&&s.ownerReused),'Borrowed owner not preserved');
  check(Object.values(s.afterTargetCleanup).every(v=>v===0),'Nonzero lifetime cleanup '+JSON.stringify(s.afterTargetCleanup));
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
  }
 }finally{
  pipeline?.dispose();scenePass?.dispose();renderer.setRenderTarget(null);target?.dispose();owner?.dispose();geometry?.dispose();material?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
