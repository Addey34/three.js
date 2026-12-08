import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget, QuadMesh, HalfFloatType, UnsignedByteType, Vector2 } from 'three/webgpu';
import { textureLoad, uniform } from 'three/tsl';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.report={ready:false,backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function nativeSamples(device,tex){
 const code=`@group(0) @binding(0) var source: texture_multisampled_2d<f32>;
 @group(0) @binding(1) var<storage,read_write> result: array<vec4<f32>>;
 @compute @workgroup_size(16) fn main(@builtin(global_invocation_id) id: vec3<u32>){
  let x=id.x;
  if(x>=textureDimensions(source).x){return;}
  for(var i=0u;i<4u;i++){result[x*4u+i]=textureLoad(source,vec2<i32>(i32(x),i32(textureDimensions(source).y/2u)),i);}
 }`;
 const size=tex.width*4*16;
 const output=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
 const readback=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:tex.createView()},{binding:1,resource:{buffer:output}}]});
  const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(tex.width/16));pass.end();encoder.copyBufferToBuffer(output,0,readback,0,size);device.queue.submit([encoder.finish()]);
  await readback.mapAsync(GPUMapMode.READ);return Array.from(new Float32Array(readback.getMappedRange()));
 }finally{if(readback.mapState==='mapped')readback.unmap();readback.destroy();output.destroy();}
}
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,probe;
 const resources=[];
 try{
  await renderer.init();
  check(backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=renderer.backend.device;gl=renderer.backend.gl;
  if(device){const a=device.adapterInfo;s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');listener=e=>s.gpuErrors.push(e.error.message);device.addEventListener('uncapturederror',listener);}
  else{const ext=gl.getExtension('WEBGL_debug_renderer_info');s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');}
  renderer.setSize(16,16,false);renderer.setClearColor(0,1);
  probe=new RenderTarget(4,4,{depthBuffer:false});
  const geometry=new PlaneGeometry(1.03125,2),material=new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});
  resources.push(geometry,material);
  const scene=new Scene(),mesh=new Mesh(geometry,material),camera=new OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;mesh.position.x=-.484375;scene.add(mesh);
  const formats=device?['rgba8','rgba16f']:['rgba8'];
  const plan=device?[['unresolved',16],['unresolved',24],['unresolved',24],['resolved',24],['single',16],['unresolved',16]]:[['single',16],['single',24],['resolved',24],['resolved',16],['single',16]];
  for(const format of formats){
   const target=new RenderTarget(16,16,{depthBuffer:false,type:format==='rgba16f'?HalfFloatType:UnsignedByteType});resources.push(target);
   const coords=uniform(new Vector2(2,8),'ivec2'),index=uniform(0,'int');
   let m=null,quad=null,previousMode=null,previousSize=null,previousPrimary=null,previousGeneration=null,shader='',builds=0;
   for(const [step,[mode,size]] of plan.entries()){
    const changedMode=previousMode!==mode;
    const resized=previousSize!==size;
    const row={format,step,mode,size,changedMode,resized,loads:[]};s.cases.push(row);
    if(device)device.pushErrorScope('validation');
    try{
     if(changedMode){
      if(m){m.dispose();resources.pop();target.dispose();}
      target.samples=mode==='single'?0:4;target.resolveColorBuffer=mode!=='unresolved';target.storeMultisampledColorBuffer=true;
      m=new MeshBasicNodeMaterial({toneMapped:false});resources.push(m);m.colorNode=textureLoad(target.texture,coords,index).rgb;
      quad=new QuadMesh(m);shader='';builds=0;
      renderer.debug.onNodeBuilderCreated=builder=>{if(builder.object!==quad)return;const build=builder.build;builder.build=function(...args){const result=build.apply(this,args);shader=this.fragmentShader;builds++;return result;};};
     }
     if(resized)target.setSize(size,size);
     renderer.setRenderTarget(target);renderer.render(scene,camera);
     let x=2,expected=[1];
     if(device){
      const data=renderer.backend.get(target.texture);
      const primary=data.texture,msaa=data.msaaTexture??(primary.sampleCount>1?primary:null);
      row.primarySamples=primary.sampleCount;row.msaaSamples=msaa?.sampleCount??0;row.auxiliary=!!data.msaaTexture;
      row.actualSize=[primary.width,primary.height];row.reallocated=previousPrimary!==primary;previousPrimary=primary;
      if(mode!=='single'){
       const native=await nativeSamples(device,msaa);
       const at=x=>Array.from({length:4},(_,i)=>native[(x*4+i)*4]);
       x=Array.from({length:size},(_,i)=>i).find(i=>Math.max(...at(i))-Math.min(...at(i))>.5);
       check(x!==undefined,'No partial-coverage pixel');row.native=at(x);
       expected=mode==='unresolved'?row.native:[row.native.reduce((a,b)=>a+b,0)/4];
      }
     }
     const generation=renderer._textures.get(target.texture).generation;
     row.generationChanged=previousGeneration!==generation;previousGeneration=generation;
     coords.value.set(x,Math.floor(size/2));
     for(const [i,value] of expected.entries()){
      index.value=i;renderer.setRenderTarget(probe);quad.render(renderer);
      const pixels=await renderer.readRenderTargetPixelsAsync(probe,2,2,1,1);
      check(pixels.length===4,'Missing probe pixel');
      const actual=Array.from(pixels.slice(0,3),v=>v/255);
      row.loads.push({index:i,actual,expected:value,correct:actual.every(v=>Math.abs(v-value)<=2/255)});
     }
     row.builds=builds;row.multisampledShader=/texture_multisampled_2d/.test(shader);row.shaderCaptured=shader.length>0;
     previousMode=mode;previousSize=size;
    }catch(e){row.error=String(e.stack??e);}
    finally{row.validation=device?(await device.popErrorScope())?.message??null:null;row.glError=gl?gl.getError():0;}
    if(row.error||row.validation||row.glError)break;
   }
   renderer.debug.onNodeBuilderCreated=null;renderer.setRenderTarget(null);
   if(m){m.dispose();resources.pop();}
   target.dispose();resources.pop();
   if(device)await device.queue.onSubmittedWorkDone();else gl.finish();
   s.cleanup??=[];s.cleanup.push({format,textureTracked:renderer._textures.has(target.texture),targetTracked:renderer._textures.has(target),backendTracked:renderer.backend.has(target.texture)});
  }
 }finally{renderer.debug.onNodeBuilderCreated=null;renderer.setRenderTarget(null);for(const r of resources)r.dispose();probe?.dispose();if(device&&listener)device.removeEventListener('uncapturederror',listener);await renderer.dispose();}
}
run().catch(e=>s.error=String(e.stack??e)).finally(()=>s.ready=true);
