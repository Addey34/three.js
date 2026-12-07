import * as THREE from 'three/webgpu';

const s=window.lab011={ready:false,error:null,phase:'init',frames:[]};
const p=new URLSearchParams(location.search);
const mode=p.get('mode'),operation=p.get('operation'),samples=Number(p.get('samples'));
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:true});
 let owner,target,ownedDepth,geometry,material;
 try{
  await renderer.init();
  check(renderer.backend.isWebGLBackend===true,'WebGL backend required');
  renderer.setSize(16,16,false);
  const backend=renderer.backend,gl=backend.gl;
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  s.adapter=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
  check(/nvidia/i.test(s.adapter)&&!/swiftshader|llvmpipe|software/i.test(s.adapter),'Physical NVIDIA required');
  s.extensionAvailable=!!gl.getExtension('WEBGL_multisampled_render_to_texture');
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  scene.background=new THREE.Color();
  geometry=new THREE.PlaneGeometry(2,2);
  material=new THREE.MeshBasicNodeMaterial();
  scene.add(new THREE.Mesh(geometry,material));
  owner=new THREE.RenderTarget(16,16,{samples,depthTexture:new THREE.DepthTexture(16,16)});
  renderer.setRenderTarget(owner);renderer.render(scene,camera);
  ownedDepth=new THREE.DepthTexture(16,16);
  target=new THREE.RenderTarget(16,16,{samples,depthTexture:ownedDepth});
  let bound=[],blits=0,resolves=0,active=false;
  const setFramebuffer=backend._setFramebuffer;
  backend._setFramebuffer=function(descriptor){
   const result=setFramebuffer.call(this,descriptor);
   if(descriptor.renderTarget===target)bound.push(gl.getParameter(gl.SAMPLES));
   return result;
  };
  const blit=gl.blitFramebuffer;
  gl.blitFramebuffer=function(...args){if(active)blits++;return blit.apply(this,args);};
  const resolve=backend._resolveRenderTarget;
  backend._resolveRenderTarget=function(descriptor){
   if(descriptor.renderTarget!==target)return resolve.call(this,descriptor);
   resolves++;active=true;
   try{return resolve.call(this,descriptor);}finally{active=false;}
  };
  const colors=[[1,0,0],[0,1,0],[0,0,1],[1,1,0]];
  for(let i=0;i<colors.length;i++){
   s.phase='frame-'+i;
   const shared=mode==='borrowed-cold'||(mode==='transition'&&i%2===1);
   const depth=shared?owner.depthTexture:ownedDepth;
   if(target.depthTexture!==depth)target.depthTexture=depth;
   check(depth.renderTarget===(shared?owner:target),'Depth owner mismatch');
   const extensionUsed=backend._useMultisampledExtension(target);
   const expectedSamples=shared&&!extensionUsed?0:samples;
   const expectedBlits=expectedSamples>0&&!extensionUsed?1:0;
   bound=[];blits=0;resolves=0;
   renderer.setRenderTarget(target);
   const color=new THREE.Color().setRGB(...colors[i]);
   if(operation==='clear'){
    renderer.setClearColor(color,1);renderer.clear(true,true,false);
   }else{
    material.color.copy(color);scene.background.copy(color);renderer.render(scene,camera);
   }
   const actualSamples=[...bound],actualBlits=blits,actualResolves=resolves;
   const cached=backend.get(target).msaaFrameBuffer!==undefined;
   const pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1));
   const expected=[...colors[i].map(x=>255*x),255];
   s.frames.push({i,shared,extensionUsed,expectedSamples,actualSamples,expectedBlits,blits:actualBlits,resolves:actualResolves,cached,pixel,expected,glError:gl.getError()});
   check(target.samples===samples,'Requested samples changed');
  }
  check(owner.depthTexture.renderTarget===owner,'Borrowed depth owner changed');
 }finally{
  renderer.setRenderTarget(null);
  if(target){target.depthTexture=ownedDepth;target.dispose();}
  owner?.dispose();geometry?.dispose();material?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.failedPhase=s.phase;s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
