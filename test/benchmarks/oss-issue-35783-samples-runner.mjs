import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
assert.equal(git('diff','--name-only','ac926522cc6c56dbf89c9d914791da28367b4b31','HEAD','--','src'),'src/renderers/webgpu/utils/WebGPUUtils.js');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-issue-35783-mrt-depth-results';await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:30000});
  const page=await browser.newPage(),r={backend,logs:[]};reports.push(r);
  try{
   page.on('pageerror',e=>r.logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')r.logs.push(m.text());});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-issue-35783-samples.html?backend='+backend,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.report?.ready,{timeout:120000});
   r.state=await page.evaluate(()=>window.report);
   assert(!r.state.error,r.state.error);assert.equal(r.state.gpuErrors.length,0);assert.equal(r.logs.length,0);
   assert.equal(r.state.cases.length,backend==='webgpu'?12:4);
   for(const c of r.state.cases){
    console.log('ISSUE35783_D_ROW '+JSON.stringify({backend,...c}));
    assert(!c.error,c.error);assert.equal(c.validation,null);assert.equal(c.glError,0);assert.equal(c.remaining,0);
    assert.equal(c.hasDepth,c.depth);
    assert.deepEqual(c.loads.map(v=>v.name),backend==='webgpu'&&c.depth?['output','aux','combined','depth']:['output','aux','combined']);
    for(const group of c.loads){
     assert(group.shaderCaptured);assert.equal(group.builds,1);
     assert.equal(group.multisampledShader,group.expectedMultisampled);
     assert.equal(group.values.length,group.name==='depth'?(c.mode==='single'?1:4):c.mode==='unresolved'?4:1);
     assert(group.values.every(v=>v.correct),'Pixel mismatch: '+group.name);
    }
    if(backend==='webgpu'){
     assert.equal(c.attachments.length,2);
     assert.deepEqual(c.attachments.map(v=>v.format),['rgba8unorm',c.format==='mixed'?'rgba16float':'rgba8unorm']);
     for(const a of c.attachments){assert.equal(a.samples,c.mode==='unresolved'?4:1);assert.equal(a.auxiliary,c.mode==='resolved');}
     if(c.depth)assert.equal(c.depthSamples,c.mode==='single'?1:4);
    }
   }
   r.pass=true;
  }catch(e){r.error=String(e.stack??e);console.log('ISSUE35783_ERROR '+JSON.stringify({backend,error:r.error,logs:r.logs,state:r.state?.error}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]);console.log('ISSUE35783_D_CAPTURED '+JSON.stringify({head:git('rev-parse','HEAD'),pages:reports.filter(r=>r.pass).length,cases:cases.length,loads:cases.reduce((n,c)=>n+c.loads.reduce((m,g)=>m+g.values.length,0),0)}));assert.equal(reports.filter(r=>r.pass).length,2);assert.equal(cases.length,16);assert.equal(cases.reduce((n,c)=>n+c.loads.reduce((m,g)=>m+g.values.length,0),0),102);console.log('ISSUE35783_D_PASS');
}finally{await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
