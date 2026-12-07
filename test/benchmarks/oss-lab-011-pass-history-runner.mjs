import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src','examples/jsm'),'');
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const out='oss-lab011-pass-history-results';await mkdir(out);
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
 console.log('OSS_LAB011_HISTORY_CAPTURED '+JSON.stringify({pages:reports.length,completed:summary.length,failures,summary}));
 assert.equal(reports.length,8);assert.equal(failures.length,0,'Diagnostic incomplete');
 for(const r of summary.filter(x=>x.mode==='none'))assert.deepEqual(r.afterTargetCleanup,{textures:0,texturesSize:0,renderTargets:0},'Non-history control retained resources');
 console.log('OSS_LAB011_HISTORY_DIAGNOSTIC_PASS');
}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
