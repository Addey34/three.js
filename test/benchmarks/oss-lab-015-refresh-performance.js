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

  renderer.setSize(64,64,false);renderer.setClearColor(0,1);
  target=new RenderTarget(64,64,{depthBuffer:false});renderer.setRenderTarget(target);
  const camera=new OrthographicCamera(-1,1,1,-1,0.1,10);camera.position.z=2;
  const sync=async()=>{if(device)await device.queue.onSubmittedWorkDone();else gl.finish();};
  const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
  const variant=new URLSearchParams(location.search).get('variant');
  const modes=['ordinary','shared','dynamic'];
  for(const count of [64,512,2048])for(const mode of modes){
   s.phase=mode+':'+count;
   const scene=new Scene(),g=new PlaneGeometry(1,1),gain=uniform(0.5);
   const transform=Fn(()=>{positionLocal.mulAssign(gain);},'void');
   if(mode==='shared')gain.setGroup(renderGroup);
   class Custom extends MeshBasicNodeMaterial{
    customProgramCacheKey(){return super.customProgramCacheKey()+':lab015f:'+mode;}
    setupPosition(builder){const result=super.setupPosition(builder);transform();return result;}
   }
   const m=mode==='ordinary'?new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false}):new Custom({color:0xffffff,toneMapped:false});
   geometries.push(g);materials.push(m);
   const side=Math.ceil(Math.sqrt(count)),size=1.6/side;
   const meshes=[];
   for(let i=0;i<count;i++){
    const mesh=new Mesh(g,m);mesh.frustumCulled=false;mesh.position.set(-0.8+(i%side+0.5)*size,-0.8+(Math.floor(i/side)+0.5)*size,0);mesh.scale.setScalar(size);mesh.renderOrder=i;scene.add(mesh);meshes.push(mesh);
   }
   const referenceScene=new Scene(),rg=new PlaneGeometry(1,1),rm=new MeshBasicNodeMaterial({color:0xffffff,toneMapped:false});
   geometries.push(rg);materials.push(rm);
   for(const mesh of meshes){const q=new Mesh(rg,rm);q.position.copy(mesh.position);q.scale.copy(mesh.scale);q.frustumCulled=false;referenceScene.add(q);}
   async function pixels(scene){renderer.render(scene,camera);return await renderer.readRenderTargetPixelsAsync(target,0,0,64,64);}
   const values=[0.5,0.75],refs=[];
   for(const v of values){rg.attributes.position.needsUpdate=true;for(const q of referenceScene.children)q.scale.setScalar(size*(mode==='ordinary'?1:v));refs.push(await pixels(referenceScene));}
   const row={count,mode,checks:[],submission:[],completion:[],refresh:[0,0,0]};s.cases.push(row);
   for(let i=0;i<2;i++){gain.value=values[i];const actual=await pixels(scene);let bad=0;for(let k=0;k<actual.length;k+=4)if([0,1,2,3].some(j=>Math.abs(actual[k+j]-refs[i][k+j])>2))bad++;row.checks.push(bad);}
   for(let i=0;i<8;i++){gain.value=values[i%2];renderer.render(scene,camera);await sync();}
   originalRefresh=renderer._nodes.needsRefresh;
   renderer._nodes.needsRefresh=function(ro){const type=originalRefresh.call(this,ro);row.refresh[type]++;return type;};
   renderer.render(scene,camera);await sync();renderer._nodes.needsRefresh=originalRefresh;originalRefresh=null;
   if(device)device.pushErrorScope('validation');
   for(let i=0;i<30;i++){gain.value=values[i%2];const start=performance.now();renderer.render(scene,camera);const submitted=performance.now();await sync();row.submission.push(submitted-start);row.completion.push(performance.now()-start);}
   row.validation=device?(await device.popErrorScope())?.message??null:null;row.glError=gl?gl.getError():0;
   row.submissionMedian=median(row.submission);row.completionMedian=median(row.completion);
   g.dispose();m.dispose();rg.dispose();rm.dispose();
  }
 }finally{
  if(originalRefresh)renderer._nodes.needsRefresh=originalRefresh;
  renderer.setRenderTarget(null);target?.dispose();
  for(const g of geometries)g.dispose();for(const m of materials)m.dispose();
  if(device&&listener)device.removeEventListener('uncapturederror',listener);await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
