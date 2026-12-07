import { WebGPURenderer, MeshBasicNodeMaterial, InstancedMesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget, StorageBufferAttribute, IndirectStorageBufferAttribute } from 'three/webgpu';
import { Fn, If, storage, uint, uniform, instanceIndex, atomicAdd, atomicStore, positionGeometry } from 'three/tsl';

const params=new URLSearchParams(location.search);
const side=Number(params.get('side')),mode=params.get('mode'),size=side*side;
const s=window.lab013={ready:false,phase:'init',side,size,mode,checks:[],timings:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false});
 let device,geometry,object,material,target,uncaptured,scoped=false;
 const attrs=[],kernels=[];
 try{
  check([64,128,256].includes(side)&&['cpu','gpu'].includes(mode),'Invalid case');
  await renderer.init();
  check(renderer.backend.isWebGPUBackend,'WebGPU required');
  device=renderer.backend.device;
  const a=device.adapterInfo;
  s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
  check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
  uncaptured=e=>s.gpuErrors.push(e.error.message);
  device.addEventListener('uncapturederror',uncaptured);
  device.pushErrorScope('validation');scoped=true;
  const counters=()=>({storage:renderer.info.memory.storageAttributes,storageBytes:renderer.info.memory.storageAttributesSize,indirect:renderer.info.memory.indirectStorageAttributes,indirectBytes:renderer.info.memory.indirectStorageAttributesSize});
  s.before=counters();
  renderer.setSize(side,side,false);renderer.setClearColor(0x000000,1);
  const source=new Float32Array(size*4);
  for(let i=0;i<size;i++){source[i*4]=i%side+0.5;source[i*4+1]=Math.floor(i/side)+0.5;source[i*4+3]=i;}
  const output=new StorageBufferAttribute(size,4);attrs.push(output);
  const compact=storage(output,'vec4');
  geometry=new PlaneGeometry(0.7,0.7);
  material=new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});
  material.positionNode=positionGeometry.add(compact.element(instanceIndex).xyz);
  object=new InstancedMesh(geometry,material,size);object.frustumCulled=false;
  const scene=new Scene(),camera=new OrthographicCamera(0,side,side,0,0.1,10);
  camera.position.z=2;scene.add(object);
  target=new RenderTarget(side,side,{depthBuffer:false});
  let args,reset,cull,lower,upper;
  if(mode==='gpu'){
   const input=new StorageBufferAttribute(source,4);attrs.push(input);
   args=new IndirectStorageBufferAttribute(new Uint32Array([6,0,0,0,0]),1);attrs.push(args);
   geometry.setIndirect(args);
   const inputNode=storage(input,'vec4').toReadOnly(),commands=storage(args,'uint').toAtomic();
   lower=uniform(0);upper=uniform(side);
   reset=Fn(()=>{atomicStore(commands.element(uint(1)),uint(0));})().compute(1);
   cull=Fn(()=>{
    const p=inputNode.element(instanceIndex).toVar();
    If(p.x.greaterThanEqual(lower).and(p.x.lessThan(upper)),()=>{
     const slot=atomicAdd(commands.element(uint(1)),uint(1)).toVar();
     compact.element(slot).assign(p);
    });
   })().compute(size);
   kernels.push(reset,cull);
  }
  function draw(lo,hi){
   if(mode==='gpu'){
    lower.value=lo;upper.value=hi;
    renderer.compute(reset);
    renderer.compute(cull);
   }else{
    let count=0;
    for(let i=0;i<size;i++){
     const off=i*4;
     if(source[off]>=lo&&source[off]<hi){
      const dst=count++*4;
      for(let j=0;j<4;j++)output.array[dst+j]=source[off+j];
     }
    }
    output.needsUpdate=true;
    object.count=count;
   }
   renderer.setRenderTarget(target);renderer.render(scene,camera);
  }
  async function verify(lo,hi,label){
   s.phase='verify-'+label;
   draw(lo,hi);
   const expected=(hi-lo)*side;
   const pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,side,side);
   check(pixels.length===size*4,'Unexpected pixel layout');
   let pixelErrors=0;
   for(let i=0;i<size;i++){
    const x=i%side,v=x>=lo&&x<hi?255:0;
    for(let k=0;k<4;k++)if(Math.abs(pixels[i*4+k]-(k===3?255:v))>2){pixelErrors++;break;}
   }
   const command=mode==='gpu'?Array.from(new Uint32Array(await renderer.getArrayBufferAsync(args))):null;
   const actual=command?command[1]:object.count;
   const values=new Float32Array(await renderer.getArrayBufferAsync(output));
   const seen=new Uint8Array(size);
   let dataErrors=0;
   for(let i=0;i<Math.min(actual,size);i++){
    const off=i*4,id=values[off+3];
    if(!Number.isInteger(id)||id<0||id>=size||seen[id]||id%side<lo||id%side>=hi){dataErrors++;continue;}
    seen[id]=1;
    for(let k=0;k<4;k++)if(values[off+k]!==source[id*4+k]){dataErrors++;break;}
   }
   const commandCorrect=!command||command.length===5&&command[0]===6&&command[2]===0&&command[3]===0&&command[4]===0;
   const f={label,lo,hi,expected,actual,command,pixelErrors,dataErrors,commandCorrect,correct:expected===actual&&pixelErrors===0&&dataErrors===0&&commandCorrect};
   s.checks.push(f);check(f.correct,'Spatial mismatch '+JSON.stringify(f));
  }
  const cases=[[0,side],[side/4,side/2],[side,side],[side/2,side],[1,2],[0,side]];
  for(let i=0;i<cases.length;i++)await verify(...cases[i],'initial-'+i);
  const widthFor=ratio=>ratio==='full'?side:ratio==='quarter'?side/4:1;
  for(const ratio of ['full','quarter','sparse']){
   s.phase='timing-'+ratio;
   const width=widthFor(ratio),windowFor=i=>{const lo=(i*17)%(side-width+1);return [lo,lo+width];};
   for(let i=0;i<4;i++)draw(...windowFor(i));
   await device.queue.onSubmittedWorkDone();
   const blocks=[];
   for(let b=0;b<5;b++){
    const start=performance.now();
    for(let i=0;i<8;i++)draw(...windowFor(b*8+i));
    const submitted=performance.now();
    await device.queue.onSubmittedWorkDone();
    const end=performance.now();
    blocks.push({frames:8,submissionMs:(submitted-start)/8,completionMs:(end-start)/8});
   }
   s.timings.push({ratio,width,blocks});
   await verify(...windowFor(39),'after-'+ratio);
  }
  s.phase='cleanup';
  renderer.setRenderTarget(null);geometry.setIndirect(null);
  for(const k of kernels)k.dispose();
  for(const attr of attrs)attr.dispose();
  object.dispose();geometry.dispose();material.dispose();target.dispose();
  await device.queue.onSubmittedWorkDone();
  s.after=counters();s.remaining=attrs.map(attr=>renderer.info.memoryMap.has(attr));
  check(JSON.stringify(s.before)===JSON.stringify(s.after)&&!s.remaining.some(Boolean),'Storage cleanup mismatch');
 }finally{
  renderer.setRenderTarget(null);
  for(const k of kernels)k.dispose();
  for(const attr of attrs)attr.dispose();
  object?.dispose();geometry?.dispose();material?.dispose();target?.dispose();
  if(scoped){s.validation=(await device.popErrorScope())?.message??null;}
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
