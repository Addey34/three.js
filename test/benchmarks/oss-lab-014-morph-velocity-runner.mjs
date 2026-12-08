import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const expectedBlobs={
 'src/nodes/core/NodeBuilder.js':'6392a0e2285bf84423416eae96533b47fbf8f82b',
 'src/nodes/accessors/Morph.js':'b2fee2fb4cf55aa92f26060029889b957b521dab',
 'src/renderers/shaders/ShaderChunk/morphtarget_pars_vertex.glsl.js':'47458205e8f0606573c87a5d4b6c6899386d09a3',
 'src/renderers/webgl/WebGLMorphtargets.js':'0813b7f775cc990c451fda1e7c17022d81e34224'
};
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src').split('\n').sort(),Object.keys(expectedBlobs).sort());
for(const [path,blob] of Object.entries(expectedBlobs))assert.equal(git('rev-parse','HEAD:'+path),blob);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab014-morph-velocity-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const relative of [false,true])for(const instanced of [false,true]){
    const r={backend,relative,instanced,logs:[]};reports.push(r);
    console.log('LAB014_VELOCITY_CASE '+JSON.stringify({backend,relative,instanced}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-014-morph-velocity.html?'+new URLSearchParams({backend,relative:String(relative),instanced:String(instanced)}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+180000;
     while(Date.now()<deadline){
      const state=await Promise.race([page.evaluate(()=>window.lab014),sleep(3000).then(()=>null)]);
      if(state)r.state=state;
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Diagnostic deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert.deepEqual(r.state.cases.map(c=>c.mask),['P','NC','PNC']);
     for(const c of r.state.cases){
      assert.deepEqual(c.frames.map(f=>f.frame),[0,1,2,3,4,5,6]);
      assert(c.frames.every(f=>f.probes.length===18));
     }
     assert.equal(r.state.gpuErrors.length,0);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     r.captured=true;
    }catch(e){r.error=String(e.stack??e);}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames),probes=frames.flatMap(f=>f.probes);
 const good=f=>f.correct&&!f.error&&!f.validation&&!f.glError;
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(good).length,probes:probes.length,correctProbes:probes.filter(q=>q.correct).length,exceptions:frames.filter(f=>f.error).length};
 for(const r of reports){
  if(r.error)console.log('LAB014_VELOCITY_ERROR '+JSON.stringify({backend:r.backend,relative:r.relative,instanced:r.instanced,error:r.error,phase:r.state?.failedPhase,logs:r.logs}));
  for(const c of r.state?.cases??[])for(const f of c.frames)if(!good(f))console.log('LAB014_VELOCITY_FAILURE '+JSON.stringify({backend:r.backend,relative:r.relative,instanced:r.instanced,mask:c.mask,frame:f.frame,error:f.error,validation:f.validation,glError:f.glError,failedProbes:f.probes.filter(q=>!q.correct)}));
 }
 console.log('OSS_LAB014_VELOCITY_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,8);
 assert.equal(summary.captured,8);
 assert.equal(summary.cases,24);
 assert.equal(summary.frames,168);
 assert.equal(summary.correctFrames,168);
 assert.equal(summary.probes,3024);
 assert.equal(summary.correctProbes,3024);
 assert.equal(summary.exceptions,0);
 console.log('OSS_LAB014_VELOCITY_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
