import { WebGPURenderer, MeshBasicNodeMaterial, MeshStandardNodeMaterial, AmbientLight, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { Fn, uniform, positionLocal } from 'three/tsl';
import { renderGroup } from '../../src/nodes/core/UniformGroupNode.js';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.lab015={ready:false,phase:'init',backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target;
 const geometries=[],materials=[];
 try{
  await renderer.init();
  check(backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=renderer.backend.device;
  gl=renderer.backend.gl;
  if(device){
   const a=device.adapterInfo;s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
   check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
   listener=e=>s.gpuErrors.push(e.error.message);device.addEventListener('uncapturederror',listener);
  }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');
  }


  renderer.setSize(256,256,false);renderer.setClearColor(0,1);
  target=new RenderTarget(256,256,{depthBuffer:false});
  renderer.setRenderTarget(target);
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
  const read=async scene=>{
   renderer.render(scene,camera);
   const p=await renderer.readRenderTargetPixelsAsync(target,0,0,256,256);
   check(p instanceof Uint8Array&&p.length===262144,'RGBA8 expected');return p;
  };
  const diff=(a,b)=>{let n=0;for(let i=0;i<a.length;i+=4)if([0,1,2,3].some(j=>Math.abs(a[i+j]-b[i+j])>2))n++;return n;};
  const modes=['basic-static','standard-static','shared-render','public-dynamic','hidden-dynamic'];
  for(const size of [8,16,32])for(const mode of modes){
   s.phase=size+':'+mode;
   const count=size*size,cell=2/size,isStatic=mode.endsWith('static'),isStandard=mode==='standard-static',callback=mode.endsWith('dynamic');
   const row={count,mode,checks:[],samples:[],probes:[],builds:0};s.cases.push(row);
   let state=0,callbackCalls=0;
   const wanted=(i,k)=>isStatic?0.5:mode==='shared-render'?(k===0?0.5:0.75):((i+k)%2===0?0.5:0.75);
   const gain=uniform(0.5);
   if(mode==='shared-render')gain.setGroup(renderGroup);
   if(callback)gain.onObjectUpdate(({object})=>{callbackCalls++;return wanted(object.userData.slot,state);});
   const transform=Fn(()=>{positionLocal.mulAssign(gain);},'void');
   class CustomMaterial extends MeshBasicNodeMaterial{
    customProgramCacheKey(){return super.customProgramCacheKey()+':lab015f:'+size+':'+mode;}
    setupPosition(builder){const result=super.setupPosition(builder);transform();return result;}
   }
   function basic(){return isStandard?new MeshStandardNodeMaterial({color:0xffffff,roughness:1,toneMapped:false}):new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});}
   function geometry(scale){const g=new PlaneGeometry(cell*scale,cell*scale);geometries.push(g);return g;}
   function makeScene(gFor,m){
    const scene=new Scene(),meshes=[];
    if(isStandard)scene.add(new AmbientLight(0xffffff,2));
    for(let i=0;i<count;i++){
     const mesh=new Mesh(gFor(i),m);mesh.userData.slot=i;mesh.frustumCulled=false;mesh.renderOrder=i;
     mesh.position.set(-1+(i%size+0.5)*cell,-1+(Math.floor(i/size)+0.5)*cell,0);
     scene.add(mesh);meshes.push(mesh);
    }
    return {scene,meshes};
   }
   const refMaterial=basic();materials.push(refMaterial);
   const refG=[geometry(0.5),geometry(0.75)];
   const refs=[];
   for(let k=0;k<2;k++)refs.push(await read(makeScene(i=>refG[wanted(i,k)===0.5?0:1],refMaterial).scene));
   check(refs[0].some((v,i)=>i%4!==3&&v>0),'Empty reference');
   check(isStatic?diff(refs[0],refs[1])===0:diff(refs[0],refs[1])>0,'Reference change check');
   const material=mode==='shared-render'||mode==='hidden-dynamic'?new CustomMaterial({color:0xffffff,toneMapped:false}):basic();
   if(mode==='public-dynamic')material.positionNode=positionLocal.mul(gain);
   if(isStatic)material.customProgramCacheKey=function(){return (isStandard?MeshStandardNodeMaterial:MeshBasicNodeMaterial).prototype.customProgramCacheKey.call(this)+':lab015f:'+size+':'+mode;};
   materials.push(material);
   const g=geometry(isStatic?0.5:1),actual=makeScene(()=>g,material);
   const active=new Set(actual.meshes);
   const apply=k=>{state=k;if(mode==='shared-render')gain.value=wanted(0,k);};
   renderer.debug.onNodeBuilderCreated=builder=>{if(active.has(builder.object))row.builds++;};
   for(const k of [0,1,0]){
    apply(k);const pixels=await read(actual.scene);
    row.checks.push({state:k,mismatchedPixels:diff(pixels,refs[k])});
   }
   for(let i=0;i<8;i++){apply(i%2);renderer.render(actual.scene,camera);await sync();}
   for(let round=0;round<3;round++){
    let submission=0,completion=0;
    for(let i=0;i<12;i++){
     apply(i%2);const a=performance.now();renderer.render(actual.scene,camera);const b=performance.now();await sync();const d=performance.now();
     submission+=b-a;completion+=d-a;
    }
    row.samples.push({submissionMs:submission/12,completionMs:completion/12});
   }
   const originalRefresh=renderer._nodes.needsRefresh,originalUpdate=renderer.backend.updateBinding,originalGeometry=renderer._geometries.updateForRender;
   let probe;
   try{
    renderer._nodes.needsRefresh=function(ro){
     const result=originalRefresh.call(this,ro);
     if(active.has(ro.object)&&probe){probe.refresh[result]++;if(ro.getMonitor().hasUnmonitoredUniforms===true)probe.unmonitored++;}
     return result;
    };
    renderer.backend.updateBinding=function(binding){
     if(probe&&binding.isNodeUniformsGroup===true){if(binding.groupNode.shared===true)probe.sharedUploads++;else probe.objectUploads++;}
     return originalUpdate.apply(this,arguments);
    };
    renderer._geometries.updateForRender=function(ro){
     if(probe&&active.has(ro.object))probe.geometryUpdates++;
     return originalGeometry.apply(this,arguments);
    };
    for(const k of [0,1,1,0]){
     apply(k);callbackCalls=0;probe={state:k,refresh:[0,0,0],unmonitored:0,geometryUpdates:0,sharedUploads:0,objectUploads:0};
     const pixels=await read(actual.scene);probe.callbackCalls=callbackCalls;probe.mismatchedPixels=diff(pixels,refs[k]);
     row.probes.push(probe);probe=null;
    }
   }finally{
    renderer._nodes.needsRefresh=originalRefresh;renderer.backend.updateBinding=originalUpdate;renderer._geometries.updateForRender=originalGeometry;
   }
   renderer.debug.onNodeBuilderCreated=null;
   row.glError=gl?gl.getError():0;
   for(const m of materials.splice(0))m.dispose();
   for(const g of geometries.splice(0))g.dispose();
  }
 }finally{
  renderer.debug.onNodeBuilderCreated=null;
  renderer.setRenderTarget(null);
  for(const m of materials)m.dispose();
  for(const g of geometries)g.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
