import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { Fn, uniform, positionLocal } from 'three/tsl';
import { renderGroup } from '../../src/nodes/core/UniformGroupNode.js';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.lab015={ready:false,phase:'init',backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target,originalRefresh,originalGeometry,originalBinding;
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

  renderer.setSize(32,32,false);renderer.setClearColor(0,1);
  target=new RenderTarget(32,32,{depthBuffer:false});
  renderer.setRenderTarget(target);
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const values=[0.5,0.75,0.25,0.75,0.5,0.5];
  const modes=['public-position','custom-exposed','custom-hidden','custom-callback','custom-shared','custom-moving','ordinary-static'];
  const read=async scene=>{
   renderer.render(scene,camera);
   const p=await renderer.readRenderTargetPixelsAsync(target,0,0,32,32);
   check(p instanceof Uint8Array&&p.length===4096,'RGBA8 expected');return p;
  };
  const make=(g,m)=>{
   geometries.push(g);materials.push(m);
   const mesh=new Mesh(g,m);mesh.frustumCulled=false;
   const scene=new Scene();scene.add(mesh);return {mesh,scene};
  };
  const refs=[];
  for(const v of values){
   const g=new PlaneGeometry(1,1);g.scale(v,v,v);
   refs.push(await read(make(g,new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false})).scene));
  }
  const lit=p=>{let n=0;for(let i=0;i<p.length;i+=4)if(p[i]>128)n++;return n;};
  s.referenceCoverage=refs.map(lit);
  check(s.referenceCoverage.join(',')==='64,144,16,144,64,64','Unexpected reference coverage');
  originalRefresh=renderer._nodes.needsRefresh;
  let active=null,frame=null;
  renderer._nodes.needsRefresh=function(ro){
   const result=originalRefresh.call(this,ro);
   if(ro.object===active&&frame)frame.refresh.push({type:result,hasNode:ro.getMonitor().hasNode});
   return result;
  };
  originalGeometry=renderer._geometries.updateForRender;
  renderer._geometries.updateForRender=function(ro){
   if(ro.object===active&&frame)frame.geometryUpdates++;
   return originalGeometry.apply(this,arguments);
  };
  originalBinding=renderer.backend.updateBinding;
  renderer.backend.updateBinding=function(binding){
   if(frame&&binding.isNodeUniformsGroup===true){
    if(binding.groupNode.shared===true)frame.sharedUploads++;
    else frame.objectUploads++;
   }
   return originalBinding.apply(this,arguments);
  };
  for(const mode of modes){
   s.phase=mode;
   const row={mode,frames:[],shaders:[],setupCalls:0,callbackCalls:0};s.cases.push(row);
   let current=values[0];
   const gain=uniform(current);
   if(mode==='custom-callback')gain.onObjectUpdate(()=>{row.callbackCalls++;return current;});
   if(mode==='custom-shared')gain.setGroup(renderGroup);
   const transform=Fn(()=>{positionLocal.mulAssign(gain);},'void');
   class TestMaterial extends MeshBasicNodeMaterial{
    customProgramCacheKey(){return super.customProgramCacheKey()+':lab015:'+mode;}
    setupPosition(builder){row.setupCalls++;const result=super.setupPosition(builder);transform();return result;}
   }
   const material=['public-position','ordinary-static'].includes(mode)?new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false}):new TestMaterial({color:0xffffff,toneMapped:false});
   if(mode==='public-position')material.positionNode=positionLocal.mul(gain);
   if(mode==='custom-exposed')material.labGainNode=gain;
   const geometry=new PlaneGeometry(1,1);
   if(mode==='ordinary-static')geometry.scale(0.5,0.5,0.5);
   // Separate this control from the previously rendered CPU references.
   if(mode==='ordinary-static')material.customProgramCacheKey=function(){return MeshBasicNodeMaterial.prototype.customProgramCacheKey.call(this)+':lab015:ordinary';};
   const actual=make(geometry,material);
   active=actual.mesh;
   renderer.debug.onNodeBuilderCreated=builder=>{
    if(builder.object!==active)return;
    const build=builder.build;
    builder.build=function(...args){const result=build.apply(this,args);row.shaders.push(this.vertexShader);return result;};
   };
   for(const [i,v] of values.entries()){
    const f={frame:i,value:v,refresh:[],geometryUpdates:0,sharedUploads:0,objectUploads:0};row.frames.push(f);frame=f;
    if(device)device.pushErrorScope('validation');
    try{
     current=v;
     if(mode!=='custom-callback')gain.value=v;
     if(mode==='custom-moving')actual.mesh.position.z=i*0.05;
     const pixels=await read(actual.scene);
     const reference=refs[mode==='ordinary-static'?0:i];
     f.coverage=lit(pixels);f.expectedCoverage=lit(reference);f.uniformValue=gain.value;f.callbackCalls=row.callbackCalls;
     f.mismatchedPixels=0;
     for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-reference[k+j])>2))f.mismatchedPixels++;
     f.correct=f.mismatchedPixels===0;
    }catch(e){f.error=String(e.stack??e);}
    finally{
     f.validation=device?(await device.popErrorScope())?.message??null:null;
     f.glError=gl?gl.getError():0;
     frame=null;
    }
   }
   active=null;renderer.debug.onNodeBuilderCreated=null;
   check(row.shaders.length===1,'Expected one compilation for '+mode);
   check(['public-position','ordinary-static'].includes(mode)||row.setupCalls===1,'Expected one custom setup for '+mode);
   check(row.frames.every(f=>f.refresh.length===1),'Expected one refresh decision per draw');
   check(row.frames[0].correct,'Initial render must match reference for '+mode);
  }
 }finally{
  if(originalRefresh)renderer._nodes.needsRefresh=originalRefresh;
  if(originalGeometry)renderer._geometries.updateForRender=originalGeometry;
  if(originalBinding)renderer.backend.updateBinding=originalBinding;
  renderer.debug.onNodeBuilderCreated=null;
  renderer.setRenderTarget(null);
  for(const g of geometries)g.dispose();
  for(const m of materials)m.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
