import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const paths=["examples/jsm/tsl/display/SMAANode.js","examples/jsm/tsl/display/FXAANode.js","examples/jsm/tsl/display/GaussianBlurNode.js"];
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src','examples/jsm').split('\n').sort(),paths.slice().sort());
const blobs=Object.fromEntries(paths.map(path=>[path,{baseline:execFileSync('git',['show',base+':'+path]),candidate:execFileSync('git',['show','HEAD:'+path])}]));
for(const path of paths)assert(!blobs[path].baseline.equals(blobs[path].candidate));
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const out='oss-lab010-effect-candidate-results';await mkdir(out);
const server=createServer(),reports=[];let browser,active=null,error=null,variant='baseline',served=new Set();
const handler=server.listeners('request')[0];assert.equal(server.listenerCount('request'),1);server.removeListener('request',handler);
server.on('request',(req,res)=>{
 const path=req.url.slice(1);
 if(req.method==='GET'&&Object.hasOwn(blobs,path)){
  const bytes=blobs[path][variant];served.add(path);
  res.writeHead(200,{'Content-Type':'application/javascript','Content-Length':bytes.length,'Cache-Control':'no-store'});res.end(bytes);
 }else handler(req,res);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const v of ['baseline','candidate'])for(const backend of ['webgpu','webgl']){
  variant=v;
  browser=await puppeteer.launch({headless:false});
  try{
   for(const kind of ['smaa','fxaa','gaussianBlur'])for(const mode of ['implicit','explicit','pass','shared']){
    active={variant,backend,kind,mode,logs:[]};served=new Set();console.log('LAB010_CASE '+JSON.stringify({variant,backend,kind,mode}));
    const page=await browser.newPage();
    try{
     await page.setCacheEnabled(false);
     page.on('pageerror',e=>active?.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['error','warn'].includes(m.type()))active?.logs.push({type:m.type(),message:m.text()});});
     const q=new URLSearchParams({backend,kind,mode});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-010-effect-candidate.html?'+q,{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+45000;
     let state=null;
     while(Date.now()<deadline){
      let timer;
      try{state=await Promise.race([page.evaluate(()=>window.lab010??null),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP snapshot timeout')),3000);})]);}
      finally{clearTimeout(timer);}
      active.state=state;
      if(state?.ready)break;
      await sleep(100);
     }
     assert(state?.ready,'Readiness deadline exceeded');
     assert.equal(state.error,null);assert.equal(state.backend,backend);
     assert.equal(state.cycles.length,3);assert.deepEqual(state.gpuErrors,[]);
     assert(!active.logs.some(x=>x.type==='error'||x.type==='pageerror'),JSON.stringify(active.logs));
     assert.equal(served.size,3,'Expected all three modules');
     reports.push({...active,state,served:[...served]});active=null;
    }finally{await page.close();}
   }
  }finally{await browser.close();browser=null;}
 }
 assert.equal(reports.length,48);
 const summary=reports.map(r=>({variant:r.variant,backend:r.backend,kind:r.kind,mode:r.mode,leaked:r.state.cycles.filter(c=>c.remaining.color&&r.mode==='implicit').length,remaining:r.state.cycles.map(c=>c.remaining),effectDisposals:r.state.cycles.map(c=>c.effectDisposals),textures:r.state.cycles.map(c=>c.afterEffect.textures),bytes:r.state.cycles.map(c=>c.afterEffect.texturesSize),cleanup:r.state.beforeCleanup.textures-r.state.afterImplicitCleanup.textures,peerPreserved:r.state.cycles.map(c=>c.peerPreserved),afterOwnerCleanup:r.state.afterOwnerCleanup,pixel:r.state.cycles[0].pixel}));
 console.log('OSS_LAB010_CANDIDATE_DIAGNOSTIC '+JSON.stringify(summary));
 for(const backend of ['webgpu','webgl'])for(const kind of ['smaa','fxaa','gaussianBlur'])for(const mode of ['implicit','explicit','pass','shared']){
  const original=reports.find(r=>r.variant==='baseline'&&r.backend===backend&&r.kind===kind&&r.mode===mode);
  const fixed=reports.find(r=>r.variant==='candidate'&&r.backend===backend&&r.kind===kind&&r.mode===mode);
  assert(original&&fixed);
  for(const r of [original,fixed]){
   assert.deepEqual(r.state.afterOwnerCleanup,{textures:0,texturesSize:0,renderTargets:0});
   for(const c of r.state.cycles){
    assert.deepEqual(c.active,{color:true,depth:true});
    const released=mode==='implicit'&&r.variant==='candidate';
    assert.deepEqual(c.remaining,{color:!released,depth:!released});
    assert.equal(c.effectDisposals,released?1:0);
    if(mode==='explicit'||mode==='shared'){
     assert.deepEqual(c.ownerRemaining,{color:false,depth:false});
     assert.equal(c.ownerDisposals,1);
    }
    if(mode==='shared'){
     assert.equal(c.peerPreserved,true);
     assert(c.peerPixel?.every((v,k)=>Math.abs(v-c.pixel[k])<=2));
    }
   }
  }
  for(let i=0;i<3;i++)assert(fixed.state.cycles[i].pixel.every((v,k)=>Math.abs(v-original.state.cycles[i].pixel[k])<=2),'Pixel regression');
  if(mode==='implicit'){
   assert.equal(original.state.beforeCleanup.textures-original.state.afterImplicitCleanup.textures,6);
   assert.equal(fixed.state.beforeCleanup.textures-fixed.state.afterImplicitCleanup.textures,0);
   assert.equal(fixed.state.cycles[0].afterEffect.textures,fixed.state.cycles[2].afterEffect.textures);
  }
 }
 console.log('OSS_LAB010_CANDIDATE_PASS '+JSON.stringify({pages:48,cycles:144,peerRenders:36,implicitReleases:18,borrowedCycles:54}));
}catch(e){error=String(e.stack??e);console.error('LAB010_FAILURE '+JSON.stringify(active));throw e;}
finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
