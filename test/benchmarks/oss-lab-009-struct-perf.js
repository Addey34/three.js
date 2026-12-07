import * as THREE from 'three/webgpu';
import { Fn, struct, uniform, vec3, vec4 } from 'three/tsl';
import NodeBuilder from '../../src/nodes/core/NodeBuilder.js';

const s=window.lab009={ready:false,error:null,phase:'init',adapter:null,backend:null,samples:[],gpuErrors:[]};
const p=new URLSearchParams(location.search);
const webgl=p.get('backend')==='webgl',kind=p.get('kind'),count=32,warmups=3,measured=8;
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:webgl});
 let device,gl,geometry,target,material,build,buildFunction,active;
 try{
  await renderer.init();
  s.backend=renderer.backend.isWebGPUBackend?'webgpu':'webgl';
  check(s.backend===(webgl?'webgl':'webgpu'),'Unexpected backend');
  renderer.setSize(16,16,false);
  if(!webgl){
   device=renderer.backend.device;
   s.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   check(s.adapter.vendor?.toLowerCase()==='nvidia'&&s.adapter.isFallbackAdapter===false&&s.adapter.architecture,'Physical NVIDIA required');
   device.addEventListener('uncapturederror',e=>s.gpuErrors.push(e.error.message));
  }else{
   gl=renderer.backend.gl;
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   s.adapter={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
   check(/nvidia/i.test(s.adapter.renderer)&&!/swiftshader|llvmpipe|software/i.test(s.adapter.renderer),'Physical NVIDIA WebGL required');
  }
  build=NodeBuilder.prototype.build;
  buildFunction=NodeBuilder.prototype.buildFunctionNode;
  NodeBuilder.prototype.build=function(){
   if(!active||this.material!==material)return build.call(this);
   const t=performance.now();
   try{return build.call(this);}
   finally{active.buildMs+=performance.now()-t;active.builds++;active.vertexLength=this.vertexShader?.length??0;active.fragmentLength=this.fragmentShader?.length??0;}
  };
  NodeBuilder.prototype.buildFunctionNode=function(node){
   if(active&&this.material===material&&node.layout?.name.startsWith('lab009Perf_'))active.calls++;
   return buildFunction.call(this,node);
  };
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  geometry=new THREE.PlaneGeometry(2,2);
  target=new THREE.RenderTarget(16,16,{depthBuffer:false});
  renderer.setRenderTarget(target);
  for(let i=0;i<warmups+measured;i++){
   s.phase='frame-'+i;
   const name='lab009Perf_'+i;
   const Params=struct({tint:'vec3',scale:'float'},'Lab009PerfParams');
   const fn=kind==='ordinary'
    ?Fn(([v,a])=>v.zyx.mul(a)).setLayout({name,type:'vec3',inputs:[{name:'v',type:'vec3'},{name:'a',type:'float'}]})
    :Fn(([v])=>v.get('tint').zyx.mul(v.get('scale'))).setLayout({name,type:'vec3',inputs:[{name:'v',type:'Lab009PerfParams'}]});
   let sum=vec3(0);
   for(let j=0;j<count;j++){
    const v=uniform(vec3(1,.5,.25)),a=uniform(1);
    const color=kind==='ordinary'?fn(v,a):fn(Params(v,a));
    sum=sum.add(color);
   }
   material=new THREE.MeshBasicNodeMaterial();
   material.fragmentNode=vec4(sum.div(count),1);
   const mesh=new THREE.Mesh(geometry,material);scene.add(mesh);
   const sample={i,warmup:i<warmups,buildMs:0,builds:0,calls:0,vertexLength:0,fragmentLength:0,pixel:null,validation:null};
   if(device)device.pushErrorScope('validation');
   try{
    active=sample;
    const t=performance.now();renderer.render(scene,camera);sample.submitMs=performance.now()-t;
    active=null;
    if(device)await device.queue.onSubmittedWorkDone();
   }finally{active=null;if(device)sample.validation=(await device.popErrorScope())?.message??null;}
   sample.pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1)).slice(0,4);
   s.samples.push(sample);
   check(sample.builds===1,'Expected a new material build for every sample: '+JSON.stringify(sample));
   check(sample.calls>=count&&sample.vertexLength>0&&sample.fragmentLength>0,'Missing layout calls or shader');
   check(!sample.validation,'GPU validation error: '+sample.validation);
   check(sample.pixel.length===4&&sample.pixel.every((v,k)=>Math.abs(v-[64,128,255,255][k])<=2),'Pixel mismatch');
   if(gl)check(gl.getError()===gl.NO_ERROR,'WebGL error');
   scene.remove(mesh);material.dispose();material=null;
  }
  check(s.gpuErrors.length===0,'Uncaptured GPU errors');
 }finally{
  if(build)NodeBuilder.prototype.build=build;
  if(buildFunction)NodeBuilder.prototype.buildFunctionNode=buildFunction;
  renderer.setRenderTarget(null);
  material?.dispose();geometry?.dispose();target?.dispose();
  await renderer.dispose();
 }
}
run().catch(e=>{s.error=String(e.stack??e);}).finally(()=>{s.phase='finished';s.ready=true;});
