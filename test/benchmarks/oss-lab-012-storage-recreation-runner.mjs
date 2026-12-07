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
const dir='oss-lab012-storage-recreation-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const mode of ['none','source','dest','both'])for(let repeat=0;repeat<2;repeat++){
    const r={backend,mode,repeat,logs:[]};reports.push(r);
    console.log('LAB012_STORAGE_CASE '+JSON.stringify({backend,mode,repeat}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-012-storage-recreation.html?'+new URLSearchParams({backend,mode}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+90000;
     while(Date.now()<deadline){
      r.state=await Promise.race([page.evaluate(()=>window.lab012),sleep(3000).then(()=>null)]);
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Storage deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     assert.deepEqual(r.state.before,r.state.after);
     assert.equal(r.state.cycles.length,7,'Incomplete cycle sequence');
     assert(r.state.cycles.every(c=>c.clean),'Storage recreation mismatch');
     r.passed=true;
    }catch(e){r.error=String(e.stack??e);console.error('LAB012_STORAGE_CASE_FAILED '+JSON.stringify(r));}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,cycles:reports.reduce((n,r)=>n+(r.state?.cycles?.length??0),0),cleanCycles:reports.reduce((n,r)=>n+(r.state?.cycles?.filter(c=>c.clean).length??0),0),failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,mode:r.mode,repeat:r.repeat,adapter:r.state?.adapter,cycles:r.state?.cycles?.length,cleanCycles:r.state?.cycles?.filter(c=>c.clean).length,first:r.state?.cycles?.[0],last:r.state?.cycles?.at(-1),before:r.state?.before,after:r.state?.after}))};
 console.log('OSS_LAB012_STORAGE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,16);
 assert.equal(summary.completed,16,'Storage recreation investigation incomplete');
 assert.equal(summary.cycles,112);
 assert.equal(summary.cleanCycles,112);
 console.log('OSS_LAB012_STORAGE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
