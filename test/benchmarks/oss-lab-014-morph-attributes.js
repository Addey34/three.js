import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { WebGPURenderer, MeshNormalMaterial, MeshNormalNodeMaterial, MeshBasicMaterial, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';

const p=new URLSearchParams(location.search);
const backend=p.get('backend'),kind=p.get('kind'),relative=p.get('relative')==='true',position=p.get('position')==='true';
const s=window.lab014={ready:false,phase:'init',backend,kind,relative,position,frames:[],references:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const classic=backend==='classic';
 const renderer=classic?new WebGLRenderer({antialias:false}):new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target;
 const geometries=[],materials=[];
 try{
  if(!classic)await renderer.init();
  check(classic?renderer.isWebGLRenderer:backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=classic?null:renderer.backend.device;
  gl=classic?renderer.getContext():renderer.backend.gl;
  if(device){
   const a=device.adapterInfo;s.adapter={vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter};
   check(a.vendor.toLowerCase()==='nvidia'&&!a.isFallbackAdapter,'Physical NVIDIA required');
   listener=e=>s.gpuErrors.push(e.error.message);device.addEventListener('uncapturederror',listener);
  }else{
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');
  }
  renderer.setSize(16,16,false);renderer.setClearColor(0x000000,1);
  target=classic?new WebGLRenderTarget(16,16,{depthBuffer:false}):new RenderTarget(16,16,{depthBuffer:false});
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const from=kind==='normal'?[0,0,1]:[0.2,0.1,0.3];
  const to=kind==='normal'?[1,0,0]:[0.7,0.6,0.1];
  const values=(v,n)=>Array.from({length:n},()=>v).flat();
  function make(weight,morphed){
   const g=new PlaneGeometry(1,1);geometries.push(g);
   const n=g.attributes.position.count;
   const a=morphed?from:from.map((v,i)=>v+(to[i]-v)*weight);
   g.setAttribute(kind,new Float32BufferAttribute(values(a,n),3));
   if(morphed){
    g.morphTargetsRelative=relative;
    if(position)g.morphAttributes.position=[new Float32BufferAttribute(relative?new Float32Array(n*3):g.attributes.position.array.slice(),3)];
    g.morphAttributes[kind]=[new Float32BufferAttribute(values(relative?to.map((v,i)=>v-from[i]):to,n),3)];
   }
   const M=kind==='normal'?(classic?MeshNormalMaterial:MeshNormalNodeMaterial):(classic?MeshBasicMaterial:MeshBasicNodeMaterial);
   const m=kind==='normal'?new M({toneMapped:false}):new M({color:0xffffff,vertexColors:true,toneMapped:false});
   materials.push(m);
   const mesh=new Mesh(g,m);mesh.frustumCulled=false;
   const scene=new Scene();scene.add(mesh);
   return {mesh,scene};
  }
  async function render(scene){
   renderer.setRenderTarget(target);renderer.render(scene,camera);
   let pixels;
   if(classic){pixels=new Uint8Array(16*16*4);renderer.readRenderTargetPixels(target,0,0,16,16,pixels);}
   else pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,16,16);
   renderer.setRenderTarget(null);
   check(pixels.length===1024,'Unexpected pixel layout');
   return pixels;
  }
  const weights=[0,0.5,1],refs=[];
  for(const w of weights){
   s.phase='reference-'+w;
   const {scene}=make(w,false);
   const pixels=await render(scene);
   refs.push(pixels);s.references.push(Array.from(pixels.slice((8*16+8)*4,(8*16+8)*4+4)));
  }
  check(s.references[0].some((v,i)=>i<3&&Math.abs(v-s.references[2][i])>10),'Reference must visibly change');
  check(!gl||gl.getError()===0,'Reference GL error');
  const actual=make(0,true);
  if(!classic){
   // Observe the actual material build without compiling a second pipeline.
   s.shaders=[];
   renderer.debug.onNodeBuilderCreated=builder=>{
    if(builder.object!==actual.mesh)return;
    const build=builder.build;
    builder.build=function(...args){
     const result=build.apply(this,args);
     s.shaders.push({vertex:this.vertexShader,fragment:this.fragmentShader});
     return result;
    };
   };
  }
  check(actual.mesh.morphTargetInfluences?.length===1,'Expected one morph influence');
  for(let i=0;i<weights.length;i++){
   const w=weights[i];s.phase='morph-'+w;
   const f={weight:w};s.frames.push(f);
   if(device)device.pushErrorScope('validation');
   try{
    actual.mesh.morphTargetInfluences[0]=w;
    const pixels=await render(actual.scene);
    f.center=Array.from(pixels.slice((8*16+8)*4,(8*16+8)*4+4));
    f.mismatchedPixels=0;
    for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-refs[i][k+j])>2))f.mismatchedPixels++;
    f.correct=f.mismatchedPixels===0;
   }catch(e){f.error=String(e.stack??e);}
   finally{
    renderer.setRenderTarget(null);
    f.validation=device?(await device.popErrorScope())?.message??null:null;
    f.glError=gl?gl.getError():0;
   }
   if(f.error||f.validation||f.glError)break;
  }
 }finally{
  renderer.setRenderTarget(null);
  for(const g of geometries)g.dispose();
  for(const m of materials)m.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
