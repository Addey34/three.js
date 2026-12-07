import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const paths=["examples/jsm/tsl/display/BilateralBlurNode.js"];
assert.equal(git('diff','--name-only','33525fefc5fc4e894e264ecd86be019ec0fc6f55','HEAD','--','src','examples/jsm'),paths[0]);
const center='39fce3bd6e9af0115f27bf5b40800a5d0af8993a';
const blobs=Object.fromEntries(paths.map(path=>[path,{baseline:execFileSync('git',['show',base+':'+path]),renderOnly:execFileSync('git',['show',center+':'+path]),candidate:execFileSync('git',['show','HEAD:'+path])}]));
for(const path of paths){assert(!blobs[path].baseline.equals(blobs[path].renderOnly));assert(!blobs[path].renderOnly.equals(blobs[path].candidate));}
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const out='oss-lab010-bilateral-fixed-results';await mkdir(out);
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
 for(const v of ['baseline','renderOnly','candidate'])for(const backend of ['webgpu','webgl']){
  variant=v;
  browser=await puppeteer.launch({headless:false});
  try{
   for(const kind of ['bilateralBlur'])for(const mode of (v==='baseline'?['pass']:['implicit','explicit','pass','shared'])){
    active={variant,backend,kind,mode,logs:[]};served=new Set();console.log('LAB010_CASE '+JSON.stringify({variant,backend,kind,mode}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     await page.setCacheEnabled(false);
     page.on('pageerror',e=>active?.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['error','warn'].includes(m.type()))active?.logs.push({type:m.type(),message:m.text()});});
     const q=new URLSearchParams({backend,kind,mode});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-010-bilateral-fixed.html?'+q,{waitUntil:'load',timeout:60000});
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
 assert.equal(reports.length,18);
 const failures=[],summary=[];
 const diff=(a,b)=>{assert.equal(a.length,4096);assert.equal(b.length,4096);let max=0;for(let i=0;i<a.length;i++)max=Math.max(max,Math.abs(a[i]-b[i]));return max;};
 for(const backend of ['webgpu','webgl']){
  for(const mode of ['implicit','explicit','pass','shared']){
   const control=reports.find(r=>r.variant==='renderOnly'&&r.backend===backend&&r.mode===mode);
   const fixed=reports.find(r=>r.variant==='candidate'&&r.backend===backend&&r.mode===mode);
   const reference=reports.find(r=>r.variant===(mode==='pass'?'baseline':'renderOnly')&&r.backend===backend&&r.mode===(mode==='pass'?'pass':'explicit'));
   try{
    assert(control&&fixed&&reference);
    for(const r of new Set([control,fixed,reference])){
     assert(!r.error,r.error);
     assert.deepEqual(r.state.afterOwnerCleanup,{textures:0,texturesSize:0,renderTargets:0});
     for(const c of r.state.cycles){
      assert.deepEqual(c.active,{color:true,depth:true});
      const released=r.mode==='implicit'&&r.variant==='candidate';
      assert.deepEqual(c.remaining,{color:!released,depth:!released});
      assert.equal(c.effectDisposals,released?1:0);
      if(r.mode==='explicit'||r.mode==='shared'){
       assert.deepEqual(c.ownerRemaining,{color:false,depth:false});
       assert.equal(c.ownerDisposals,1);
      }
      if(r.mode==='shared'){
       assert.equal(c.peerPreserved,true);
       assert(diff(c.image,c.peerImage)<=2,'Peer image mismatch');
      }
     }
    }
    const maxDiff=Math.max(...fixed.state.cycles.map((c,i)=>Math.max(diff(c.image,control.state.cycles[i].image),diff(c.image,reference.state.cycles[i].image))));
    assert(maxDiff<=2,'Full image mismatch: '+maxDiff);
    if(mode==='implicit'){
     assert.equal(control.state.beforeCleanup.textures-control.state.afterImplicitCleanup.textures,6);
     assert.equal(fixed.state.beforeCleanup.textures-fixed.state.afterImplicitCleanup.textures,0);
     assert.deepEqual(fixed.state.cycles.map(c=>c.afterEffect),Array(3).fill(fixed.state.cycles[0].afterEffect));
    }
    summary.push({backend,mode,renderOnly:control.state.cycles.map(c=>c.afterEffect.textures),combined:fixed.state.cycles.map(c=>c.afterEffect.textures),maxDiff,distinctRGB:fixed.state.cycles[0].distinctRGB});
   }catch(e){failures.push({backend,mode,error:String(e.message??e)});}
  }
 }
 console.log('OSS_LAB010_BILATERAL_CAPTURED '+JSON.stringify({pages:reports.length,pairs:8,passed:summary.length,failures,summary}));
 assert.equal(failures.length,0,'Bilateral qualification incomplete');
 console.log('OSS_LAB010_BILATERAL_PASS '+JSON.stringify({pages:18,cycles:54,peerRenders:12,implicitReleases:6}));
}catch(e){error=String(e.stack??e);console.error('LAB010_FAILURE '+JSON.stringify(active));throw e;}
finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
