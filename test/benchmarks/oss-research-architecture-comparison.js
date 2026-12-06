import * as THREE from 'three/webgpu';
const params=new URLSearchParams(location.search);
const mode=params.get('mode'),repeat=Number(params.get('repeat'));
const state=window.ossArchitecture={ready:false,error:null,mode,repeat,views:[],gpuErrors:[],lost:[]};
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
 const geometry=new THREE.PlaneGeometry(.5,.5),material=new THREE.MeshBasicMaterial({color:0xff0000});
 const group=mode==='bundle'?new THREE.BundleGroup():new THREE.Group();
 if(group.isBundleGroup)group.static=true;
 scene.add(group);
 const matrix=new THREE.Matrix4(),objects=[];
 function addBatch(points){
   const mesh=new THREE.InstancedMesh(geometry,material,points.length);
   points.forEach(([x,y],i)=>mesh.setMatrixAt(i,matrix.makeTranslation(x,y,0)));
   mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);objects.push(mesh);
 }
 const points=[];
 for(let y=0;y<32;y++)for(let x=0;x<32;x++)points.push([x-15.5,y-15.5]);
 if(mode==='individual'||mode==='bundle'){
   for(const [x,y] of points){const m=new THREE.Mesh(geometry,material);m.position.set(x,y,0);if(mode==='bundle')m.frustumCulled=false;group.add(m);objects.push(m);}
 }else if(mode==='global')addBatch(points);
 else if(mode==='chunks'){
   for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++){
     const tile=[];
     for(let y=0;y<8;y++)for(let x=0;x<8;x++)tile.push([tx*8+x-15.5,ty*8+y-15.5]);
     addBatch(tile);
   }
 }else throw Error('Unknown mode');
 scene.updateMatrixWorld(true);scene.matrixWorldAutoUpdate=false;
 const camera=new THREE.OrthographicCamera(-16,16,16,-16,.1,10);
 const target=new THREE.RenderTarget(128,128,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const sync=()=>device.queue.onSubmittedWorkDone();
 const render=async()=>{renderer.render(scene,camera);await sync();};
 async function instrumented(){
   const counts={draw:0,beginBundle:0,finishBundle:0,addBundle:0,projectMesh:0},restore=[];
   function wrap(obj,name,key=name,predicate=()=>true){
     const original=obj[name];if(typeof original!=='function')throw Error('Missing '+name);
     obj[name]=function(...args){if(predicate(args))counts[key]++;return original.apply(this,args);};
     restore.push(()=>{obj[name]=original;});
   }
   try{
     for(const name of ['draw','beginBundle','finishBundle','addBundle'])wrap(backend,name);
     wrap(renderer.drawingPipeline,'project','projectMesh',args=>args[0].isMesh===true);
     await render();return counts;
   }finally{for(const r of restore.reverse())r();}
 }
 async function witness(){
   const bytes=new Uint8Array(await renderer.readRenderTargetPixelsAsync(target,0,0,128,128));
   let red=0;
   for(let i=0;i<bytes.length;i+=4)if(bytes[i]===255&&bytes[i+1]===0&&bytes[i+2]===0)red++;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
   return {hash,red,bytes:bytes.length};
 }
 const order=repeat%2?['full','zoomB','zoomA','return']:['full','zoomA','zoomB','return'];
 for(const view of order){
   const zoom=view.startsWith('zoom'),half=zoom?4:16,offset=view==='zoomA'?-12:view==='zoomB'?12:0;
   camera.left=-half;camera.right=half;camera.top=half;camera.bottom=-half;camera.updateProjectionMatrix();
   camera.position.set(offset,offset,2);camera.updateMatrixWorld(true);
   const first=await instrumented();
   for(let i=0;i<10;i++)await render();
   const steady=await instrumented(),before=await witness(),samples=[];
   for(let i=0;i<20;i++){const t=performance.now();renderer.render(scene,camera);samples.push(performance.now()-t);await sync();}
   state.views.push({view,first,steady,before,after:await witness(),samples});
 }
 renderer.setRenderTarget(null);target.dispose();
 for(const object of objects){object.removeFromParent();object.dispose();}
 geometry.dispose();material.dispose();await renderer.dispose();
 await new Promise(resolve=>setTimeout(resolve,50));state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
