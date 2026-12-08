import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const variant=process.argv[2];assert(['before','after'].includes(variant));
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),variant==='before'?'':'src/renderers/common/Bindings.js');
assert.equal(git('rev-parse','HEAD:src/renderers/common/Bindings.js'),variant==='before'?'14ea2bb6c4866907fedb00a74100ad37a35ad7fe':git('hash-object','src/renderers/common/Bindings.js'));
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab015-uniform-refresh-c2-'+variant+'-results';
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
   assert.deepEqual(r.state.cases.map(c=>c.mode),['public-position','custom-exposed','custom-hidden','custom-callback','custom-shared','custom-moving','ordinary-static']);
   for(const c of r.state.cases){
    assert.deepEqual(c.frames.map(f=>f.value),[0.5,0.75,0.25,0.75,0.5,0.5]);
    assert(c.frames.every(f=>!f.error&&!f.validation&&!f.glError&&f.refresh.length===1));
    assert.equal(c.shaders.length,1);assert(c.frames[0].correct);
    const affected=['custom-hidden','custom-callback'].includes(c.mode);
    for(const f of c.frames){
     const q=f.refresh[0];
     assert.equal(f.uniformValue,f.value);
     const expectedType=f.frame===0?2:(
      ['public-position','custom-exposed','custom-moving'].includes(c.mode)?2:1);
     assert.equal(q.type,expectedType,'Refresh mismatch: '+c.mode+' '+f.frame);
     if(q.type===1)assert.equal(f.geometryUpdates,0,'Reduced refresh must not update geometry');
     if(affected&&f.frame>0){
      if(variant==='before')assert.equal(f.objectUploads,0);
      else if(f.value!==c.frames[f.frame-1].value)assert(f.objectUploads>0,'Missing changed object uniform upload');
     }
     assert.equal(f.correct,variant==='after'||!affected||f.value===0.5,'Pixel mismatch: '+c.mode+' '+f.frame);
    }
    if(c.mode==='custom-callback')assert.equal(c.callbackCalls,6);
    console.log('LAB015_UNIFORM_ROW '+JSON.stringify({backend,mode:c.mode,setupCalls:c.setupCalls,callbackCalls:c.callbackCalls,frames:c.frames}));
   }
   for(const c of r.state.cases.filter(c=>['public-position','custom-exposed'].includes(c.mode)))assert(c.frames.every(f=>f.correct),'Positive control failed: '+c.mode);
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB015_UNIFORM_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,logs:r.logs,cases:r.state?.cases.map(({shaders,...c})=>c)}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length,controlFrames:cases.filter(c=>['public-position','custom-exposed'].includes(c.mode)).flatMap(c=>c.frames).filter(f=>f.correct).length};
 summary.geometryUpdates=frames.reduce((n,f)=>n+f.geometryUpdates,0);
 summary.objectUploads=frames.reduce((n,f)=>n+f.objectUploads,0);
 summary.sharedUploads=frames.reduce((n,f)=>n+f.sharedUploads,0);
 summary.full=frames.filter(f=>f.refresh[0]?.type===2).length;
 summary.shared=frames.filter(f=>f.refresh[0]?.type===1).length;
 console.log('OSS_LAB015_UNIFORM_C2_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,14);assert.equal(summary.frames,84);assert.equal(summary.controlFrames,24);assert.equal(summary.correctFrames,variant==='before'?72:84);
 console.log('OSS_LAB015_UNIFORM_C2_PASS '+variant);
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
