import * as THREE from 'three/webgpu';
const mode=new URLSearchParams(location.search).get('mode');
const state=window.ossBundles={ready:false,error:null,mode,phases:[],gpuErrors:[],lost:[]};
async function run(){
 const renderer=new THREE.WebGPURenderer({antialias:false});
 await renderer.init();
 if(!renderer.backend.isWebGPUBackend)throw Error('Native WebGPU required');
 renderer.setSize(128,128,false);
 const backend=renderer.backend,device=backend.device;
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
 device.addEventListener('uncapturederror',e=>state.gpuErrors.push(e.error.message));
 device.lost.then(info=>state.lost.push(info.reason));
 const scene=new THREE.Scene();scene.background=new THREE.Color(0);
 const camera=new THREE.OrthographicCamera(-8,8,8,-8,.1,10);camera.position.z=2;
 const group=mode==='regular'?new THREE.Group():new THREE.BundleGroup();
 if(group.isBundleGroup)group.static=mode==='static';
 scene.add(group);
 const geometry=new THREE.PlaneGeometry(.5,.5),material=new THREE.MeshBasicMaterial({color:0xff0000});
 const meshes=[];
 for(let y=0;y<16;y++)for(let x=0;x<16;x++){
   const m=new THREE.Mesh(geometry,material);m.position.set(x-7.5,y-7.5,0);
   m.frustumCulled=false;group.add(m);meshes.push(m);
 }
 const target=new THREE.RenderTarget(128,128,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const counts={beginBundle:0,finishBundle:0,addBundle:0,draw:0,projectMesh:0};
 const restore=[];
 function wrap(obj,name,key=name,shouldCount=()=>true){
   const original=obj[name];if(typeof original!=='function')throw Error('Missing '+name);
   obj[name]=function(...args){if(shouldCount(args))counts[key]++;return original.apply(this,args);};
   restore.push(()=>{obj[name]=original;});
 }
 wrap(backend,'beginBundle');wrap(backend,'finishBundle');wrap(backend,'addBundle');wrap(backend,'draw');
 wrap(renderer.drawingPipeline,'project','projectMesh',args=>args[0].isMesh===true);
 const sync=()=>device.queue.onSubmittedWorkDone();
 const render=async()=>{renderer.render(scene,camera);await sync();};
 async function witness(){
   const bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));
   let red=0;
   for(let i=0;i<bytes.length;i+=4)if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   return {red,hash,bytes:bytes.length};
 }
 async function phase(name,n){
   for(const k of Object.keys(counts))counts[k]=0;
   const frames=[];
   for(let i=0;i<n;i++){
     const before={...counts};
     await render();
     frames.push(Object.fromEntries(Object.keys(counts).map(k=>[k,counts[k]-before[k]])));
   }
   state.phases.push({name,frames,witness:await witness()});
 }
 try{
   for(let i=0;i<12;i++)await render();
   await phase('steady',5);
   meshes[0].position.x+=.5;
   if(mode==='static')group.needsUpdate=true;
   await phase('move',2);
   group.remove(meshes[255]);
   meshes[255].dispose();
   if(group.isBundleGroup)group.needsUpdate=true;
   await phase('remove',2);
   const added=new THREE.Mesh(geometry,material);
   added.position.set(7.5,7.5,0);added.frustumCulled=false;group.add(added);meshes.push(added);
   if(group.isBundleGroup)group.needsUpdate=true;
   await phase('add',2);
   camera.position.x=.25;
   await phase('camera',2);
 }finally{for(const r of restore.reverse())r();}
 renderer.setRenderTarget(null);target.dispose();
 for(const mesh of meshes){if(mesh.parent){mesh.removeFromParent();mesh.dispose();}}
 geometry.dispose();material.dispose();await renderer.dispose();
 await new Promise(resolve=>setTimeout(resolve,50));state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
