import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/renderers/webgl-fallback/WebGLBackend.js\nsrc/renderers/webgl-fallback/utils/WebGLAttributeUtils.js','Only qualified WebGL sources may change');
assert.equal(git('rev-parse','HEAD:src/renderers/webgl-fallback/WebGLBackend.js'),'d636c1ee6cb8f0bbe9f5a84b1c102f9796f403c8');
assert.equal(git('rev-parse','HEAD:src/renderers/webgl-fallback/utils/WebGLAttributeUtils.js'),'3559b6117ccd100de420c473e98082dad1affe53');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab012-integrated-endurance-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const mode of ['warm','recreate','recreate-prerender','burst'])for(let repeat=0;repeat<1;repeat++){
    const r={backend,mode,repeat,logs:[]};reports.push(r);
    console.log('LAB012_COMPUTE_RENDER_CASE '+JSON.stringify({backend,mode,repeat}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-012-compute-render.html?'+new URLSearchParams({backend,mode}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+180000;
     while(Date.now()<deadline){
      r.state=await Promise.race([page.evaluate(()=>window.lab012),sleep(3000).then(()=>null)]);
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Compute render deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     assert.equal(r.state.frames.length,32,'Incomplete frame sequence');
     assert.equal(r.state.lifetimes.length,8,'Incomplete resource lifetimes');
     assert(r.state.frames.every(f=>f.pixelCorrect&&!f.validation&&!f.glError),'Pixel mismatch');
     assert(r.state.frames.filter(f=>f.compute).length===24);
     assert(r.state.frames.filter(f=>f.compute).every(f=>f.storageCorrect&&f.guard&&f.range),'Readback check failed');
     for(const l of r.state.lifetimes){
      assert.deepEqual(l.before,r.state.before);
      assert.deepEqual(l.after,l.before);
      assert(Object.values(l.remaining).every(v=>!v),'Tracked resource remains');
      assert.equal(l.frames,4);
      assert.equal(l.readbackChecks,3);
      assert.equal(l.dispatches,mode==='burst'?4:3);
      assert.equal(l.copies,backend==='webgl'?l.dispatches:0);
      if(mode==='recreate-prerender')assert(l.prerender,'Missing prerender control');
      if(mode!=='warm')assert(l.disposed&&!l.disposed.storageTracked&&!l.disposed.oldPBOTracked);
     }
     if(backend==='webgl'){
      assert(r.state.frames.every(f=>f.afterRenderPBO?.gpu),'Missing physical PBO witness');
      assert(r.state.frames.filter(f=>f.compute).every(f=>f.copies===f.dispatches&&f.afterComputePBO?.gpu&&f.afterComputePBO.tracked),'Missing compute PBO copy');
      if(mode==='recreate'||mode==='burst')assert(r.state.frames.filter(f=>f.i===2).every(f=>f.beforePBO?.gpu===false),'Disposed PBO not exercised');
     }
     r.passed=true;
    }catch(e){r.error=String(e.stack??e);console.error('LAB012_COMPUTE_RENDER_CASE_FAILED '+JSON.stringify(r));}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const sum=(field)=>reports.reduce((n,r)=>n+(r.state?.lifetimes?.reduce((m,l)=>m+l[field],0)??0),0);
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,lifetimes:reports.reduce((n,r)=>n+(r.state?.lifetimes?.length??0),0),frames:sum('frames'),dispatches:sum('dispatches'),readbackChecks:sum('readbackChecks'),pboCopies:sum('copies'),wrongPixels:reports.reduce((n,r)=>n+(r.state?.frames?.filter(f=>f.pixelCorrect===false).length??0),0),failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,mode:r.mode,adapter:r.state?.adapter,lifetimes:r.state?.lifetimes?.length,first:r.state?.lifetimes?.[0],last:r.state?.lifetimes?.at(-1),before:r.state?.before,after:r.state?.after}))};
 console.log('OSS_LAB012_ENDURANCE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,8);
 assert.equal(summary.completed,8,'Endurance qualification incomplete');
 assert.equal(summary.lifetimes,64);
 assert.equal(summary.frames,256);
 assert.equal(summary.dispatches,208);
 assert.equal(summary.readbackChecks,192);
 assert.equal(summary.pboCopies,104);
 assert.equal(summary.wrongPixels,0);
 console.log('OSS_LAB012_ENDURANCE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
