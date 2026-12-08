import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget, QuadMesh, HalfFloatType, UnsignedByteType, Vector2 } from 'three/webgpu';
import { textureLoad, uniform, mrt, vec3, vec4 } from 'three/tsl';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.report={ready:false,backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function nativeSamples(device,tex,depth=false){
 const code=`@group(0) @binding(0) var source: ${depth?'texture_depth_multisampled_2d':'texture_multisampled_2d<f32>'};
 @group(0) @binding(1) var<storage,read_write> result: array<vec4<f32>>;
 @compute @workgroup_size(16) fn main(@builtin(global_invocation_id) id: vec3<u32>){
  let x=id.x;
  if(x>=textureDimensions(source).x){return;}
  for(var i=0u;i<4u;i++){result[x*4u+i]=${depth?'vec4<f32>(' : ''}textureLoad(source,vec2<i32>(i32(x),i32(textureDimensions(source).y/2u)),i)${depth?')':''};}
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
  const formats=device?['rgba8','mixed']:['rgba8'];
  const modes=device?['single','resolved','unresolved']:['single','resolved'];
  const values=[[1,.25,.5],[.25,1,.75]];
  for(const format of formats)for(const depth of [false,true])for(const mode of modes){
   const samples=mode==='single'?0:4;
   const row={format,depth,mode,loads:[]};s.cases.push(row);
   const target=new RenderTarget(16,16,{count:2,samples,depthBuffer:depth,resolveColorBuffer:mode!=='unresolved',storeMultisampledColorBuffer:true,storeMultisampledDepthBuffer:true});
   resources.push(target);
   target.textures[0].name='output';target.textures[1].name='aux';
   if(format==='mixed')target.textures[1].type=HalfFloatType;
   const outputs=mrt({output:vec4(...values[0],1),aux:vec4(...values[1],1)});
   let depthTexture=null;
   if(device)device.pushErrorScope('validation');
   try{
    renderer.setRenderTarget(target);renderer.setMRT(outputs);renderer.render(scene,camera);renderer.setMRT(null);
    depthTexture=renderer._textures.get(target).depthTexture;
    row.hasDepth=depthTexture!==null;
    const native=[];let x=2;
    if(device){
     row.attachments=target.textures.map(texture=>{
      const data=renderer.backend.get(texture),primary=data.texture;
      return {format:primary.format,samples:primary.sampleCount,auxiliary:!!data.msaaTexture};
     });
     if(depth)row.depthSamples=renderer.backend.get(depthTexture).texture.sampleCount;
     if(samples===4){
      for(const texture of target.textures){
       const data=renderer.backend.get(texture);
       native.push(await nativeSamples(device,data.msaaTexture??data.texture));
      }
      const at=(data,x)=>Array.from({length:4},(_,i)=>data.slice((x*4+i)*4,(x*4+i)*4+3));
      x=Array.from({length:16},(_,i)=>i).find(i=>Math.max(...at(native[0],i).map(v=>v[0]))-Math.min(...at(native[0],i).map(v=>v[0]))>.5);
      check(x!==undefined,'No partial-coverage pixel');
      row.native=native.map(data=>at(data,x));
      for(let i=0;i<4;i++){
       const covered=row.native[0][i][0]>.5;
       for(let j=0;j<2;j++)check(row.native[j][i].every((v,k)=>Math.abs(v-(covered?values[j][k]:0))<=2/255),'Native MRT coverage or value mismatch');
      }
     }
    }
    const coords=uniform(new Vector2(x,8),'ivec2'),index=uniform(0,'int');
    const first=textureLoad(target.textures[0],coords,index).rgb,second=textureLoad(target.textures[1],coords,index).rgb;
    const expected=target.textures.map((_,j)=>mode==='unresolved'?row.native[j]:mode==='resolved'&&device?[values[j].map((_,k)=>row.native[j].reduce((n,v)=>n+v[k],0)/4)]:[values[j]]);
    const avg=(a,b)=>a.map((v,k)=>(v+b[k])/2);
    const checks=[{name:'output',node:first,expected:expected[0],multisampled:mode==='unresolved'},{name:'aux',node:second,expected:expected[1],multisampled:mode==='unresolved'},{name:'combined',node:first.add(second).mul(.5),expected:expected[0].map((v,i)=>avg(v,expected[1][i])),multisampled:mode==='unresolved'}];
    if(device&&depth){
     let depthValues=[(2-.1)/(10-.1)];
     if(samples===4){
      const raw=await nativeSamples(device,renderer.backend.get(depthTexture).texture,true);
      depthValues=Array.from({length:4},(_,i)=>raw[(x*4+i)*4]);
      for(let i=0;i<4;i++)check(Math.abs(depthValues[i]-(row.native[0][i][0]>.5?(2-.1)/(10-.1):1))<.002,'Native depth coverage mismatch');
     }
     row.nativeDepth=depthValues;
     checks.push({name:'depth',node:vec3(textureLoad(depthTexture,coords,index)),expected:depthValues.map(v=>[v,v,v]),multisampled:samples===4});
    }
    for(const entry of checks){
     const m=new MeshBasicNodeMaterial({toneMapped:false});resources.push(m);m.colorNode=entry.node;
     const quad=new QuadMesh(m);let shader='',builds=0;
     renderer.debug.onNodeBuilderCreated=builder=>{if(builder.object!==quad)return;const build=builder.build;builder.build=function(...args){const result=build.apply(this,args);shader=this.fragmentShader;builds++;return result;};};
     const group={name:entry.name,values:[]};row.loads.push(group);
     for(const [i,wanted] of entry.expected.entries()){
      index.value=i;renderer.setRenderTarget(probe);quad.render(renderer);
      const pixels=await renderer.readRenderTargetPixelsAsync(probe,2,2,1,1);
      const actual=Array.from(pixels.slice(0,3),v=>v/255);
      group.values.push({index:i,actual,expected:wanted,correct:actual.length===3&&actual.every((v,k)=>Math.abs(v-wanted[k])<=2/255)});
     }
     group.builds=builds;group.multisampledShader=/texture_(?:depth_)?multisampled_2d/.test(shader);group.expectedMultisampled=entry.multisampled;group.shaderCaptured=shader.length>0;
     renderer.debug.onNodeBuilderCreated=null;m.dispose();resources.pop();
    }
   }catch(e){row.error=String(e.stack??e);}
   finally{renderer.setMRT(null);renderer.debug.onNodeBuilderCreated=null;row.validation=device?(await device.popErrorScope())?.message??null:null;row.glError=gl?gl.getError():0;}
   renderer.setRenderTarget(null);target.dispose();resources.splice(resources.indexOf(target),1);
   if(device)await device.queue.onSubmittedWorkDone();else gl.finish();
   row.remaining=[target,...target.textures,...(depthTexture?[depthTexture]:[])].filter(v=>renderer._textures.has(v)||renderer.backend.has(v)).length;
  }
 }finally{renderer.debug.onNodeBuilderCreated=null;renderer.setRenderTarget(null);for(const r of resources)r.dispose();probe?.dispose();if(device&&listener)device.removeEventListener('uncapturederror',listener);await renderer.dispose();}
}
run().catch(e=>s.error=String(e.stack??e)).finally(()=>s.ready=true);
