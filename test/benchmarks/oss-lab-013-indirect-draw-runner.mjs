import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/renderers/common/Renderer.js');
assert.equal(git('rev-parse','HEAD:src/renderers/common/Renderer.js'),'a9f171abf1e473287a8e8f6ec6c0cc50001825a7');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-indirect-boundaries-candidate-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
 for(const indexed of [true,false])for(const mode of ['direct-recreate','direct-toggle','bundle-cpu','bundle-compute','bundle-swap','bundle-recreate'])for(let repeat=0;repeat<2;repeat++){
  const r={indexed,mode,repeat,logs:[]};reports.push(r);
  console.log('LAB013_INDIRECT_CASE '+JSON.stringify({indexed,mode,repeat}));
  const page=await browser.newPage();
  try{
   await page.bringToFront();
   page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-013-indirect-draw.html?'+new URLSearchParams({indexed:String(indexed),mode}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+90000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab013),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');
   assert(!r.state.error,r.state.error);
   assert.equal(r.state.frames.length,6);
   assert.deepEqual(r.state.before,r.state.after);
   assert(r.state.remaining.every(v=>!v));
   assert.equal(r.state.bundled,mode.startsWith('bundle-'));
   if(mode==='bundle-cpu'||mode==='bundle-compute')assert.deepEqual(r.state.frames.map(f=>f.recordings),[1,0,0,0,0,0],'Cached bundle control required');
   r.captured=true;
   r.conformant=r.state.frames.every(f=>f.pixelCorrect&&(f.direct||(f.dataCorrect&&f.tracked))&&!f.error&&!f.validation)&&r.state.gpuErrors.length===0&&!r.logs.some(l=>l.type==='pageerror'||l.type==='error');
  }catch(e){r.error=String(e.stack??e);}
  finally{await page.close();}
  await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 }
 const frames=reports.flatMap(r=>r.state?.frames??[]);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,conformant:reports.filter(r=>r.conformant).length,frames:frames.length,pixelChecks:frames.reduce((n,f)=>n+f.actual.length,0),correctPixels:frames.filter(f=>f.pixelCorrect).length,indirectFrames:frames.filter(f=>!f.direct).length,correctData:frames.filter(f=>f.dataCorrect===true).length,recreated:frames.filter(f=>f.recreate).length,replaced:frames.filter(f=>f.gpuReplaced===true).length,validationErrors:frames.filter(f=>f.validation).length,frameErrors:frames.filter(f=>f.error).length,reports};
 console.log('OSS_LAB013_INDIRECT_BOUNDARIES_CANDIDATE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,24);
 assert.equal(summary.captured,24,'Incomplete diagnostic capture');
 assert.equal(summary.frames,144);
 assert.equal(summary.indirectFrames,136);
 assert.equal(summary.recreated,16);
 assert.equal(summary.conformant,24,'Candidate not conformant');
 assert.equal(summary.pixelChecks,576);
 assert.equal(summary.correctPixels,144);
 assert.equal(summary.correctData,136);
 assert.equal(summary.replaced,16);
 assert.equal(summary.validationErrors,0);
 assert.equal(summary.frameErrors,0);
 console.log('OSS_LAB013_INDIRECT_BOUNDARIES_CANDIDATE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
