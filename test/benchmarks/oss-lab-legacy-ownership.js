import * as THREE from '../../oss-legacy-r176/package/build/three.module.js';
const mode=new URLSearchParams(location.search).get('mode');
const state=window.ossLegacy={ready:false,error:null,revision:THREE.REVISION,mode,cycles:[]};
async function run(){
 const renderer=new THREE.WebGLRenderer({antialias:false});
 renderer.setSize(16,16,false);
 const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
 state.adapter=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
 state.webgl=gl.getParameter(gl.VERSION);
 const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);
 camera.position.z=2;
 const target=new THREE.WebGLRenderTarget(16,16,{depthBuffer:false});
 renderer.setRenderTarget(target);
 const snap=()=>({textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries,programs:renderer.info.programs.length});
 const draw=()=>renderer.render(scene,camera);
 const read=(x)=>{const a=new Uint8Array(4);renderer.readRenderTargetPixels(target,x,8,1,1,a);return Array.from(a);};
 const errors=()=>{const out=[];for(let i=0;i<16;i++){const e=gl.getError();if(e===gl.NO_ERROR)break;out.push(e);}return out;};
 draw();
 state.initial=snap();
 for(let i=0;i<(mode==='safe'?4:1);i++){
   const bitmap=mode==='prematureData'?null:await createImageBitmap(new ImageData(new Uint8ClampedArray(Array.from({length:16},()=>[255,0,0,255]).flat()),4,4));
   const texture=bitmap?new THREE.Texture(bitmap):new THREE.DataTexture(new Uint8Array(Array.from({length:16},()=>[255,0,0,255]).flat()),4,4);
   texture.generateMipmaps=false;texture.minFilter=THREE.NearestFilter;texture.magFilter=THREE.NearestFilter;
   let disposeEvents=0;
   texture.addEventListener('dispose',()=>{disposeEvents++;if(bitmap)bitmap.close();});
   texture.needsUpdate=true;
   const before=snap();
   renderer.initTexture(texture);
   const geometry=new THREE.PlaneGeometry(.8,1.6),material=new THREE.MeshBasicMaterial({map:texture});
   const left=new THREE.Mesh(geometry,material),right=new THREE.Mesh(geometry,material);
   left.position.x=-.5;right.position.x=.5;
   scene.add(left,right);
   const cache=new Map([['shared',texture]]);
   draw();
   const initialPixels=[read(4),read(12)],allocated=snap(),initialErrors=errors();
   scene.remove(left);cache.delete('shared');
   const detached=snap();
   if(mode!=='safe')texture.dispose();
   const afterRelease=snap(),sourceAfterRelease=bitmap?[bitmap.width,bitmap.height]:null;
   let renderError=null,survivor=null;
   try{draw();survivor=read(12);}catch(e){renderError=String(e);}
   const survivorErrors=errors(),afterSurvivor=snap(),eventsBeforeFinal=disposeEvents;
   scene.remove(right);material.dispose();geometry.dispose();texture.dispose();
   const released=snap(),cleanupErrors=errors();
   state.cycles.push({before,allocated,detached,afterRelease,afterSurvivor,released,initialPixels,initialErrors,survivor,survivorErrors,renderError,sourceAfterRelease,sourceAfterFinal:bitmap?[bitmap.width,bitmap.height]:null,eventsBeforeFinal,disposeEvents,cleanupErrors});
 }
 renderer.setRenderTarget(null);target.dispose();
 state.targetReleased=snap();state.finalErrors=errors();renderer.dispose();
 state.ready=true;
}
run().catch(e=>{state.error=String(e.stack||e);state.ready=true;});
