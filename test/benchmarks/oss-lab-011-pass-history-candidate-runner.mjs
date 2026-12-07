import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src','examples/jsm').split('\n'),['src/core/RenderTarget.js','src/nodes/display/PassNode.js','src/renderers/common/Textures.js']);
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const prior=JSON.parse(await readFile('oss-lab011-pass-history-results/result.json','utf8'));
assert.equal(prior.head,'5b6e4584e775ad696f5b9fe94579bb37f29e55bd');assert.equal(prior.active,null);assert.equal(prior.reports.length,8);
const out='oss-lab011-pass-history-candidate-results';await mkdir(out);
const server=createServer(),reports=[];let browser,active=null;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false});
  try{
   for(const mode of ['none','color','depth','both']){
    active={backend,mode,logs:[]};console.log('LAB011_CASE '+JSON.stringify({backend,mode}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();await page.setCacheEnabled(false);
     page.on('pageerror',e=>active?.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['error','warn'].includes(m.type()))active?.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-011-pass-history.html?'+new URLSearchParams({backend,mode}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+45000;
     let state=null;
     while(Date.now()<deadline){
      let timer;
      try{state=await Promise.race([page.evaluate(()=>window.lab011??null),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP snapshot timeout')),3000);})]);}
      finally{clearTimeout(timer);}
      active.state=state;
      if(state?.ready)break;
      await sleep(100);
     }
     assert(state?.ready,'Readiness deadline exceeded');
     assert.equal(state.error,null);assert.equal(state.backend,backend);
     assert.equal(state.cycles.length,3);assert.deepEqual(state.gpuErrors,[]);
     assert(!active.logs.some(x=>x.type==='error'||x.type==='pageerror'),JSON.stringify(active.logs));
     reports.push({...active,state});active=null;
    }catch(e){reports.push({...active,error:String(e.stack??e)});console.error('LAB011_CASE_FAILURE '+JSON.stringify({backend,mode,error:String(e.message??e),phase:active?.state?.phase,failedPhase:active?.state?.failedPhase}));active=null;}finally{await page.close();}
    await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const summary=reports.filter(r=>!r.error).map(r=>({backend:r.backend,mode:r.mode,adapter:r.state.adapter,cycles:r.state.cycles.map(c=>({i:c.i,frames:c.frames.length,allocated:c.allocated,after:c.after,remaining:c.activeBefore.filter(t=>c.remaining.find(x=>x.id===t.id)?.tracked),pixels:c.frames.map(f=>f.pixel)})),afterTargetCleanup:r.state.afterTargetCleanup,remainingIds:r.state.remainingIds}));
 const failures=reports.filter(r=>r.error).map(r=>({backend:r.backend,mode:r.mode,error:r.error}));
 console.log('OSS_LAB011_HISTORY_CANDIDATE_CAPTURED '+JSON.stringify({pages:reports.length,completed:summary.length,failures}));
 assert.equal(reports.length,8);assert.equal(failures.length,0,'Diagnostic incomplete');
 const comparison=[];
 for(const r of summary){
  const before=prior.reports.filter(x=>x.backend===r.backend&&x.mode===r.mode);
  assert.equal(before.length,1);const original=before[0];assert(!original.error);assert.equal(original.state.error,null);assert.equal(original.state.ready,true);assert.equal(original.state.cycles.length,3);assert.deepEqual(original.state.gpuErrors,[]);
  assert.deepEqual(original.state.adapter,r.adapter);
  const leakedPerCycle=r.mode==='none'?0:r.mode==='both'?2:1;
  assert.equal(original.state.remainingIds.length,3*leakedPerCycle);
  assert.deepEqual(r.remainingIds,[]);
  assert.deepEqual(r.afterTargetCleanup,{textures:0,texturesSize:0,renderTargets:0});
  for(let i=0;i<3;i++){
   const a=original.state.cycles[i],b=r.cycles[i];
   assert.equal(a.frames.length,i+2);assert.equal(b.frames,i+2);
   assert.deepEqual(a.frames.map(f=>f.pixel),b.pixels);
   assert.equal(a.remaining.filter(t=>t.tracked).length,leakedPerCycle);
   assert(a.remaining.filter(t=>t.tracked).every(t=>a.activeBefore.find(x=>x.id===t.id)?.attached===false));
   assert.deepEqual(b.remaining,[]);
   assert.deepEqual(b.after,{textures:1,texturesSize:1024,renderTargets:1});
  }
  comparison.push({backend:r.backend,mode:r.mode,baselineRemaining:original.state.remainingIds.length,candidateRemaining:r.remainingIds.length,baselineBytes:original.state.afterTargetCleanup.texturesSize,candidateBytes:r.afterTargetCleanup.texturesSize,pixelsIdentical:true});
 }
 console.log('OSS_LAB011_HISTORY_CANDIDATE_PASS '+JSON.stringify({pages:8,cycles:24,renders:72,comparison}));
}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
