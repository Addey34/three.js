import * as THREE from 'three/webgpu';
import { Fn, struct, uniform, vec3, vec4, positionLocal } from 'three/tsl';
import NodeBuilder from '../../src/nodes/core/NodeBuilder.js';

const state=window.lab009={phase:'module-loaded',ready:false,error:null,backend:null,adapter:null,lookups:[],registrations:[],gpuErrors:[],validation:null,renderError:null,pixel:null,expected:[255,128,64,255]};
const p=new URLSearchParams(location.search);
const cross=p.get('cross')==='1',webgl=p.get('backend')==='webgl',kind=p.get('kind')??'direct';
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:webgl});
 let target,geometry,material,device,lookup,register;
 try{
  state.phase='renderer-init';
  await renderer.init();
  state.phase='renderer-ready';
  state.backend=renderer.backend.isWebGPUBackend?'webgpu':'webgl';
  check(state.backend===(webgl?'webgl':'webgpu'),'Unexpected backend');
  renderer.setSize(16,16,false);
  if(!webgl){
   device=renderer.backend.device;
   state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
   check(state.adapter.vendor?.toLowerCase()==='nvidia'&&state.adapter.isFallbackAdapter===false&&state.adapter.architecture,'Physical NVIDIA required');
   device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));
  }else{
   const gl=renderer.backend.gl;
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   state.adapter={renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
   check(/nvidia/i.test(state.adapter.renderer)&&!/swiftshader|llvmpipe|software/i.test(state.adapter.renderer),'Physical NVIDIA WebGL required');
  }
  lookup=NodeBuilder.prototype.getStructTypeNode;
  register=NodeBuilder.prototype.getStructTypeFromNode;
  NodeBuilder.prototype.getStructTypeNode=function(name,stage=this.shaderStage){
   const value=lookup.call(this,name,stage);
   if(name==='Lab009Params')state.lookups.push({stage,found:value!==null,registered:Object.keys(this.types[stage]??{})});
   return value;
  };
  NodeBuilder.prototype.getStructTypeFromNode=function(node,members,name=null,stage=this.shaderStage){
   const value=register.call(this,node,members,name,stage);
   if(name==='Lab009Params')state.registrations.push({stage,name:value.name,members:members.map(m=>({name:m.name,type:m.type}))});
   return value;
  };
  state.phase='graph-creation';
  const Params=struct({tint:'vec3',scale:'float'},'Lab009Params');
  const params=Params(uniform(vec3(1,.5,.25)),uniform(1));
  const layout={name:'lab009Tinted',type:'vec3',inputs:[{name:'p',type:'Lab009Params'}]};
  const body=v=>kind==='vector'?v.get('tint').zyx.mul(v.get('scale')):v.get('tint').mul(v.get('scale'));
  const tinted=kind==='named'?Fn(({p})=>body(p)).setLayout(layout):Fn(([v])=>body(v)).setLayout(layout);
  material=new THREE.MeshBasicNodeMaterial();
  material.fragmentNode=vec4(kind==='named'?tinted({p:params}):tinted(params),1);
  if(kind==='vector')state.expected=[64,128,255,255];
  if(cross){
   const vertexParams=kind==='distinct'?Params(uniform(vec3(.25,.5,1)),uniform(1)):params;
   material.positionNode=positionLocal.add(vertexParams.get('tint').mul(0));
  }
  geometry=new THREE.PlaneGeometry(2,2);
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  scene.add(new THREE.Mesh(geometry,material));
  target=new THREE.RenderTarget(16,16,{depthBuffer:false});
  renderer.setRenderTarget(target);
  if(device)device.pushErrorScope('validation');
  try{
   state.phase='render';
   renderer.render(scene,camera);
   state.phase='queue-drain';
   if(device)await device.queue.onSubmittedWorkDone();
  }catch(e){state.renderError=String(e.stack??e);}
  finally{if(device){const err=await device.popErrorScope();state.validation=err?.message??null;}}
  if(!state.renderError&&!state.validation){
   state.phase='readback';
   try{state.pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1)).slice(0,4);}
   catch(e){state.renderError=String(e.stack??e);}
  }
 }finally{
  if(lookup)NodeBuilder.prototype.getStructTypeNode=lookup;
  if(register)NodeBuilder.prototype.getStructTypeFromNode=register;
  renderer.setRenderTarget(null);
  material?.dispose();geometry?.dispose();target?.dispose();
  state.phase='dispose';
  await renderer.dispose();
 }
}
run().catch(e=>{state.error=String(e.stack??e);}).finally(()=>{state.phase='finished';state.ready=true;});
