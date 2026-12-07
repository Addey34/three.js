import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';

const s=window.lab011={ready:false,error:null,phase:'init',backend:null,adapter:null,cycles:[],gpuErrors:[]};
const p=new URLSearchParams(location.search),backend=p.get('backend'),mode=p.get('mode');
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,scenePass,pipeline,target;
 const retained=[];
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
  }
  const scene=new THREE.Scene();
  scene.background=new THREE.Color();
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  target=new THREE.RenderTarget(16,16,{depthBuffer:false});
  s.initial=counts();
  for(let i=0;i<3;i++){
   s.phase='create-'+i;
   scenePass=pass(scene,camera,{samples:0});
   const names=mode==='both'?['output','depth']:mode==='color'?['output']:mode==='depth'?['depth']:[];
   const pairs=names.map(name=>{
    const current=scenePass.getTextureNode(name),previous=scenePass.getPreviousTextureNode(name);
    check(current.value!==previous.value,'History aliases current texture');
    return {name,current,previous,textures:[current.value,previous.value]};
   });
   const allTextures=[scenePass.renderTarget.texture,scenePass.renderTarget.depthTexture,...pairs.flatMap(x=>x.textures)].filter(Boolean);
   const unique=[...new Set(allTextures)];
   const before=counts(),frames=[];
   pipeline=new THREE.RenderPipeline(renderer,scenePass.getTextureNode());
   const colors=[[1,0,0],[0,1,0],[0,0,1],[1,1,0]];
   for(let f=0;f<i+2;f++){
    scene.background.setRGB(...colors[f]);
    renderer.setRenderTarget(target);
    if(device)device.pushErrorScope('validation');
    let validation=null;
    try{
     s.phase='render-'+i+'-'+f;
     renderer._nodes.nodeFrame.update();pipeline.render();
     s.phase='drain-'+i+'-'+f;if(device)await device.queue.onSubmittedWorkDone();
     s.phase='readback-'+i+'-'+f;
     const pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1));
     const expected=[...colors[f].map(x=>255*x),255];
     check(pixel.length===4&&pixel.every((v,k)=>Math.abs(v-expected[k])<=2),'Current frame mismatch '+JSON.stringify({pixel,expected}));
     for(const pair of pairs){
      const expectedCurrent=pair.textures[(f+1)%2];
      check(pair.current.value===expectedCurrent&&pair.previous.value===pair.textures[f%2],'History parity mismatch '+pair.name);
     }
     frames.push({f,pixel,expected,history:pairs.map(x=>({name:x.name,current:x.current.value.id,previous:x.previous.value.id,active:x.textures.map(tracked)}))});
    }finally{if(device)validation=(await device.popErrorScope())?.message??null;}
    check(!validation,'GPU validation: '+validation);
    if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
   }
   check(unique.every(tracked),'Expected all history attachments allocated before dispose');
   const allocated=counts();
   const activeBefore=unique.map(t=>({id:t.id,depth:t.isDepthTexture===true,renderTargetTexture:t.isRenderTargetTexture===true,attached:scenePass.renderTarget.textures.includes(t)||scenePass.renderTarget.depthTexture===t,tracked:tracked(t)}));
   pipeline.dispose();pipeline=null;
   s.phase='dispose-'+i;
   scenePass.dispose();
   const remaining=unique.map(t=>({id:t.id,tracked:tracked(t)}));
   const after=counts();
   // Retain references explicitly: measure deterministic disposal, not eventual GC.
   retained.push({pass:scenePass,textures:unique});
   scenePass=null;
   s.cycles.push({i,before,allocated,after,activeBefore,remaining,frames});
  }
  renderer.setRenderTarget(null);target.dispose();target=null;
  s.afterTargetCleanup=counts();
  s.remainingIds=retained.flatMap(x=>x.textures.filter(tracked).map(t=>t.id));
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  pipeline?.dispose();scenePass?.dispose();renderer.setRenderTarget(null);target?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
