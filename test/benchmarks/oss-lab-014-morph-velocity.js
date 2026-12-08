import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, InstancedMesh, Matrix4, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { mrt, output, velocity, vec4 } from 'three/tsl';

const p=new URLSearchParams(location.search);
const backend=p.get('backend'),relative=p.get('relative')==='true',instanced=p.get('instanced')==='true';
const s=window.lab014={ready:false,phase:'init',backend,relative,instanced,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target;
 const geometries=[],materials=[],instances=[];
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

  renderer.setSize(64,32,false);renderer.setClearColor(0x000000,1);
  target=new RenderTarget(64,32,{count:2,depthBuffer:false});
  target.textures[0].name='output';target.textures[1].name='velocity';
  const mrtNode=mrt({output,velocity:vec4(velocity.mul(0.5).add(0.5),0,1)});
  const camera=new OrthographicCamera(-3,3,1,-1,0.1,10);camera.position.z=2;
  const slots=[-1.5,1.5],delta=[[0.18,0.12],[-0.12,0.16]];
  const sequences=[
   [[0,0],[0,0]],[[1,0],[0,1]],[[1,0],[0,1]],
   [[0.25,0.5],[0.75,0.5]],[[0,1],[1,0]],[[0,0],[0,0]],[[0,0],[0,0]]
  ];
  for(const mask of ['P','NC','PNC']){
   s.phase=mask;
   const row={mask,frames:[]};s.cases.push(row);
   const geometry=new PlaneGeometry(1,1);geometries.push(geometry);
   const n=geometry.attributes.position.count;
   geometry.morphTargetsRelative=relative;
   const pos=Array.from(geometry.attributes.position.array);
   const normal=Array.from(geometry.attributes.normal.array);
   const color=Array.from({length:n},()=>[0.3,0.4,0.5]).flat();
   geometry.setAttribute('color',new Float32BufferAttribute(color,3));
   if(mask.includes('P'))geometry.morphAttributes.position=delta.map(d=>new Float32BufferAttribute(pos.map((v,k)=>(relative?0:v)+(d[k%3]??0)),3));
   if(mask.includes('N'))geometry.morphAttributes.normal=[[0.6,0,0.8],[0,0.6,0.8]].map(d=>new Float32BufferAttribute(normal.map((v,k)=>relative?d[k%3]-v:d[k%3]),3));
   if(mask.includes('C'))geometry.morphAttributes.color=[[0.8,0.2,0.2],[0.2,0.8,0.2]].map(d=>new Float32BufferAttribute(color.map((v,k)=>relative?d[k%3]-v:d[k%3]),3));
   const material=new MeshBasicNodeMaterial({color:0xffffff,vertexColors:true,toneMapped:false});materials.push(material);
   const scene=new Scene(),template=new Mesh(geometry,material);
   check(template.morphTargetInfluences.length===2,'Expected two morph targets');
   const meshes=[];
   if(instanced){
    const mesh=new InstancedMesh(geometry,material,2);instances.push(mesh);
    mesh.frustumCulled=false;
    slots.forEach((x,i)=>{mesh.setMatrixAt(i,new Matrix4().makeTranslation(x,0,0));mesh.setMorphAt(i,template);});
    mesh.instanceMatrix.needsUpdate=true;mesh.morphTexture.needsUpdate=true;scene.add(mesh);meshes.push(mesh);
   }else{
    slots.forEach(x=>{const mesh=new Mesh(geometry,material);mesh.position.x=x;mesh.frustumCulled=false;scene.add(mesh);meshes.push(mesh);});
   }
   function apply(weights){
    if(instanced){
     weights.forEach((w,i)=>{template.morphTargetInfluences[0]=w[0];template.morphTargetInfluences[1]=w[1];meshes[0].setMorphAt(i,template);});
     meshes[0].morphTexture.needsUpdate=true;
    }else weights.forEach((w,i)=>{meshes[i].morphTargetInfluences[0]=w[0];meshes[i].morphTargetInfluences[1]=w[1];});
   }
   function expected(current,previous){
    if(!mask.includes('P'))return [0,0];
    return [0,1].map(k=>((current[0]-previous[0])*delta[0][k]+(current[1]-previous[1])*delta[1][k])/(k===0?3:1));
   }
   for(let i=0;i<sequences.length;i++){
    const current=sequences[i],previous=sequences[Math.max(0,i-1)];
    const f={frame:i,weights:current,probes:[],correct:false};row.frames.push(f);
    await new Promise((resolve,reject)=>{
     // Render exactly once in a fresh renderer animation frame. Keep the loop idle during asynchronous readback.
     let entered=false;
     renderer.setAnimationLoop(()=>{
      if(entered)return;
      entered=true;
      (async()=>{
       await renderer.setAnimationLoop(null);
       if(device)device.pushErrorScope('validation');
       try{
        apply(current);renderer.setRenderTarget(target);renderer.setMRT(mrtNode);
        renderer.render(scene,camera);
        const pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,64,32,1);
        check(pixels instanceof Uint8Array&&pixels.length===64*32*4,'Expected RGBA8 velocity readback');
        slots.forEach((x,j)=>{
         const e=expected(current[j],previous[j]),encoded=e.map(v=>Math.round((v*0.5+0.5)*255));
         const centerX=Math.floor((x+3)*64/6);
         for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const k=((16+dy)*64+centerX+dx)*4;
          const got=Array.from(pixels.slice(k,k+4));
          f.probes.push({slot:j,dx,dy,expected:encoded,got,correct:Math.abs(got[0]-encoded[0])<=2&&Math.abs(got[1]-encoded[1])<=2&&got[2]<=2&&got[3]>=253});
         }
        });
        f.correct=f.probes.length===18&&f.probes.every(q=>q.correct);
       }catch(e){f.error=String(e.stack??e);}
       finally{
        renderer.setMRT(null);renderer.setRenderTarget(null);
        f.validation=device?(await device.popErrorScope())?.message??null:null;
        f.glError=gl?gl.getError():0;
       }
      })().then(resolve,reject);
     }).catch(reject);
    });
   }
   for(const mesh of instances.splice(0))mesh.dispose();
   for(const g of geometries.splice(0))g.dispose();
   for(const m of materials.splice(0))m.dispose();
  }
 }finally{
  await renderer.setAnimationLoop(null);
  renderer.setMRT(null);renderer.setRenderTarget(null);
  for(const mesh of instances)mesh.dispose();
  for(const g of geometries)g.dispose();
  for(const m of materials)m.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
