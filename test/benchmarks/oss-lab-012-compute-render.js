import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, OrthographicCamera, Scene, RenderTarget, Vector4 } from 'three/webgpu';
import { Fn, instancedArray, instanceIndex, storage, uint, uniform } from 'three/tsl';

const params=new URLSearchParams(location.search);
const backend=params.get('backend'),mode=params.get('mode');
const s=window.lab012={ready:false,phase:'init',backend,mode,frames:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const colors=[[1,0,0,1],[0,1,0,1],[0,0,1,1],[1,1,0,1]];
const expanded=color=>Array.from({length:4},()=>color).flat();
const pixelMatches=(pixel,color)=>pixel.length===4&&pixel.every((v,i)=>Math.abs(v-color[i]*255)<=2);
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let source,kernel,material,geometry,target,device,uncaptured,attr;
 try{
  await renderer.init();
  check(backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=renderer.backend.device;
  const gl=renderer.backend.gl;
  if(device){
   const a=device.adapterInfo;
   s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
   check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
   uncaptured=e=>s.gpuErrors.push(e.error.message);
   device.addEventListener('uncapturederror',uncaptured);
  }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');
  }
  const counts=()=>{const m=renderer.info.memory;return {storage:m.storageAttributes,storageBytes:m.storageAttributesSize,textures:m.textures,texturesSize:m.texturesSize,renderTargets:m.renderTargets};};
  s.before=counts();
  source=instancedArray(4,'vec4');
  attr=source.value;
  attr.array.set(expanded(colors[0]));
  const reader=storage(attr,'vec4').toReadOnly().setPBO(true);
  const color=uniform(new Vector4(...colors[0]));
  kernel=Fn(()=>{source.element(instanceIndex).assign(color);})().compute(4);
  material=new MeshBasicNodeMaterial();
  material.colorNode=reader.element(uint(1)).rgb;
  material.toneMapped=false;
  geometry=new PlaneGeometry(2,2);
  const mesh=new Mesh(geometry,material),scene=new Scene(),camera=new OrthographicCamera(-1,1,1,-1,0.1,10);
  camera.position.z=2;
  scene.add(mesh);
  target=new RenderTarget(16,16,{depthBuffer:false});
  renderer.setSize(16,16,false);
  const pbo=()=>gl?renderer.backend.attributeUtils.pbos.get(attr)?.texture:null;
  const pboState=()=>{const t=pbo();return t?{id:t.id,tracked:renderer.info.memoryMap.has(t),gpu:renderer.backend.has(t)&&!!renderer.backend.get(t).textureGPU}:null;};
  let copies=0;
  if(gl){
   const u=renderer.backend.textureUtils,original=u.copyBufferToTexture;
   u.copyBufferToTexture=function(buffer,texture){if(texture===pbo())copies++;return original.call(this,buffer,texture);};
  }
  const render=async()=>{
   renderer.setRenderTarget(target);
   renderer.render(scene,camera);
   const p=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1));
   renderer.setRenderTarget(null);
   return p;
  };
  const frame=async(i,compute)=>{
   s.phase='frame-'+i;
   const f={i,compute,expected:colors[i].map(v=>v*255),beforePBO:pboState(),cpu:Array.from(attr.array),copiesBefore:copies};
   s.frames.push(f);
   if(device)device.pushErrorScope('validation');
   try{
    if(compute){
     color.value.set(...colors[i]);
     await renderer.computeAsync(kernel);
     f.storage=Array.from(new Float32Array(await renderer.getArrayBufferAsync(attr)));
     f.storageCorrect=equal(f.storage,expanded(colors[i]));
    }
    f.afterComputePBO=pboState();
    f.copies=copies-f.copiesBefore;
    f.pixel=await render();
    f.pixelCorrect=pixelMatches(f.pixel,colors[i]);
    f.afterRenderPBO=pboState();
   }catch(e){f.error=String(e.stack??e);}
   finally{f.validation=device?(await device.popErrorScope())?.message??null:null;f.glError=gl?gl.getError():0;}
   check(!f.error&&!f.validation&&!f.glError,'Frame error '+JSON.stringify(f));
   check(!compute||f.storageCorrect,'Compute readback mismatch');
   check(!gl||f.afterRenderPBO?.gpu===true,'PBO path not exercised');
  };
  await frame(0,false);
  await frame(1,true);
  check(s.frames.every(f=>f.pixelCorrect),'Warm controls failed');
  if(mode!=='warm'){
   s.phase='dispose';
   const old=pbo();
   attr.dispose();
   s.disposed={storageTracked:renderer.info.memoryMap.has(attr),pbo:pboState(),oldPBOTracked:old?renderer.info.memoryMap.has(old):null};
   check(!s.disposed.storageTracked&&!s.disposed.oldPBOTracked,'Disposed resource still tracked');
   if(mode==='recreate-prerender'){
    s.phase='prerender';
    s.prerender={pixel:await render(),pbo:pboState(),glError:gl?gl.getError():0};
    check(pixelMatches(s.prerender.pixel,colors[0])&&!s.prerender.glError,'Recreated CPU control');
   }
  }
  await frame(2,true);
  await frame(3,true);
  s.phase='cleanup';
  const old=pbo();
  renderer.setRenderTarget(null);
  kernel.dispose();material.dispose();geometry.dispose();attr.dispose();target.dispose();
  if(device)await device.queue.onSubmittedWorkDone();
  s.after=counts();
  s.remaining={storage:renderer.info.memoryMap.has(attr),pbo:old?renderer.info.memoryMap.has(old):false,target:renderer.info.memoryMap.has(target.texture)};
  check(Object.values(s.remaining).every(v=>!v),'Tracked resource remains');
  check(s.after.storage===s.before.storage&&s.after.storageBytes===s.before.storageBytes,'Storage counters differ');
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  renderer.setRenderTarget(null);
  kernel?.dispose();material?.dispose();geometry?.dispose();attr?.dispose();target?.dispose();
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
