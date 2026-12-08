import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const variant=process.argv[2];assert(['before','after'].includes(variant));
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src').split('\n'),variant==='before'?['src/renderers/common/Bindings.js']:['src/materials/nodes/NodeMaterial.js','src/materials/nodes/manager/NodeMaterialObserver.js','src/renderers/common/Bindings.js']);
assert.equal(git('rev-parse','HEAD:src/renderers/common/Bindings.js'),'25a6b9e6406e0463462dbab0c0dcef9f132bca74');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab015-shared-material-d2-'+variant+'-results';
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
   assert.deepEqual(r.state.cases.map(c=>c.mode),['public-callback','shared-material-callback','shared-material-value','distinct-materials','shared-render-group','ordinary-static']);
   for(const c of r.state.cases){
    assert.deepEqual(c.frames.map(f=>f.frame),[0,1,2,3,4,5]);
    assert(c.frames.every(f=>!f.error&&!f.validation&&!f.glError&&f.refresh.length===2));
    assert.equal(c.shaders.length,c.mode==='distinct-materials'?2:1);assert(c.frames[0].correct);
    for(const f of c.frames){
     assert.deepEqual(f.refresh.map(q=>q.slot),[0,1]);
     const expected=f.frame===0||c.mode==='public-callback'?[2,2]:c.mode==='distinct-materials'||variant==='after'&&c.mode!=='ordinary-static'?[1,1]:[1,0];
     assert.deepEqual(f.refresh.map(q=>q.type),expected,'Refresh decisions: '+c.mode+' '+f.frame);
     if(c.mode.endsWith('callback'))assert.deepEqual(f.callbacks,f.refresh.filter(q=>q.type!==0).map(q=>q.slot));
    }
    const expectedBad=variant==='before'?(c.mode==='shared-material-callback'?[1,2]:c.mode==='shared-material-value'?[1,2,3]:[]):[];
    assert.deepEqual(c.frames.filter(f=>!f.correct).map(f=>f.frame),expectedBad,'Image qualification: '+c.mode);
    if(c.mode==='shared-material-callback')assert.equal(c.callbackCalls,variant==='before'?7:12);
    console.log('LAB015_SHARED_ROW '+JSON.stringify({backend,mode:c.mode,setupCalls:c.setupCalls,callbackCalls:c.callbackCalls,frames:c.frames}));
   }
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB015_UNIFORM_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,logs:r.logs,cases:r.state?.cases.map(({shaders,...c})=>c)}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length,correctSlots:frames.reduce((n,f)=>n+(f.mismatchedPixels??[]).filter(v=>v===0).length,0),none:frames.flatMap(f=>f.refresh).filter(q=>q.type===0).length,shared:frames.flatMap(f=>f.refresh).filter(q=>q.type===1).length,full:frames.flatMap(f=>f.refresh).filter(q=>q.type===2).length};
 console.log('OSS_LAB015_SHARED_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,12);assert.equal(summary.frames,72);assert.equal(summary.correctFrames,variant==='before'?62:72);assert.equal(summary.correctSlots,variant==='before'?134:144);assert.equal(summary.full,44);assert.equal(summary.shared,variant==='before'?60:90);assert.equal(summary.none,variant==='before'?40:10);
 console.log('OSS_LAB015_SHARED_D2_PASS '+variant);
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
