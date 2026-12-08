import { WebGPURenderer, MeshNormalNodeMaterial, Mesh, PlaneGeometry, Float32BufferAttribute, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { Fn, uniform, vec3, property, normalLocal, positionLocal } from 'three/tsl';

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

  renderer.setSize(32,32,false);renderer.setClearColor(0,1);
  target=new RenderTarget(32,32,{depthBuffer:false});
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const read=async scene=>{
   renderer.setRenderTarget(target);renderer.render(scene,camera);
   const p=await renderer.readRenderTargetPixelsAsync(target,0,0,32,32);
   renderer.setRenderTarget(null);check(p.length===4096,'RGBA8 expected');return p;
  };
  for(const control of [true,false]){
   s.phase='control-'+control;
   const row={control,frames:[],shaders:[],setupCalls:0};s.cases.push(row);
   // Each value gets a fresh shader/material. This isolates compile-time
   // dependency analysis from uniform refresh and material reuse.
   function make(value,actual,index){
    const gain=uniform(value);
    const base=property('float','labPositionFlowBase');
    const unused=property('float','labPositionFlowUnused');
    const apply=Fn(()=>{
     base.assign(gain);
     unused.assign(0.125);
     if(control)positionLocal.mulAssign(base);
     normalLocal.mulAssign(base);
     normalLocal.addAssign(vec3(0.5,0,0));
    },'void');
    class TestMaterial extends MeshNormalNodeMaterial{
     static get type(){return control?'LabPositionFlowControlMaterial':'LabPositionFlowNormalMaterial';}
     customProgramCacheKey(){return super.customProgramCacheKey()+':lab-position-flow:'+control+':'+index;}
     setupPosition(builder){
      row.setupCalls++;
      const result=super.setupPosition(builder);
      apply();
      return result;
     }
    }
    const g=new PlaneGeometry(1,1);geometries.push(g);
    if(!actual){
     const n=g.attributes.position.count;
     g.setAttribute('normal',new Float32BufferAttribute(Array.from({length:n},()=>[0.5,0,value]).flat(),3));
     if(control)g.scale(value,value,value);
    }
    const m=actual?new TestMaterial({toneMapped:false}):new MeshNormalNodeMaterial({toneMapped:false});
    materials.push(m);const mesh=new Mesh(g,m);mesh.frustumCulled=false;
    const scene=new Scene();scene.add(mesh);return {scene,mesh};
   }
   const refs=[];
   for(const v of [0.5,0.75,0.25,0.5])refs.push(await read(make(v,false).scene));
   check(refs[0].some((v,i)=>Math.abs(v-refs[1][i])>10),'Reference must change');
   const keys=new Set();
   for(const [i,v] of [0.5,0.75,0.25,0.5].entries()){
    const f={value:v};row.frames.push(f);
    if(device)device.pushErrorScope('validation');
    try{
     const actual=make(v,true,i);
     const key=actual.mesh.material.customProgramCacheKey();
     check(!keys.has(key),'Each case needs a distinct material cache key');keys.add(key);
     const before=row.shaders.length;
     renderer.debug.onNodeBuilderCreated=builder=>{
      if(builder.object!==actual.mesh)return;
      const build=builder.build;
      builder.build=function(...args){
       const result=build.apply(this,args);row.shaders.push(this.vertexShader);return result;
      };
     };
     const pixels=await read(actual.scene);
     check(row.shaders.length===before+1,'Expected one fresh vertex shader per value');
     f.center=Array.from(pixels.slice((16*32+16)*4,(16*32+16)*4+4));
     f.expected=Array.from(refs[i].slice((16*32+16)*4,(16*32+16)*4+4));
     f.mismatchedPixels=0;
     for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-refs[i][k+j])>2))f.mismatchedPixels++;
     f.correct=f.mismatchedPixels===0;
    }catch(e){f.error=String(e.stack??e);}
    finally{
     renderer.setRenderTarget(null);
     f.validation=device?(await device.popErrorScope())?.message??null:null;
     f.glError=gl?gl.getError():0;
    }
   }
   check(row.setupCalls===4,'Expected four custom setupPosition executions');
   check(row.shaders.length===4,'Expected four vertex captures');
   row.shaderChecks=row.shaders.map(shader=>({baseAssigned:/\blabPositionFlowBase\s*=/.test(shader),baseUsed:/normalLocal\s*=\s*\(\s*normalLocal\s*\*[^;]*labPositionFlowBase/.test(shader),unusedAssigned:/\blabPositionFlowUnused\s*=/.test(shader)}));
   renderer.debug.onNodeBuilderCreated=null;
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
