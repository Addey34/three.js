import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab015-uniform-refresh-causality-results';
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
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-015-uniform-refresh.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+120000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab015),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');assert(!r.state.error,r.state.error);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
   assert.deepEqual(r.state.cases.map(c=>c.mode),['public-position','custom-exposed','custom-hidden','custom-callback','custom-shared','custom-moving']);
   for(const c of r.state.cases){
    const values=[0.5,0.75,0.25,0.75,0.5,0.5];
    const phases=['natural-before','intervention','natural-after'];
    const affected=['custom-hidden','custom-callback'].includes(c.mode);
    assert.deepEqual(c.frames.map(f=>f.frame),Array.from({length:18},(_,i)=>i));
    assert.deepEqual(c.frames.map(f=>f.value),phases.flatMap(()=>values));
    assert.deepEqual(c.frames.map(f=>f.phase),phases.flatMap(phase=>values.map(()=>phase)));
    assert.deepEqual(c.frames.map(f=>f.forceFull),phases.flatMap(phase=>values.map(()=>affected&&phase==='intervention')));
    for(const f of c.frames){
     const q=f.refresh[0];
     assert(q,'Missing refresh observation');
     assert.equal(q.effective,f.forceFull?2:q.natural);
     if(affected){
      assert.equal(q.hasNode,false);
      assert.equal(q.natural,f.frame===0?2:1);
      assert.equal(f.correct,f.forceFull||f.value===0.5,'Unexpected intervention result: '+c.mode+' '+f.frame);
     }else{
      assert(f.correct,'Control mismatch: '+c.mode+' '+f.frame);
     }
    }
    if(c.mode==='custom-callback')assert.equal(c.callbackCalls,18);
    assert(c.frames.every(f=>f.uniformValue===f.value));
    assert(c.frames.every(f=>!f.error&&!f.validation&&!f.glError&&f.refresh.length===1));
    assert.equal(c.shaders.length,1);assert(c.frames[0].correct);
    console.log('LAB015_UNIFORM_ROW '+JSON.stringify({backend,mode:c.mode,setupCalls:c.setupCalls,callbackCalls:c.callbackCalls,frames:c.frames}));
   }
   for(const c of r.state.cases.filter(c=>['public-position','custom-exposed'].includes(c.mode)))assert(c.frames.every(f=>f.correct),'Positive control failed: '+c.mode);
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB015_UNIFORM_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,logs:r.logs,cases:r.state?.cases.map(({shaders,...c})=>c)}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length,controlFrames:cases.filter(c=>['public-position','custom-exposed'].includes(c.mode)).flatMap(c=>c.frames).filter(f=>f.correct).length};
 console.log('OSS_LAB015_UNIFORM_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,12);assert.equal(summary.frames,216);assert.equal(summary.controlFrames,72);assert.equal(summary.correctFrames,192);
 console.log('OSS_LAB015_UNIFORM_CAUSALITY_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
