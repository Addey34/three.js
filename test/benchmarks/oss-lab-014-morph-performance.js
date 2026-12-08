import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { normalViewGeometry } from '../../src/nodes/accessors/Normal.js';
const backend=new URLSearchParams(location.search).get('backend');
const s=window.lab014={ready:false,phase:'init',backend,cases:[],gpuErrors:[]};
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

  renderer.setSize(64,64,false);renderer.setClearColor(0,1);
  target=new RenderTarget(64,64,{depthBuffer:false});
  renderer.setRenderTarget(target);
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const finish=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
  const render=async(scene)=>{
   const a=performance.now();renderer.render(scene,camera);const b=performance.now();await finish();return {submit:b-a,complete:performance.now()-a};
  };
  const read=async()=>await renderer.readRenderTargetPixelsAsync(target,0,0,64,64);
  for(const segments of [16,64,128])for(const count of [2,8])for(const mask of ['P','PNC']){
   s.phase=[segments,count,mask].join(':');
   const row={segments,count,mask,samples:[]};s.cases.push(row);
   const weights=Array.from({length:count},(_,i)=>(i+1)/(count*(count+1)));
   function make(morphed){
    const g=new PlaneGeometry(1,1,segments,segments);geometries.push(g);
    const n=g.attributes.position.count;
    const attrs={position:Array.from(g.attributes.position.array),normal:Array.from(g.attributes.normal.array),color:Array.from({length:n},()=>[0.4,0.5,0.6]).flat()};
    for(const [name,base] of Object.entries(attrs)){
     const active=name==='position'||mask==='PNC';
     const targets=active?Array.from({length:count},(_,i)=>base.map((v,k)=>{
      const j=k%3;
      const d=name==='position'?[(i+1)/128,-(i+1)/256,0]:name==='normal'?[(i+1)/32,(i+1)/64,-(i+1)/128]:[(i+1)/64,-(i+1)/128,(i+1)/256];
      return v+d[j];
     })):[];
     const baked=base.map((v,k)=>active?v+targets.reduce((sum,a,i)=>sum+weights[i]*(a[k]-v),0):v);
     g.setAttribute(name,new Float32BufferAttribute(morphed?base:baked,3));
     if(morphed&&active)g.morphAttributes[name]=targets.map(a=>new Float32BufferAttribute(a,3));
    }
    const m=new MeshBasicNodeMaterial({vertexColors:true,toneMapped:false});
    m.colorNode=normalViewGeometry.mul(0.5).add(0.5);
    materials.push(m);
    const mesh=new Mesh(g,m);mesh.frustumCulled=false;
    const scene=new Scene();scene.add(mesh);
    return {scene,mesh};
   }
   const reference=make(false),actual=make(true);
   row.vertices=actual.mesh.geometry.attributes.position.count;
   row.inputMorphBytes=Object.values(actual.mesh.geometry.morphAttributes).flat().reduce((n,a)=>n+a.array.byteLength,0);
   const stride=mask==='P'?1:3,texels=row.vertices*stride;
   row.expectedPackedBytes=Math.min(texels,4096)*Math.ceil(texels/4096)*16*count;
   weights.forEach((v,i)=>actual.mesh.morphTargetInfluences[i]=v);
   check(actual.mesh.morphTargetInfluences.length===count,'Morph count');
   await render(reference.scene);const ref=await read();
   check(ref.length===64*64*4,'Reference layout');
   check(ref[(32*64+32)*4+2]>10,'Visible reference required');
   row.cold=await render(actual.scene);const pixels=await read();
   row.mismatchedPixels=0;
   for(let k=0;k<ref.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-ref[k+j])>2))row.mismatchedPixels++;
   for(let i=0;i<8;i++){actual.mesh.morphTargetInfluences[0]=weights[0]*(i%2?1:0.5);await render(actual.scene);}
   for(let i=0;i<30;i++){
    actual.mesh.morphTargetInfluences[0]=weights[0]*(i%2?1:0.5);
    row.samples.push(await render(actual.scene));
   }
   weights.forEach((v,i)=>actual.mesh.morphTargetInfluences[i]=v);
   await render(actual.scene);const last=await read();row.finalMismatch=0;
   for(let k=0;k<ref.length;k+=4)if([0,1,2,3].some(j=>Math.abs(last[k+j]-ref[k+j])>2))row.finalMismatch++;
   check(!gl||gl.getError()===0,'GL error');
   for(const g of geometries.splice(0))g.dispose();
   for(const m of materials.splice(0))m.dispose();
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
