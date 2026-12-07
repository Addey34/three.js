import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/renderers/webgl-fallback/WebGLBackend.js','Only WebGL backend may change');
assert.equal(git('rev-parse','HEAD:src/renderers/webgl-fallback/WebGLBackend.js'),'d636c1ee6cb8f0bbe9f5a84b1c102f9796f403c8');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab012-compute-render-candidate-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const mode of ['warm','recreate','recreate-prerender'])for(let repeat=0;repeat<2;repeat++){
    const r={backend,mode,repeat,logs:[]};reports.push(r);
    console.log('LAB012_COMPUTE_RENDER_CASE '+JSON.stringify({backend,mode,repeat}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-012-compute-render.html?'+new URLSearchParams({backend,mode}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+90000;
     while(Date.now()<deadline){
      r.state=await Promise.race([page.evaluate(()=>window.lab012),sleep(3000).then(()=>null)]);
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Compute render deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     assert.equal(r.state.frames.length,4,'Incomplete frame sequence');
     assert(r.state.frames.slice(0,2).every(f=>f.pixelCorrect),'Warm controls failed');
     assert(r.state.frames.slice(1).every(f=>f.storageCorrect),'GPU storage data mismatch');
     assert(Object.values(r.state.remaining).every(v=>!v),'Tracked resource remains');
     assert(r.state.frames.every(f=>f.pixelCorrect),'Compute render mismatch');
     assert.deepEqual(r.state.before,r.state.after,'Resource counter mismatch');
     if(backend==='webgl'){
      assert(r.state.frames.slice(1).every(f=>f.copies===1&&f.afterComputePBO?.gpu&&f.afterComputePBO.tracked),'Missing compute PBO copy');
      if(mode==='recreate')assert.equal(r.state.frames[2].beforePBO?.gpu,false,'Disposed PBO not exercised');
     }
     if(mode==='recreate-prerender')assert(r.state.prerender,'Missing prerender control');
     if(backend==='webgl')assert(r.state.frames.every(f=>f.afterRenderPBO?.gpu),'Missing physical PBO witness');
     r.passed=true;
    }catch(e){r.error=String(e.stack??e);console.error('LAB012_COMPUTE_RENDER_CASE_FAILED '+JSON.stringify(r));}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,frames:reports.reduce((n,r)=>n+(r.state?.frames?.length??0),0),wrongPixels:reports.reduce((n,r)=>n+(r.state?.frames?.filter(f=>f.pixelCorrect===false).length??0),0),failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,mode:r.mode,repeat:r.repeat,adapter:r.state?.adapter,frames:r.state?.frames,disposed:r.state?.disposed,prerender:r.state?.prerender,before:r.state?.before,after:r.state?.after,remaining:r.state?.remaining}))};
 console.log('OSS_LAB012_COMPUTE_RENDER_CANDIDATE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,12);
 assert.equal(summary.completed,12,'Compute render diagnosis incomplete');
 assert.equal(summary.frames,48);
 assert.equal(summary.wrongPixels,0);
 console.log('OSS_LAB012_COMPUTE_RENDER_CANDIDATE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
