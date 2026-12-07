import * as THREE from 'three/webgpu';
import { Fn, struct, uniform, vec3, vec4, positionLocal, context } from 'three/tsl';
import NodeBuilder from '../../src/nodes/core/NodeBuilder.js';

const state=window.lab009={phase:'module-loaded',ready:false,error:null,backend:null,adapter:null,lookups:[],registrations:[],gpuErrors:[],validation:null,renderError:null,pixel:null,frames:[],functionBuilds:[],expected:[255,128,64,255]};
const p=new URLSearchParams(location.search);
const cross=p.get('cross')==='1',webgl=p.get('backend')==='webgl',kind=p.get('kind')??'direct';
const check=(v,m)=>{if(!v)throw Error(m);};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false,forceWebGL:webgl});
 let target,geometry,material,device,lookup,register,buildFunction;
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
  buildFunction=NodeBuilder.prototype.buildFunctionNode;
  const ids=new WeakMap();let nextId=0;
  NodeBuilder.prototype.buildFunctionNode=function(shaderNode){
   const value=buildFunction.call(this,shaderNode);
   const name=shaderNode.layout?.name;
   if(name==='lab009Tinted'||name==='lab009Inner'){
    if(!ids.has(value))ids.set(value,++nextId);
    state.functionBuilds.push({name,stage:this.shaderStage,id:ids.get(value)});
   }
   return value;
  };
  state.phase='graph-creation';
  const Params=struct({tint:'vec3',scale:'float'},'Lab009Params');
  const layout={name:'lab009Tinted',type:'vec3',inputs:[{name:'p',type:'Lab009Params'}]};
  const inner=Fn(([v])=>v.get('tint').zyx.mul(v.get('scale'))).setLayout({...layout,name:'lab009Inner'});
  const tinted=Fn(([v])=>kind==='nested'?inner(v):v.get('tint').zyx.mul(v.get('scale'))).setLayout(layout);
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z=2;
  geometry=new THREE.PlaneGeometry(2,2);
  target=new THREE.RenderTarget(16,16,{depthBuffer:false});
  renderer.setRenderTarget(target);
  const materials=[];
  try{
   for(let frame=0;frame<3;frame++){
    state.phase='graph-'+frame;
    const values=frame===1?[.25,.5,1]:[1,.5,.25];
    const params=Params(uniform(vec3(...values)),uniform(1));
    const input=kind==='context'?context(params,{}):kind==='var'?params.toVar():params;
    material=new THREE.MeshBasicNodeMaterial();materials.push(material);
    const color=tinted(input);
    // Different fragment graphs force separate builders; the layout Fn is shared.
    material.fragmentNode=frame===1?vec4(color.mul(.5),1):vec4(color,1);
    if(cross)material.positionNode=positionLocal.add(input.get('tint').mul(0));
    const mesh=new THREE.Mesh(geometry,material);scene.add(mesh);
    const expected=values.slice().reverse().map(v=>Math.round(v*255*(frame===1?.5:1))).concat(255);
    const before=state.lookups.length;
    const beforeReg=state.registrations.length;
    let pixel=null,validation=null,renderError=null;
    if(device)device.pushErrorScope('validation');
    try{
     state.phase='render-'+frame;
     renderer.render(scene,camera);
     if(device)await device.queue.onSubmittedWorkDone();
    }catch(e){renderError=String(e.stack??e);}
    finally{if(device){const err=await device.popErrorScope();validation=err?.message??null;}}
    if(!renderError&&!validation){
     state.phase='readback-'+frame;
     try{pixel=Array.from(await renderer.readRenderTargetPixelsAsync(target,8,8,1,1)).slice(0,4);}
     catch(e){renderError=String(e.stack??e);}
    }
    const lookups=state.lookups.slice(before);
    state.frames.push({frame,expected,pixel,validation,renderError,missing:lookups.filter(x=>!x.found).length,lookups:lookups.length,registrations:state.registrations.length-beforeReg});
    scene.remove(mesh);
   }
  }finally{for(const m of materials)m.dispose();material=null;}

 }finally{
  if(buildFunction)NodeBuilder.prototype.buildFunctionNode=buildFunction;
  if(lookup)NodeBuilder.prototype.getStructTypeNode=lookup;
  if(register)NodeBuilder.prototype.getStructTypeFromNode=register;
  renderer.setRenderTarget(null);
  material?.dispose();geometry?.dispose();target?.dispose();
  state.phase='dispose';
  await renderer.dispose();
 }
}
run().catch(e=>{state.error=String(e.stack??e);}).finally(()=>{state.phase='finished';state.ready=true;});
