import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget, QuadMesh, HalfFloatType, UnsignedByteType } from 'three/webgpu';
import { textureLoad, ivec2, int } from 'three/tsl';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.report={ready:false,backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function nativeSamples(device,tex){
 const code=`@group(0) @binding(0) var source: texture_multisampled_2d<f32>;
 @group(0) @binding(1) var<storage,read_write> result: array<vec4<f32>>;
 @compute @workgroup_size(16) fn main(@builtin(global_invocation_id) id: vec3<u32>){
  let x=id.x;
  for(var i=0u;i<4u;i++){result[x*4u+i]=textureLoad(source,vec2<i32>(i32(x),8),i);}
 }`;
 const size=16*4*16;
 const output=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
 const readback=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 try{
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module:device.createShaderModule({code}),entryPoint:'main'}});
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:tex.createView()},{binding:1,resource:{buffer:output}}]});
  const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(output,0,readback,0,size);device.queue.submit([encoder.finish()]);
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
  for(const format of formats)for(const mode of (device?['single','resolved','unresolved']:['single','resolved'])){
   const samples=mode==='single'?0:4,resolveColorBuffer=mode!=='unresolved';
   const row={format,mode,samples,resolveColorBuffer,loads:[]};s.cases.push(row);
   const target=new RenderTarget(16,16,{samples,resolveColorBuffer,storeMultisampledColorBuffer:true,depthBuffer:false,type:format==='rgba16f'?HalfFloatType:UnsignedByteType});resources.push(target);
   if(device)device.pushErrorScope('validation');
   try{
    renderer.setRenderTarget(target);renderer.render(scene,camera);
    let x=2,expected=[1],indices=[0];
    if(device){
     const data=renderer.backend.get(target.texture);
     const primary=data.texture,msaa=data.msaaTexture??(primary.sampleCount>1?primary:null);
     row.primarySamples=primary.sampleCount;row.msaaSamples=msaa?.sampleCount??0;row.sampleData=renderer.backend.utils.getTextureSampleData(target.texture);
     if(samples===4){
      check(msaa?.sampleCount===4,'Missing four-sample attachment');
      const native=await nativeSamples(device,msaa);
      const at=x=>Array.from({length:4},(_,i)=>native[(x*4+i)*4]);
      x=Array.from({length:16},(_,i)=>i).find(i=>Math.max(...at(i))-Math.min(...at(i))>.5);
      check(x!==undefined,'No partial-coverage pixel');row.native=at(x);row.x=x;
      if(resolveColorBuffer)expected=[row.native.reduce((a,b)=>a+b,0)/4];
      else{expected=row.native;indices=[0,1,2,3];}
     }
    }
    for(const i of indices){
     const m=new MeshBasicNodeMaterial({toneMapped:false});resources.push(m);m.colorNode=textureLoad(target.texture,ivec2(x,8),int(i)).rgb;
     const quad=new QuadMesh(m);let shader='';
     renderer.debug.onNodeBuilderCreated=builder=>{if(builder.object!==quad)return;const build=builder.build;builder.build=function(...args){const result=build.apply(this,args);shader=this.fragmentShader;return result;};};
     renderer.setRenderTarget(probe);quad.render(renderer);
     const p=await renderer.readRenderTargetPixelsAsync(probe,2,2,1,1);
     check(p.length===4,'Missing probe pixel');
     row.loads.push({index:i,actual:p[0]/255,expected:expected[i],correct:Math.abs(p[0]/255-expected[i])<=2/255,shader});
     renderer.debug.onNodeBuilderCreated=null;m.dispose();resources.pop();
    }
   }catch(e){row.error=String(e.stack??e);}
   finally{row.validation=device?(await device.popErrorScope())?.message??null:null;row.glError=gl?gl.getError():0;renderer.debug.onNodeBuilderCreated=null;}
   renderer.setRenderTarget(null);target.dispose();resources.pop();
  }
 }finally{renderer.debug.onNodeBuilderCreated=null;renderer.setRenderTarget(null);for(const r of resources)r.dispose();probe?.dispose();if(device&&listener)device.removeEventListener('uncapturederror',listener);await renderer.dispose();}
}
run().catch(e=>s.error=String(e.stack??e)).finally(()=>s.ready=true);
