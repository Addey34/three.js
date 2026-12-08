import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { WebGPURenderer, MeshNormalMaterial, MeshNormalNodeMaterial, MeshBasicMaterial, MeshBasicNodeMaterial, Mesh, InstancedMesh, Matrix4, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';

const p=new URLSearchParams(location.search);
const backend=p.get('backend'),relative=p.get('relative')==='true';
const s=window.lab014={ready:false,phase:'init',backend,relative,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const classic=backend==='classic';
 const renderer=classic?new WebGLRenderer({antialias:false}):new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target;
 const geometries=[],materials=[],instances=[];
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
  renderer.setSize(64,64,false);renderer.setClearColor(0x000000,1);
  target=classic?new WebGLRenderTarget(64,64,{depthBuffer:false}):new RenderTarget(64,64,{depthBuffer:false});
  const camera=new OrthographicCamera(-3,3,3,-3,0.1,10);camera.position.z=2;
  const weights=[[0,0],[1,0],[0,1],[0.25,0.5],[0.75,0.5],[0,0]];
  const slots=[[-2,1],[0,1],[2,1],[-2,-1],[0,-1],[2,-1]];
  // Two independent instanced objects (two rows each), then two ordinary meshes.
  const permutations=[0,1,2,3,4,0];
  const weightsFor=(frame,slot)=>weights[(frame+permutations[slot])%weights.length];
  const cases=[['N',3,'normal'],['C',4,'color'],['PNC',4,'normal'],['PNC',4,'color']];
  const seen=new Set();
  s.cases=[];
  for(let cycle=0;cycle<4;cycle++){
   for(const [mask,channels,probe] of cases){
    const row={cycle,mask,channels,probe,references:[],frames:[]};s.cases.push(row);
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
     if(classic){pixels=new Uint8Array(64*64*4);renderer.readRenderTargetPixels(target,0,0,64,64,pixels);}
     else pixels=await renderer.readRenderTargetPixelsAsync(target,0,0,64,64);
     renderer.setRenderTarget(null);
     check(pixels.length===64*64*4,'Unexpected pixel layout');
     return pixels;
    };
    s.phase=cycle+'-'+mask+'-'+channels+'-'+probe;
    const refs=[];
    function centers(pixels){
     return slots.map(([x,y])=>{
      // Readback origin differs by backend; the full-image comparison is authoritative.
      const k=(Math.floor((y+3)*64/6)*64+Math.floor((x+3)*64/6))*4;
      return Array.from(pixels.slice(k,k+4));
     });
    }
    for(let i=0;i<weights.length;i++){
     const scene=new Scene();
     slots.forEach(([x,y],j)=>{
      const {mesh}=make(weightsFor(i,j),false);
      mesh.position.set(x,y,0);scene.add(mesh);
     });
     const pixels=await render(scene);
     refs.push(pixels);row.references.push(centers(pixels));
    }
    check(refs[1].some((v,j)=>Math.abs(v-refs[0][j])>10),'References must visibly change');
    check(!gl||gl.getError()===0,'Reference GL error');
    row.texturesBefore=renderer.info.memory.textures;
    const template=make([0,0],true).mesh;
    check(template.morphTargetInfluences?.length===2,'Expected two morph influences');
    const actual=new Scene();
    const groups=[0,1].map(group=>{
     const mesh=new InstancedMesh(template.geometry,template.material,2);
     instances.push(mesh);mesh.frustumCulled=false;
     for(let j=0;j<2;j++){
      const [x,y]=slots[group*2+j];
      mesh.setMatrixAt(j,new Matrix4().makeTranslation(x,y,0));
      template.morphTargetInfluences[0]=0;template.morphTargetInfluences[1]=0;
      mesh.setMorphAt(j,template);
     }
     mesh.instanceMatrix.needsUpdate=true;
     mesh.morphTexture.needsUpdate=true;
     actual.add(mesh);return mesh;
    });
    const ordinary=[4,5].map(j=>{
     const mesh=new Mesh(template.geometry,template.material);
     mesh.frustumCulled=false;mesh.position.set(...slots[j],0);
     actual.add(mesh);return mesh;
    });
    const influenceTextures=groups.map(mesh=>mesh.morphTexture);
    row.influenceIds=influenceTextures.map(t=>t.uuid);
    row.influenceDisposals=0;
    for(const texture of influenceTextures){
     check(!seen.has(texture.uuid),'Unexpected reused influence texture');
     seen.add(texture.uuid);
     texture.addEventListener('dispose',()=>row.influenceDisposals++);
    }
    check(groups[0].morphTexture!==groups[1].morphTexture,'Morph influence textures must be independent');
    check([...groups,...ordinary].every(m=>m.geometry===template.geometry&&m.material===template.material),'Shared resources required');
    for(let i=0;i<weights.length;i++){
     const f={frame:i,weights:slots.map((_,j)=>weightsFor(i,j))};row.frames.push(f);
     if(device)device.pushErrorScope('validation');
     try{
      groups.forEach((mesh,group)=>{
       for(let j=0;j<2;j++){
        const w=f.weights[group*2+j];
        template.morphTargetInfluences[0]=w[0];template.morphTargetInfluences[1]=w[1];
        mesh.setMorphAt(j,template);
       }
       mesh.morphTexture.needsUpdate=true;
      });
      ordinary.forEach((mesh,j)=>{
       mesh.morphTargetInfluences[0]=f.weights[j+4][0];
       mesh.morphTargetInfluences[1]=f.weights[j+4][1];
      });
      const pixels=await render(actual);
      f.centers=centers(pixels);f.mismatchedPixels=0;
      for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-refs[i][k+j])>2))f.mismatchedPixels++;
      f.correct=f.mismatchedPixels===0;
     }catch(e){f.error=String(e.stack??e);}
     finally{
      renderer.setRenderTarget(null);
      f.validation=device?(await device.popErrorScope())?.message??null:null;
      f.glError=gl?gl.getError():0;
     }
    }
    // Record the renderer's live texture count across the two ownership boundaries.
    row.texturesActive=renderer.info.memory.textures;
    for(const mesh of instances.splice(0))mesh.dispose();
    row.texturesAfterInstances=renderer.info.memory.textures;
    row.instancesReleased=groups.every(mesh=>mesh.morphTexture===null);
    template.geometry.dispose();
    row.texturesAfterGeometry=renderer.info.memory.textures;
    for(const g of geometries.splice(0))if(g!==template.geometry)g.dispose();
    for(const m of materials.splice(0))m.dispose();
    row.texturesAfterCleanup=renderer.info.memory.textures;
    row.cleanupGlError=gl?gl.getError():0;
   }
  }
 }finally{
  renderer.setRenderTarget(null);
  for(const mesh of instances)mesh.dispose();
  for(const g of geometries)g.dispose();
  for(const m of materials)m.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
