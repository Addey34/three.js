import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const variant=process.argv[2];assert(['before','after'].includes(variant));
const expected=variant==='before'?'ac926522cc6c56dbf89c9d914791da28367b4b31':'638d4ca8baa226180e5d30db22dccc8b8171d05c';
assert.equal(git('diff','--name-only',expected,'HEAD','--','src'),'');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab015-refresh-performance-'+variant+'-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  const page=await browser.newPage(),r={backend,logs:[]};reports.push(r);
  try{
   await page.bringToFront();
   page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-015-refresh-performance.html?'+new URLSearchParams({backend,variant}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+240000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab015),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');assert(!r.state.error,r.state.error);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
   assert.equal(r.state.cases.length,9);
   for(const c of r.state.cases){
    assert.equal(c.checks.length,2);assert.equal(c.checks[0],0);
    if(variant==='after'||c.mode!=='dynamic')assert.equal(c.checks[1],0);
    assert.equal(c.submission.length,30);assert.equal(c.completion.length,30);
    assert(c.submission.every(v=>Number.isFinite(v)&&v>=0));assert(c.completion.every(v=>Number.isFinite(v)&&v>=0));
    assert.equal(c.validation,null);assert.equal(c.glError,0);
    assert.equal(c.refresh.reduce((a,b)=>a+b,0),c.count);
    if(c.mode!=='dynamic')assert.deepEqual(c.refresh,[c.count-1,1,0]);
    if(c.mode==='dynamic'&&variant==='after')assert.deepEqual(c.refresh,[0,c.count,0]);
    console.log('LAB015_F_ROW '+JSON.stringify({backend,count:c.count,mode:c.mode,checks:c.checks,refresh:c.refresh,submissionMedian:c.submissionMedian,completionMedian:c.completionMedian}));
   }
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB015_UNIFORM_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,logs:r.logs,cases:r.state?.cases.map(({shaders,...c})=>c)}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,timedFrames:cases.reduce((n,c)=>n+c.submission.length,0),imageChecks:cases.reduce((n,c)=>n+c.checks.length,0),correctChecks:cases.reduce((n,c)=>n+c.checks.filter(v=>v===0).length,0)};
 console.log('OSS_LAB015_F_CAPTURED '+JSON.stringify(summary));assert.equal(summary.captured,2);assert.equal(summary.cases,18);assert.equal(summary.timedFrames,540);if(variant==='after')assert.equal(summary.correctChecks,36);
 console.log('OSS_LAB015_F_PASS '+variant);
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
