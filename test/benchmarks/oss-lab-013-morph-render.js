import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { WebGPURenderer, MeshBasicNodeMaterial, MeshBasicMaterial, Mesh, InstancedMesh, PlaneGeometry, Float32BufferAttribute, Matrix4, Raycaster, Vector3, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';

const params=new URLSearchParams(location.search);
const backend=params.get('backend'),mode=params.get('mode'),relative=params.get('relative')==='true';
const s=window.lab013={ready:false,phase:'init',backend,mode,relative,frames:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const classic=backend==='classic';
 const renderer=classic?new WebGLRenderer({antialias:false}):new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,uncaptured,geometry,material,object,target;
 try{
  if(!classic)await renderer.init();
  check(classic?renderer.isWebGLRenderer:backend==='webgpu'?renderer.backend.isWebGPUBackend:renderer.backend.isWebGLBackend,'Wrong backend');
  device=classic?null:renderer.backend.device;
  gl=classic?renderer.getContext():renderer.backend.gl;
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
  renderer.setSize(64,32,false);
  renderer.setClearColor(0x000000,1);
  geometry=new PlaneGeometry(0.45,0.6);
  const position=geometry.attributes.position;
  const morph=[];
  for(let i=0;i<position.count;i++)morph.push(relative?0.8:position.getX(i)+0.8,relative?0:position.getY(i),relative?0:position.getZ(i));
  geometry.morphAttributes.position=[new Float32BufferAttribute(morph,3)];
  geometry.morphTargetsRelative=relative;
  material=classic?new MeshBasicMaterial({color:0xffffff,toneMapped:false}):new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});
  const source=new Mesh(geometry,material);
  object=new InstancedMesh(geometry,material,4);
  object.frustumCulled=false;
  for(let i=0;i<4;i++)object.setMatrixAt(i,new Matrix4().makeTranslation(-3.4+i*2,0,0));
  object.instanceMatrix.needsUpdate=true;
  const scene=new Scene(),camera=new OrthographicCamera(-4,4,2,-2,0.1,10);
  camera.position.z=2;
  scene.add(object);
  target=classic?new WebGLRenderTarget(64,32,{depthBuffer:false}):new RenderTarget(64,32,{depthBuffer:false});
  check(!classic||target.isWebGLRenderTarget===true,'Classic renderer requires WebGLRenderTarget');
  const write=(index,weight)=>{source.morphTargetInfluences[0]=weight;object.setMorphAt(index,source);};
  if(mode==='cold')object.count=2;
  write(0,0);write(1,1);
  if(mode==='full'){write(2,1);write(3,0);}
  object.count=2;
  const morphTexture=object.morphTexture;
  s.allocation={width:morphTexture.image.width,height:morphTexture.image.height,length:morphTexture.image.data.length};
  const frame=async(name,count,weights)=>{
   s.phase=name;
   object.morphTexture.needsUpdate=true;
   const f={name,count,weights,actual:[],expected:[],sameTexture:object.morphTexture===morphTexture,height:object.morphTexture.image.height};
   s.frames.push(f);
   if(device)device.pushErrorScope('validation');
   try{
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    let pixels;
    if(classic){
     pixels=new Uint8Array(64*32*4);
     renderer.readRenderTargetPixels(target,0,0,64,32,pixels);
    }else pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,64,32);
    renderer.setRenderTarget(null);
    check(pixels.length===64*32*4,'Unexpected pixel layout');
    for(let i=0;i<4;i++)for(let j=0;j<2;j++){
     const x=5+i*16+j*6,y=16,k=(y*64+x)*4;
     const pixel=Array.from(pixels.slice(k,k+4));
     f.actual.push(pixel);
     const visible=i<count&&weights[i]===j;
     f.expected.push(visible?[255,255,255,255]:[0,0,0,255]);
    }
    f.correct=f.actual.every((p,i)=>p.every((v,j)=>Math.abs(v-f.expected[i][j])<=2));
   }finally{
    f.validation=device?(await device.popErrorScope())?.message??null:null;
    f.glError=gl?gl.getError():0;
   }
   check(f.correct&&!f.validation&&!f.glError&&f.sameTexture&&f.height===4,'Morph render mismatch '+JSON.stringify(f));
   object.updateMatrixWorld(true);
   object.computeBoundingSphere();
   object.computeBoundingBox();
   f.rayChecks=[];
   for(let i=0;i<4;i++)for(let j=0;j<2;j++){
    const ray=new Raycaster(new Vector3(-3.4+i*2+j*0.8,0.07,5),new Vector3(0,0,-1));
    const hits=ray.intersectObject(object,false);
    const ids=[...new Set(hits.map(h=>h.instanceId))];
    const visible=i<count&&weights[i]===j;
    const correct=JSON.stringify(ids)===JSON.stringify(visible?[i]:[])&&hits.every(h=>h.object===object&&Math.abs(h.distance-5)<1e-6);
    f.rayChecks.push({instance:i,weight:j,visible,ids,correct});
    check(correct,'Morph render/raycast mismatch '+JSON.stringify(f.rayChecks.at(-1)));
   }
  };
  await frame('reduced-first-render',2,[0,1]);
  object.count=4;write(2,1);write(3,0);
  await frame('restore',4,[0,1,1,0]);
  object.count=1;write(0,1);write(1,0);write(2,0);write(3,1);
  await frame('inactive-update',1,[1,0,0,1]);
  object.count=4;
  await frame('restore-inactive',4,[1,0,0,1]);
  object.count=0;
  await frame('zero',0,[]);
  object.count=4;
  await frame('restore-zero',4,[1,0,0,1]);
  s.phase='cleanup';
  renderer.setRenderTarget(null);
  object.dispose();geometry.dispose();material.dispose();target.dispose();
  if(device)await device.queue.onSubmittedWorkDone();
  s.remaining=classic?null:renderer.info.memoryMap.has(morphTexture);
  check(classic||!s.remaining,'Morph texture still tracked');
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  renderer.setRenderTarget(null);
  object?.dispose();geometry?.dispose();material?.dispose();target?.dispose();
  if(device&&uncaptured)device.removeEventListener('uncapturederror',uncaptured);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
