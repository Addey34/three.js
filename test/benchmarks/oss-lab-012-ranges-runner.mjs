import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Original engine required');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab012-ranges-baseline-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(let repeat=0;repeat<3;repeat++){
    const r={backend,repeat,logs:[]};reports.push(r);
    console.log('LAB012_RANGE_CASE '+JSON.stringify({backend,repeat}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-012-ranges.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+60000;
     while(Date.now()<deadline){
      r.state=await Promise.race([page.evaluate(()=>window.lab012),sleep(3000).then(()=>null)]);
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Readback deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     assert.equal(r.state.observations.length,7);
     assert.deepEqual(r.state.before,r.state.after);
     for(const o of r.state.observations){
      const length=o.count===-1?64-o.offset:o.count;
      const defect=backend==='webgl'&&o.capacity>length;
      assert.equal(o.identity,true);
      assert.equal(o.glError,0);
      assert.deepEqual(o.actual,defect?r.state.full.slice(o.offset/4,(o.offset+o.capacity)/4):o.expected);
      o.mismatch=JSON.stringify(o.actual)!==JSON.stringify(o.expected);
      assert.equal(o.mismatch,defect);
     }
     r.passed=true;
    }catch(e){r.error=String(e.stack??e);console.error('LAB012_RANGE_CASE_FAILED '+JSON.stringify(r));}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,cases:reports.reduce((n,r)=>n+(r.state?.observations?.length??0),0),mismatches:reports.reduce((n,r)=>n+(r.state?.observations?.filter(o=>o.mismatch).length??0),0),failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,repeat:r.repeat,adapter:r.state?.adapter,observations:r.state?.observations,other:r.state?.other,before:r.state?.before,after:r.state?.after}))};
 console.log('OSS_LAB012_RANGES_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,6);
 assert.equal(summary.completed,6,'Range diagnosis incomplete');
 assert.equal(summary.cases,42);
 assert.equal(summary.mismatches,12);
 console.log('OSS_LAB012_RANGES_BASELINE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
