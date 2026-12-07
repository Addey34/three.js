import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const paths=["examples/jsm/tsl/display/ChromaticAberrationNode.js"];
assert.equal(git('diff','--name-only','562edf1f3596e3845b1319a19d85260d0ad58c0b','HEAD','--','src','examples/jsm'),paths[0]);
const center='b2bd0da4f19816deb51f497c07ccc88a5617ad61';
const blobs=Object.fromEntries(paths.map(path=>[path,{baseline:execFileSync('git',['show',base+':'+path]),center:execFileSync('git',['show',center+':'+path]),candidate:execFileSync('git',['show','HEAD:'+path])}]));
for(const path of paths){assert(!blobs[path].baseline.equals(blobs[path].center));assert(!blobs[path].center.equals(blobs[path].candidate));}
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const out='oss-lab010-chromatic-fixed-results';await mkdir(out);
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
 for(const v of ['baseline','center','candidate'])for(const backend of ['webgpu','webgl']){
  variant=v;
  browser=await puppeteer.launch({headless:false});
  try{
   for(const kind of (v==='baseline'?['chromaticExplicitCenter']:['chromaticExplicitCenter','chromaticDefaultCenter','chromaticNullCenter']))for(const mode of ['implicit','explicit','pass','shared']){
    active={variant,backend,kind,mode,logs:[]};served=new Set();console.log('LAB010_CASE '+JSON.stringify({variant,backend,kind,mode}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     await page.setCacheEnabled(false);
     page.on('pageerror',e=>active?.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['error','warn'].includes(m.type()))active?.logs.push({type:m.type(),message:m.text()});});
     const q=new URLSearchParams({backend,kind,mode});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-010-chromatic-fixed.html?'+q,{waitUntil:'load',timeout:60000});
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
     assert.equal(served.size,paths.length,'Expected every tested module');
     reports.push({...active,state,served:[...served]});active=null;
    }catch(e){reports.push({...active,error:String(e.stack??e)});console.error('LAB010_CASE_FAILURE '+JSON.stringify({variant,backend,kind,mode,error:String(e.message??e),phase:active?.state?.phase,lastAllocation:active?.state?.lastAllocation,cycles:active?.state?.cycles?.length}));active=null;}finally{await page.close();}
   }
  }finally{await browser.close();browser=null;}
 }
 assert.equal(reports.length,56);
 const failures=[],summary=[];
 for(const backend of ['webgpu','webgl'])for(const kind of ['chromaticExplicitCenter','chromaticDefaultCenter','chromaticNullCenter'])for(const mode of ['implicit','explicit','pass','shared']){
  const original=reports.find(r=>r.variant==='baseline'&&r.backend===backend&&r.kind==='chromaticExplicitCenter'&&r.mode===mode);
  const centerOnly=reports.find(r=>r.variant==='center'&&r.backend===backend&&r.kind===kind&&r.mode===mode);
  const fixed=reports.find(r=>r.variant==='candidate'&&r.backend===backend&&r.kind===kind&&r.mode===mode);
  try{
   assert(original&&centerOnly&&fixed);
   for(const r of [original,centerOnly,fixed]){
    assert(!r.error,r.error);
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
      assert(c.peerPixel?.every((v,k)=>Math.abs(v-c.pixel[k])<=2),'Peer pixel mismatch');
     }
    }
   }
   for(let i=0;i<3;i++)for(const r of [centerOnly,fixed])assert(r.state.cycles[i].pixel.every((v,k)=>Math.abs(v-original.state.cycles[i].pixel[k])<=2),'Pixel regression');
   if(mode==='implicit'){
    for(const r of [original,centerOnly])assert.equal(r.state.beforeCleanup.textures-r.state.afterImplicitCleanup.textures,6);
    assert.equal(fixed.state.beforeCleanup.textures-fixed.state.afterImplicitCleanup.textures,0);
    assert.deepEqual(fixed.state.cycles.map(c=>c.afterEffect),Array(3).fill(fixed.state.cycles[0].afterEffect));
   }
   summary.push({backend,kind,mode,baseline:original.state.cycles.map(c=>c.afterEffect.textures),center:centerOnly.state.cycles.map(c=>c.afterEffect.textures),candidate:fixed.state.cycles.map(c=>c.afterEffect.textures),pixel:fixed.state.cycles[0].pixel});
  }catch(e){failures.push({backend,kind,mode,error:String(e.message??e)});}
 }
 console.log('OSS_LAB010_CHROMATIC_FIXED_CAPTURED '+JSON.stringify({pages:reports.length,pairs:24,passed:summary.length,failures,summary}));
 assert.equal(failures.length,0,'Chromatic qualification incomplete');
 console.log('OSS_LAB010_CHROMATIC_FIXED_PASS '+JSON.stringify({pages:56,cycles:168,peerRenders:42,implicitReleases:18}));
}catch(e){error=String(e.stack??e);console.error('LAB010_FAILURE '+JSON.stringify(active));throw e;}
finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
