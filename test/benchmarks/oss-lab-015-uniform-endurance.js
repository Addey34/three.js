import { WebGPURenderer, MeshBasicNodeMaterial, Mesh, PlaneGeometry, Scene, OrthographicCamera, RenderTarget } from 'three/webgpu';
import { Fn, uniform, positionLocal } from 'three/tsl';
import { diffuseColor } from '../../src/nodes/core/PropertyNode.js';
import { renderGroup } from '../../src/nodes/core/UniformGroupNode.js';

const backend=new URLSearchParams(location.search).get('backend');
const s=window.lab015={ready:false,phase:'init',backend,cases:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new WebGPURenderer({antialias:false,forceWebGL:backend==='webgl'});
 let device,gl,listener,target,originalRefresh;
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

  renderer.setSize(64,32,false);renderer.setClearColor(0,1);
  target=new RenderTarget(64,32,{depthBuffer:false});
  renderer.setRenderTarget(target);
  const camera=new OrthographicCamera(-2,2,1,-1,0.1,10);camera.position.z=2;
  const pairs=[[0.5,0.75],[0.75,0.25],[0.25,0.5],[0.75,0.75],[0.5,0.75],[0.5,0.75]];
  const modes=['public-callback','shared-material-callback','ordinary-static','diffuse-value','diffuse-callback','position-rebuild','shared-render-group'];
  const read=async scene=>{
   renderer.render(scene,camera);
   const p=await renderer.readRenderTargetPixelsAsync(target,0,0,64,32);
   check(p instanceof Uint8Array&&p.length===8192,'RGBA8 expected');return p;
  };
  function add(scene,g,m,i){
   const mesh=new Mesh(g,m);mesh.frustumCulled=false;mesh.position.x=i===0?-1:1;mesh.renderOrder=i;scene.add(mesh);return mesh;
  }
  function wanted(mode,pair){return mode==='ordinary-static'?[0.5,0.5]:['diffuse-value','position-rebuild','shared-render-group'].includes(mode)?[pair[0],pair[0]]:pair;}
  function coverage(p){
   const n=[0,0];for(let y=0;y<32;y++)for(let x=0;x<64;x++)if(p[(y*64+x)*4]>128)n[x<32?0:1]++;return n;
  }
  originalRefresh=renderer._nodes.needsRefresh;
  let active=null,frame=null,renderObjects=new Set();
  renderer._nodes.needsRefresh=function(ro){
   const result=originalRefresh.call(this,ro);
   const slot=active?active.indexOf(ro.object):-1;
   if(slot>=0&&frame){renderObjects.add(ro);frame.refresh.push({slot,type:result,hasNode:ro.getMonitor().hasNode,unmonitored:ro.getMonitor().hasUnmonitoredUniforms??null});}
   return result;
  };
  for(let cycle=0;cycle<4;cycle++)for(const mode of modes){
   s.phase=cycle+':'+mode;
   const firstGeometry=geometries.length,firstMaterial=materials.length;
   const row={cycle,mode,frames:[],shaders:[],setupCalls:0,callbackCalls:0};
   const tracked=new Set();s.cases.push(row);
   const fragment=mode.startsWith('diffuse-');
   let revision=0;
   row.memoryAtStart={...renderer.info.memory};
   const refMaterial=new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});materials.push(refMaterial);
   const refs=[];
   for(const pair of pairs){
    const scene=new Scene();
    for(const [i,v] of wanted(mode,pair).entries()){
     const g=new PlaneGeometry(1,1);geometries.push(g);
     if(fragment){
      const m=new MeshBasicNodeMaterial({toneMapped:false});m.color.setRGB(v,v,v);materials.push(m);add(scene,g,m,i);
     }else{
      g.scale(v,v,v);add(scene,g,refMaterial,i);
     }
    }
    const pixels=await read(scene);
    if(!fragment)check(coverage(pixels).every((n,i)=>n===Math.round(wanted(mode,pair)[i]*16)**2),'Reference coverage mismatch');
    refs.push(pixels);
   }
   check(refs[0].some((v,i)=>Math.abs(v-refs[1][i])>2)||mode==='ordinary-static','Reference must visibly change');
   // Dispose every reference material, including the shared white material,
   // before measuring the actual scene. No reference render objects survive.
   for(const material of materials.splice(firstMaterial))material.dispose();
   for(const geometry of geometries.splice(firstGeometry))geometry.dispose();
   const gains=[];
   row.memoryBefore={...renderer.info.memory};
   function makeMaterial(index){
    const gain=uniform(0.5);gains.push(gain);
    if(mode.endsWith('callback'))gain.onObjectUpdate(({object})=>{
     row.callbackCalls++;
     if(frame)frame.callbacks.push(active.indexOf(object));
     return object.userData.gain;
    });
    if(mode==='shared-render-group')gain.setGroup(renderGroup);
    const transform=Fn(()=>{positionLocal.mulAssign(gains[index].mul(revision===1?2:1));},'void');
    class TestMaterial extends MeshBasicNodeMaterial{
     customProgramCacheKey(){return super.customProgramCacheKey()+':lab015e:'+mode+':'+index+':'+revision;}
     setupPosition(builder){row.setupCalls++;const result=super.setupPosition(builder);transform();return result;}
    }
    class FragmentMaterial extends MeshBasicNodeMaterial{
     customProgramCacheKey(){return super.customProgramCacheKey()+':lab015e:'+mode+':'+index;}
     setupDiffuseColor(builder){super.setupDiffuseColor(builder);row.setupCalls++;diffuseColor.rgb.mulAssign(gain);}
    }
    const m=['public-callback','ordinary-static'].includes(mode)?new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false}):fragment?new FragmentMaterial({color:0xffffff,toneMapped:false}):new TestMaterial({color:0xffffff,toneMapped:false});
    if(mode==='public-callback')m.positionNode=positionLocal.mul(gain);
    if(mode==='ordinary-static')m.customProgramCacheKey=function(){return MeshBasicNodeMaterial.prototype.customProgramCacheKey.call(this)+':lab015d2:ordinary';};
    materials.push(m);return m;
   }
   const scene=new Scene(),g=new PlaneGeometry(1,1);geometries.push(g);
   if(mode==='ordinary-static')g.scale(0.5,0.5,0.5);
   const m=makeMaterial(0);
   active=[add(scene,g,m,0),add(scene,g,mode==='distinct-materials'?makeMaterial(1):m,1)];
   renderer.debug.onNodeBuilderCreated=builder=>{
    if(!active?.includes(builder.object))return;
    const build=builder.build;
    builder.build=function(...args){const result=build.apply(this,args);row.shaders.push({vertex:this.vertexShader,fragment:this.fragmentShader,uniforms:['vertex','fragment'].flatMap(stage=>this.uniforms[stage].map(u=>({stage,name:u.name,type:u.type,nodeType:u.node.type,shared:u.groupNode?.shared,updateType:u.node.updateType,custom:gains.includes(u.node)})))});return result;};
   };
   for(const [i,pair] of pairs.entries()){
    const f={frame:i,values:wanted(mode,pair),refresh:[],callbacks:[]};row.frames.push(f);frame=f;renderObjects=new Set();
    if(device)device.pushErrorScope('validation');
    try{
     active.forEach((mesh,j)=>mesh.userData.gain=f.values[j]);
     if(mode==='position-rebuild'&&i===3){revision=1;gains[0]=uniform(0.5);m.needsUpdate=true;}
     if(!mode.endsWith('callback'))gains.forEach((gain,j)=>gain.value=f.values[j]/(revision===1?2:1));
     const pixels=await read(scene);
     const current=new Set();
     for(const ro of renderObjects)for(const group of ro.getBindings())for(const binding of group.bindings){
      if(binding.isUniformBuffer===true&&binding.groupNode?.shared===false)current.add(binding);
     }
     f.liveBuffers=current.size;f.liveTracked=[...current].filter(b=>renderer.info.memoryMap.has(b)).length;
     f.retiredStillTracked=[...tracked].filter(b=>!current.has(b)&&renderer.info.memoryMap.has(b)).length;
     for(const binding of current)tracked.add(binding);
     f.coverage=coverage(pixels);f.expectedCoverage=coverage(refs[i]);f.center=[(16*64+16)*4,(16*64+48)*4].map(k=>Array.from(pixels.slice(k,k+4)));f.expectedCenter=[(16*64+16)*4,(16*64+48)*4].map(k=>Array.from(refs[i].slice(k,k+4)));f.mismatchedPixels=[0,0];
     for(let k=0;k<pixels.length;k+=4)if([0,1,2,3].some(j=>Math.abs(pixels[k+j]-refs[i][k+j])>2))f.mismatchedPixels[(k/4)%64<32?0:1]++;
     f.correct=f.mismatchedPixels.every(n=>n===0);
    }catch(e){f.error=String(e.stack??e);}
    finally{
     f.validation=device?(await device.popErrorScope())?.message??null:null;
     f.glError=gl?gl.getError():0;frame=null;
    }
   }
   check(row.shaders.length===(mode==='position-rebuild'?2:1),'Unexpected compilation count: '+mode);
   check(row.frames.every(f=>f.refresh.length===2),'Expected two refresh decisions');
   check(row.frames[0].correct,'Initial render must match reference: '+mode);
   active=null;renderer.debug.onNodeBuilderCreated=null;
   row.memoryActive={...renderer.info.memory};
   row.trackedBuffers=tracked.size;
   m.dispose();
   row.remainingBuffers=[...tracked].filter(b=>renderer.info.memoryMap.has(b)).length;
   row.memoryAfterMaterial={...renderer.info.memory};
   for(const g of geometries.splice(firstGeometry))g.dispose();
   for(const material of materials.splice(firstMaterial))if(material!==m)material.dispose();
   if(device)await device.queue.onSubmittedWorkDone();else gl.finish();
   row.memoryAfterCleanup={...renderer.info.memory};
   row.cleanupError=gl?gl.getError():0;
  }
 }finally{
  if(originalRefresh)renderer._nodes.needsRefresh=originalRefresh;
  renderer.debug.onNodeBuilderCreated=null;
  renderer.setRenderTarget(null);
  for(const g of geometries)g.dispose();
  for(const m of materials)m.dispose();
  target?.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
