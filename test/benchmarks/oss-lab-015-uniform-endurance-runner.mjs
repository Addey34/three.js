import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const variant='after';
assert.equal(git('diff','--name-only','59dbd6df181c56bcb9c87103979cbe1d3da49cc1','HEAD','--','src'),'');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab015-uniform-endurance-r2-results';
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
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-015-uniform-endurance.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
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
   const modes=['public-callback','shared-material-callback','ordinary-static','diffuse-value','diffuse-callback','position-rebuild','shared-render-group'];
   assert.deepEqual(r.state.cases.map(c=>[c.cycle,c.mode]),Array.from({length:4},(_,i)=>modes.map(m=>[i,m])).flat());
   const baseline=r.state.cases[0].memoryAfterCleanup;
   for(const c of r.state.cases){
    assert.deepEqual(c.frames.map(f=>f.frame),[0,1,2,3,4,5]);
    assert(c.frames.every(f=>!f.error&&!f.validation&&!f.glError&&f.refresh.length===2));
    assert.equal(c.shaders.length,c.mode==='position-rebuild'?2:1);assert(c.frames[0].correct);
    for(const f of c.frames){
     assert.deepEqual(f.refresh.map(q=>q.slot),[0,1]);
     assert(f.liveBuffers>0,'Missing object uniform buffers');assert.equal(f.liveTracked,f.liveBuffers);
     assert.equal(f.retiredStillTracked,0,'Retired buffer still tracked after rebuild');
     const full=f.frame===0||c.mode==='public-callback'||c.mode==='position-rebuild'&&f.frame===3;
     const fast=c.mode==='ordinary-static'||(variant==='before'?c.mode.startsWith('diffuse-'):c.mode==='shared-render-group');
     assert.deepEqual(f.refresh.map(q=>q.type),full?[2,2]:fast?[1,0]:[1,1],'Refresh decisions: '+c.mode+' '+f.frame);
     if(variant==='after')assert(f.refresh.every(q=>q.unmonitored===!['ordinary-static','shared-render-group'].includes(c.mode)),'Compiled uniform classification: '+c.mode);
     if(c.mode.endsWith('callback'))assert.deepEqual(f.callbacks,f.refresh.filter(q=>q.type!==0).map(q=>q.slot));
    }
    const bad=variant==='before'?(c.mode==='diffuse-value'?[1,2,3]:c.mode==='diffuse-callback'?[1,2]:[]):[];
    assert.deepEqual(c.frames.filter(f=>!f.correct).map(f=>f.frame),bad,'Image qualification: '+c.mode);
    if(c.mode==='diffuse-callback')assert.equal(c.callbackCalls,variant==='before'?7:12);
    if(c.mode==='shared-material-callback')assert.equal(c.callbackCalls,12);
    if(c.mode==='position-rebuild'){assert.equal(c.setupCalls,2);assert.notEqual(c.shaders[0].vertex,c.shaders[1].vertex);}
    if(c.mode.startsWith('diffuse-'))assert(c.shaders.every(s=>s.uniforms.some(u=>u.stage==='fragment'&&u.custom&&u.shared===false)),'Missing fragment custom uniform');
    assert(c.trackedBuffers>0);assert.equal(c.remainingBuffers,0,'Object uniform buffer retained after material disposal');assert.equal(c.cleanupError,0);
    console.log('LAB015_ENDURANCE_R2_ROW '+JSON.stringify({backend,cycle:c.cycle,mode:c.mode,trackedBuffers:c.trackedBuffers,remainingBuffers:c.remainingBuffers,memoryAtStart:c.memoryAtStart.uniformBuffers,memoryBefore:c.memoryBefore.uniformBuffers,memoryActive:c.memoryActive.uniformBuffers,memoryAfterMaterial:c.memoryAfterMaterial.uniformBuffers,memoryAfterCleanup:c.memoryAfterCleanup.uniformBuffers,bytesAfterCleanup:c.memoryAfterCleanup.uniformBuffersSize}));
    for(const key of ['uniformBuffers','uniformBuffersSize']){
     assert.equal(c.memoryAfterCleanup[key],c.memoryBefore[key],'Actual scene cleanup: '+c.mode+' '+key);
     assert.equal(c.memoryAfterCleanup[key],baseline[key],'Global counter drift: '+c.mode+' '+key);
     if(c!==r.state.cases[0])assert.equal(c.memoryAtStart[key],baseline[key],'Reference start drift: '+c.mode+' '+key);
    }
   }
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB015_UNIFORM_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,logs:r.logs,cases:r.state?.cases.map(({shaders,...c})=>c)}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length,correctSlots:frames.reduce((n,f)=>n+(f.mismatchedPixels??[]).filter(v=>v===0).length,0),trackedBuffers:cases.reduce((n,c)=>n+(c.trackedBuffers??0),0),remainingBuffers:cases.reduce((n,c)=>n+(c.remainingBuffers??0),0),none:frames.flatMap(f=>f.refresh).filter(q=>q.type===0).length,shared:frames.flatMap(f=>f.refresh).filter(q=>q.type===1).length,full:frames.flatMap(f=>f.refresh).filter(q=>q.type===2).length};
 console.log('OSS_LAB015_ENDURANCE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,56);assert.equal(summary.frames,336);assert.equal(summary.correctFrames,336);assert.equal(summary.correctSlots,672);assert.equal(summary.trackedBuffers,128);assert.equal(summary.remainingBuffers,0);assert.equal(summary.full,208);assert.equal(summary.shared,384);assert.equal(summary.none,80);
 console.log('OSS_LAB015_ENDURANCE_R2_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
