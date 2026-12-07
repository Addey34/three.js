import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Baseline source must be unchanged');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab012-readback-baseline-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try {
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try {
   for(let repeat=0;repeat<3;repeat++){
    const report={backend,repeat,logs:[]};reports.push(report);
    console.log('LAB012_CASE '+JSON.stringify({backend,repeat}));
    const page=await browser.newPage();
    try {
     await page.bringToFront();
     page.on('pageerror',e=>report.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))report.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-012-readback.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+60000;
     while(Date.now()<deadline){
      report.state=await Promise.race([page.evaluate(()=>window.lab012),sleep(3000).then(()=>null)]);
      if(report.state?.ready)break;
      await sleep(100);
     }
     assert(report.state?.ready,'Readback deadline exceeded');
     assert(!report.state.error,report.state.error);
     assert(!report.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     const obs=Object.fromEntries(report.state.observations.map(o=>[o.name,o]));
     assert.equal(report.state.observations.length,4);
     assert.deepEqual(report.state.before,report.state.after);
     assert.deepEqual(obs.release.result,[20,20,20,20]);
     if(backend==='webgpu'){
      assert.equal(obs.held.mappedAfterFirst,true);
      assert.equal(obs.held.rejected,true);
      assert.match(obs.held.error,/must be released/i);
      assert.equal(obs.held.sameBuffer,true);
      assert.deepEqual(obs.held.after,[11,11,11,11]);
      assert.deepEqual(obs.overlap.statuses,['fulfilled','rejected']);
      assert.match(obs.overlap.error,/must be released/i);
      assert.deepEqual(obs.overlap.result,[20,20,20,20]);
     }else{
      assert.equal(obs.held.mappedAfterFirst,false);
      assert.equal(obs.held.rejected,false);
      assert.equal(obs.held.sameBuffer,false);
      assert.deepEqual(obs.held.after,[22,22,22,22]);
      assert.deepEqual(obs.overlap.statuses,['fulfilled','fulfilled']);
      assert.deepEqual(obs.overlap.result,[22,22,22,22]);
     }
     report.passed=true;
    } catch(e) {
     report.error=String(e.stack??e);
     console.error('LAB012_CASE_FAILED '+JSON.stringify(report));
    } finally {await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  } finally {await browser.close();browser=null;}
 }
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,repeat:r.repeat,adapter:r.state?.adapter,observations:r.state?.observations,before:r.state?.before,after:r.state?.after}))};
 console.log('OSS_LAB012_READBACK_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,6);
 assert.equal(summary.completed,6,'Readback baseline diagnosis incomplete');
 console.log('OSS_LAB012_READBACK_BASELINE_PASS');
} finally {
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
