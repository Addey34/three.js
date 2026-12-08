import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { WebGPURenderer, MeshNormalMaterial, MeshNormalNodeMaterial, MeshBasicMaterial, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';

const p=new URLSearchParams(location.search);
const backend=p.get('backend'),relative=p.get('relative')==='true';
const s=window.lab014={ready:false,phase:'init',backend,relative,cases:[],gpuErrors:[]};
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
  const weights=[[0,0],[1,0],[0,1],[0.25,0.5],[0.75,0.5],[0,0]];
  const masks=['P','N','C','PN','PC','NC','PNC'];
  s.cases=[];
  for(const mask of masks)for(const channels of mask.includes('C')?[3,4]:[3]){
   const probes=mask.includes('C')?(mask.includes('N')?['normal','color']:['color']):['normal'];
   for(const probe of probes){
    const row={mask,channels,probe,references:[],frames:[]};s.cases.push(row);
    function make(w,morphed){
     const g=new PlaneGeometry(1,1);geometries.push(g);
     const n=g.attributes.position.count;
     const attrs={
      position:{base:Array.from(g.attributes.position.array),size:3},
      normal:{base:Array.from({length:n},(_,i)=>[0.04*i,0,1]).flat(),size:3},
      color:{base:Array.from({length:n},(_,i)=>[0.15+0.06*i,0.32,0.58,0.75].slice(0,channels)).flat(),size:channels}
     };
     const code={position:'P',normal:'N',color:'C'};
     for(const [name,{base,size}] of Object.entries(attrs)){
      const targets=[0,1].map(t=>base.map((v,k)=>{
       const i=Math.floor(k/size),j=k%size;
       if(name==='position')return v+([ [0.19,0.07,0],[ -0.07,0.23,0] ][t][j]);
       if(name==='normal')return [[0.8,0.15,0.55],[0.1,0.85,0.5]][t][j]+(j===0?i*0.025:0);
       return [[0.68,0.16,0.32,0.35],[0.26,0.72,0.2,0.58]][t][j]+(j===0?i*0.025:0);
      }));
      const active=mask.includes(code[name]);
      const baked=base.map((v,k)=>active?v+w[0]*(targets[0][k]-v)+w[1]*(targets[1][k]-v):v);
      g.setAttribute(name,new Float32BufferAttribute(morphed?base:baked,size));
      if(morphed&&active)g.morphAttributes[name]=targets.map(a=>new Float32BufferAttribute(relative?a.map((v,k)=>v-base[k]):a,size));
     }
     g.morphTargetsRelative=relative;
     const M=probe==='normal'?(classic?MeshNormalMaterial:MeshNormalNodeMaterial):(classic?MeshBasicMaterial:MeshBasicNodeMaterial);
     const m=probe==='normal'?new M({toneMapped:false}):new M({color:0xffffff,vertexColors:true,toneMapped:false,transparent:channels===4,depthWrite:false});
     materials.push(m);
     const mesh=new Mesh(g,m);mesh.frustumCulled=false;
     const scene=new Scene();scene.add(mesh);
     return {mesh,scene};
    }
    const render=async scene=>{
     renderer.setRenderTarget(target);renderer.render(scene,camera);
     let pixels;
     if(classic){pixels=new Uint8Array(1024);renderer.readRenderTargetPixels(target,0,0,16,16,pixels);}
     else pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,16,16);
     renderer.setRenderTarget(null);
     check(pixels.length===1024,'Unexpected pixel layout');
     return pixels;
    };
    s.phase=mask+'-'+channels+'-'+probe;
    const refs=[];
    for(const w of weights){
     const pixels=await render(make(w,false).scene);
     refs.push(pixels);
     row.references.push(Array.from(pixels.slice(544,548)));
    }
    check([1,2].every(i=>refs[i].some((v,j)=>Math.abs(v-refs[0][j])>10)),'Both targets must visibly change the reference');
    check(!gl||gl.getError()===0,'Reference GL error');
    const actual=make([0,0],true);
    check(actual.mesh.morphTargetInfluences?.length===2,'Expected two morph influences');
    for(let i=0;i<weights.length;i++){
     const w=weights[i],f={weights:w};row.frames.push(f);
     if(device)device.pushErrorScope('validation');
     try{
      actual.mesh.morphTargetInfluences[0]=w[0];actual.mesh.morphTargetInfluences[1]=w[1];
      const pixels=await render(actual.scene);
      f.center=Array.from(pixels.slice(544,548));f.mismatchedPixels=0;
      for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-refs[i][k+j])>2))f.mismatchedPixels++;
      f.correct=f.mismatchedPixels===0;
     }catch(e){f.error=String(e.stack??e);}
     finally{
      renderer.setRenderTarget(null);
      f.validation=device?(await device.popErrorScope())?.message??null:null;
      f.glError=gl?gl.getError():0;
     }
    }
    // Release every geometry and material before the next independent case.
    for(const g of geometries.splice(0))g.dispose();
    for(const m of materials.splice(0))m.dispose();
   }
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
