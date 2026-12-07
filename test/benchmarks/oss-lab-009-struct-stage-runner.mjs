import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const original='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('rev-parse','HEAD:src'),git('rev-parse',original+':src'));
assert.equal(git('diff','--name-only','HEAD','--','src'),'');
const out='oss-lab009-struct-stage-results';await mkdir(out);
const reports=[],server=createServer();let browser,error=null;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false});
 for(const backend of ['webgpu','webgl'])for(const cross of [false,true])for(let repeat=0;repeat<3;repeat++){
  const page=await browser.newPage(),logs=[];
  try{
   page.on('pageerror',e=>logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['error','warn'].includes(m.type()))logs.push({type:m.type(),message:m.text()});});
   const q=new URLSearchParams({backend,cross:cross?'1':'0'});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-009-struct-stage.html?'+q,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab009?.ready,{timeout:120000});
   const state=await page.evaluate(()=>window.lab009);
   const missing=state.lookups.filter(x=>!x.found),pixelOK=state.pixel?.length===4&&state.pixel.every((v,i)=>Math.abs(v-state.expected[i])<=2);
   const report={backend,cross,repeat,state,logs,missing:missing.length,pixelOK:!!pixelOK};
   reports.push(report);
   assert.equal(state.error,null);assert.equal(state.backend,backend);
   assert(state.lookups.length>0,'No struct lookup witnessed');
   assert(state.registrations.length>0,'No struct registration witnessed');
   // A negative observation is data, not a harness failure. Verify the
   // control separately and report all cross-stage diagnostics.
  }finally{await page.close();}
 }
 const summary=reports.map(r=>({backend:r.backend,cross:r.cross,repeat:r.repeat,adapter:r.state.adapter,missing:r.missing,pixel:r.state.pixel,pixelOK:r.pixelOK,validation:r.state.validation,renderError:r.state.renderError,gpuErrors:r.state.gpuErrors,logs:r.logs,stages:[...new Set(r.state.registrations.map(x=>x.stage))],missingStages:[...new Set(r.state.lookups.filter(x=>!x.found).map(x=>x.stage))]}));
 const controls=reports.filter(r=>!r.cross);
 assert.equal(controls.length,6);
 const clean=r=>r.pixelOK&&r.missing===0&&!r.state.validation&&!r.state.renderError&&r.state.gpuErrors.length===0&&!r.logs.some(l=>l.type==='error'||l.type==='pageerror');
 const controlOK=controls.every(clean);
 const crossOK=reports.filter(r=>r.cross).every(clean);
 console.log('OSS_LAB009_DIAGNOSTIC '+JSON.stringify({controlOK,crossOK,summary}));
 assert(controlOK,'Control failed; reproduction inconclusive');
 console.log('OSS_LAB009_BASELINE_CAPTURED');
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
