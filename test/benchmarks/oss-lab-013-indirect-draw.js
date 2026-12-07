import { WebGPURenderer, MeshBasicNodeMaterial, InstancedMesh, PlaneGeometry, Matrix4, Scene, OrthographicCamera, RenderTarget, IndirectStorageBufferAttribute } from 'three/webgpu';
import { Fn, storage, uint, uniform } from 'three/tsl';

const params=new URLSearchParams(location.search);
const indexed=params.get('indexed')==='true',mode=params.get('mode');
const s=window.lab013={ready:false,phase:'init',indexed,mode,frames:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false});
 let device,uncaptured,geometry,material,object,target;
 const buffers=[],kernels=[];
 try{
  await renderer.init();
  check(renderer.backend.isWebGPUBackend,'WebGPU required');
  device=renderer.backend.device;
  const a=device.adapterInfo;
  s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
  check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
  uncaptured=e=>s.gpuErrors.push(e.error.message);
  device.addEventListener('uncapturederror',uncaptured);
  renderer.setSize(64,32,false);renderer.setClearColor(0x000000,1);
  const counters=()=>({count:renderer.info.memory.indirectStorageAttributes,bytes:renderer.info.memory.indirectStorageAttributesSize});
  s.before=counters();
  geometry=new PlaneGeometry(0.7,0.7);
  if(!indexed){const old=geometry;geometry=old.toNonIndexed();old.dispose();}
  material=new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});
  object=new InstancedMesh(geometry,material,4);object.frustumCulled=false;
  for(let i=0;i<4;i++)object.setMatrixAt(i,new Matrix4().makeTranslation(-3+i*2,0,0));
  object.instanceMatrix.needsUpdate=true;
  const scene=new Scene(),camera=new OrthographicCamera(-4,4,2,-2,0.1,10);
  camera.position.z=2;scene.add(object);
  target=new RenderTarget(64,32,{depthBuffer:false});
  const stride=indexed?5:4,offset=stride*4;
  const makeBuffer=()=>{
   const command=indexed?[6,0,0,0,0]:[6,0,0,0];
   const attr=new IndirectStorageBufferAttribute(new Uint32Array([...command,...command]),1);
   buffers.push(attr);
   const v0=uniform(0,'uint'),v1=uniform(0,'uint');
   const node=storage(attr,'uint');
   const kernel=Fn(()=>{
    node.element(uint(1)).assign(v0);
    node.element(uint(stride+1)).assign(v1);
   })().compute(1);
   kernels.push(kernel);
   return {attr,kernel,v0,v1};
  };
  const first=makeBuffer(),second=mode==='swap'?makeBuffer():first;
  const steps=[
   {counts:[1,3],offsets:0,expected:1},
   {counts:[2,4],offsets:offset,expected:4},
   {counts:[3,1],offsets:[0,offset],expected:3},
   {counts:[0,0],offsets:[0,offset],expected:0},
   {counts:[4,0],offsets:0,expected:4},
   {counts:[0,2],offsets:offset,expected:2}
  ];
  for(let i=0;i<steps.length;i++){
   const step=steps[i],b=mode==='swap'&&i%2===1?second:first;
   s.phase='frame-'+i;
   const f={i,counts:step.counts,offsets:step.offsets,expected:step.expected,buffer:b.attr.id,actual:[],gpuCounts:null};
   s.frames.push(f);
   device.pushErrorScope('validation');
   try{
    if(mode==='cpu'||mode==='swap'){
     b.attr.array[1]=step.counts[0];b.attr.array[stride+1]=step.counts[1];b.attr.needsUpdate=true;
    }else{
     b.v0.value=step.counts[0];b.v1.value=step.counts[1];
     await renderer.computeAsync(b.kernel);
    }
    geometry.setIndirect(b.attr,step.offsets);
    renderer.setRenderTarget(target);renderer.render(scene,camera);
    const pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,64,32);
    renderer.setRenderTarget(null);
    check(pixels.length===64*32*4,'Unexpected pixel layout');
    for(let j=0;j<4;j++){
     const k=(16*64+8+j*16)*4;
     f.actual.push(Array.from(pixels.slice(k,k+4)));
    }
    f.pixelCorrect=f.actual.every((p,j)=>p.every((v,k)=>Math.abs(v-(k===3||j<step.expected?255:0))<=2));
    const data=await renderer.getArrayBufferAsync(b.attr);
    const values=new Uint32Array(data);
    f.gpuCounts=[values[1],values[stride+1]];
    f.dataCorrect=f.gpuCounts.every((v,j)=>v===step.counts[j]);
    f.tracked=renderer.info.memoryMap.has(b.attr);
   }catch(e){f.error=String(e.stack??e);}
   finally{
    renderer.setRenderTarget(null);
    f.validation=(await device.popErrorScope())?.message??null;
   }
  }
  s.phase='cleanup';
  geometry.setIndirect(null);
  for(const kernel of kernels)kernel.dispose();
  for(const attr of buffers)attr.dispose();
  object.dispose();geometry.dispose();material.dispose();target.dispose();
  await device.queue.onSubmittedWorkDone();
  s.after=counters();
  s.remaining=buffers.map(attr=>renderer.info.memoryMap.has(attr));
  check(s.after.count===s.before.count&&s.after.bytes===s.before.bytes&&!s.remaining.some(Boolean),'Indirect resource cleanup failed');
 }finally{
  renderer.setRenderTarget(null);
  for(const kernel of kernels)kernel.dispose();
  for(const attr of buffers)attr.dispose();
  object?.dispose();geometry?.dispose();material?.dispose();target?.dispose();
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
