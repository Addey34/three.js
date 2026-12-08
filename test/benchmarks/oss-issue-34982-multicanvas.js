import { WebGPURenderer, CanvasTarget, DepthTexture, MeshBasicNodeMaterial, PlaneGeometry, Mesh, Scene, PerspectiveCamera, OrthographicCamera } from 'three/webgpu';
import { uv, vec3, viewportTexture, viewportDepthTexture, linearDepth, screenUV } from 'three/tsl';

const params=new URLSearchParams(location.search);
const mode=params.get('mode'),antialias=params.get('aa')==='1';
const s=window.report={ready:false,mode,antialias,rows:[],controls:[],gpuErrors:[]};
const check=(v,m)=>{if(!v)throw Error(m);};
const stages=[
 {order:[0,1,2],sizes:[[48,32],[48,32],[64,40]],offset:0},
 {order:[2,1,0],sizes:[[48,32],[48,32],[64,40]],offset:.75},
 {order:[1,0,2],sizes:[[48,32],[64,40],[64,40]],offset:-.5}
];
const configs=[{x:-3,z:3,ortho:false},{x:3,z:7,ortho:true},{x:0,z:5,ortho:false}];
const raf=fn=>new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{resolve(fn());}catch(e){reject(e);}}));
const srgb=v=>Math.round(255*(v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055));

function makeScene(){
 const scene=new Scene(),geometry=new PlaneGeometry(24,24);
 const backdrop=new MeshBasicNodeMaterial({toneMapped:false});
 const overlay=new MeshBasicNodeMaterial({toneMapped:false,transparent:true,depthWrite:false,depthTest:false});
 backdrop.colorNode=vec3(uv().x,uv().y,.75);
 const color=viewportTexture(),depthSource=new DepthTexture(),depth=viewportDepthTexture(screenUV,null,depthSource),linear=linearDepth(depth);
 overlay.colorNode=mode==='color'?vec3(color.r,color.g,.25):mode==='depth'?vec3(linear,linear,.25):vec3(color.r,linear,.25);
 const back=new Mesh(geometry,backdrop),front=new Mesh(geometry,overlay);
 back.renderOrder=0;front.renderOrder=10;front.position.z=.5;scene.add(back,front);
 return {scene,dispose(){color.dispose();depth.dispose();color.defaultFramebuffer.dispose();depthSource.dispose();geometry.dispose();backdrop.dispose();overlay.dispose();}};
}

function makeTarget(){
 const canvas=document.createElement('canvas');document.body.appendChild(canvas);
 return new CanvasTarget(canvas);
}
function makeCamera(id){
 const config=configs[id];
 return config.ortho?new OrthographicCamera(-3,3,2,-2,.1,20):new PerspectiveCamera(50,1,.1,20);
}
function configure(view,id,stage){
 const [w,h]=stage.sizes[id],config=configs[id];
 const {target,camera}=view;
 if(target.domElement.width!==w||target.domElement.height!==h)target.setSize(w,h);
 const aspect=w/h;
 if(camera.isOrthographicCamera){camera.left=-2*aspect;camera.right=2*aspect;camera.top=2;camera.bottom=-2;}
 else camera.aspect=aspect;
 camera.position.set(config.x+stage.offset,0,config.z+stage.offset);
 camera.updateProjectionMatrix();camera.updateMatrixWorld();
}
const scratch=document.createElement('canvas'),ctx=scratch.getContext('2d',{willReadFrequently:true});
function capture(renderer,scene,target,camera){
 renderer.setCanvasTarget(target);renderer.render(scene,camera);
 const canvas=target.domElement,w=canvas.width,h=canvas.height;
 scratch.width=w;scratch.height=h;ctx.drawImage(canvas,0,0);
 return {w,h,data:new Uint8Array(ctx.getImageData(0,0,w,h).data)};
}
function stats(image){
 const {w,h,data}=image,i=(Math.floor(h/2)*w+Math.floor(w/2))*4;
 let canary=0,opaque=0;
 for(let p=0;p<data.length;p+=4){if(Math.abs(data[p+2]-srgb(.25))<=3)canary++;if(data[p+3]===255)opaque++;}
 return {center:Array.from(data.slice(i,i+4)),canary,opaque,pixels:w*h};
}
function diff(a,b){
 check(a.w===b.w&&a.h===b.h,'Image sizes differ');
 let bad=0,maxDelta=0,channels=0;
 for(let i=0;i<a.data.length;i+=4){let pixelBad=false;for(let j=0;j<4;j++){const d=Math.abs(a.data[i+j]-b.data[i+j]);maxDelta=Math.max(maxDelta,d);if(d>2){channels++;pixelBad=true;}}if(pixelBad)bad++;}
 return {bad,maxDelta,channels,pixels:a.w*a.h};
}
async function withRenderer(fn){
 const renderer=new WebGPURenderer({antialias,alpha:false});
 await renderer.init();
 const device=renderer.backend.device;
 check(renderer.backend.isWebGPUBackend===true,'Native WebGPU required');
 const adapter=device.adapterInfo;
 check(adapter.vendor.toLowerCase()==='nvidia'&&!adapter.isFallbackAdapter,'Physical NVIDIA required');
 s.adapter={vendor:adapter.vendor,architecture:adapter.architecture,isFallbackAdapter:adapter.isFallbackAdapter};
 const listener=e=>s.gpuErrors.push(e.error.message);device.addEventListener('uncapturederror',listener);device.pushErrorScope('validation');
 const original=renderer.getCanvasTarget(),targets=[],scene=makeScene();
 renderer.setClearColor(0,1);
 let error;
 try{
  await fn(renderer,scene.scene,()=>{const t=makeTarget();targets.push(t);return t;});
  await device.queue.onSubmittedWorkDone();
 }finally{
  renderer.setCanvasTarget(original);
  for(const t of targets){t.dispose();t.domElement.remove();}
  scene.dispose();
  await device.queue.onSubmittedWorkDone();
  error=await device.popErrorScope();if(error)s.gpuErrors.push(error.message);
  device.removeEventListener('uncapturederror',listener);
  await renderer.dispose();
 }
}

async function run(){
 const refs=stages.map(()=>[]);
 for(let id=0;id<3;id++){
  await withRenderer(async(renderer,scene,target)=>{
   const view={target:target(),camera:makeCamera(id)};
   for(const [phase,stage] of stages.entries()){
    configure(view,id,stage);
    const image=await raf(()=>capture(renderer,scene,view.target,view.camera));
    refs[phase][id]=image;
    const metrics=stats(image);
    const expectedDepth=srgb((configs[id].z+stage.offset-.1)/19.9);
    s.controls.push({phase,id,kind:'reference',...metrics,expectedDepth});
    check(metrics.canary===metrics.pixels&&metrics.opaque===metrics.pixels,'Invalid reference canary or alpha: '+JSON.stringify(metrics));
    if(mode!=='color')check(Math.abs(metrics.center[1]-expectedDepth)<=3,'Reference depth differs from CPU: '+JSON.stringify({metrics,expectedDepth}));
   }
  });
 }
 for(let phase=0;phase<2;phase++){
  const result=diff(refs[phase][0],refs[phase][1]);
  s.controls.push({phase,kind:'distinct-views',...result});check(result.bad>result.pixels*.25,'References not sufficiently distinct');
 }
 await withRenderer(async(renderer,scene,target)=>{
  const views=configs.map((_,id)=>({target:target(),camera:makeCamera(id)}));
  for(const [phase,stage] of stages.entries()){
   for(let id=0;id<3;id++)configure(views[id],id,stage);
   await raf(()=>{
    const frame=renderer._nodes.nodeFrame.frameId;
    for(const id of stage.order){
     const {target,camera}=views[id],image=capture(renderer,scene,target,camera);
     const metrics=diff(image,refs[phase][id]),actual=stats(image);
     s.rows.push({phase,id,frame,frameAfter:renderer._nodes.nodeFrame.frameId,w:image.w,h:image.h,...metrics,center:actual.center,canary:actual.canary,opaque:actual.opaque});
    }
    if(phase===0){
     const wrong=capture(renderer,scene,views[0].target,views[1].camera),wrongDiff=diff(wrong,refs[0][0]),otherDiff=diff(wrong,refs[0][1]);
     const restored=capture(renderer,scene,views[0].target,views[0].camera),restoreDiff=diff(restored,refs[0][0]);
     s.controls.push({kind:'wrong-camera',wrongDiff,otherDiff,restoreDiff,frame,frameAfter:renderer._nodes.nodeFrame.frameId});
    }
   });
  }
 });
}
run().catch(e=>s.error=String(e.stack??e)).finally(()=>s.ready=true);
