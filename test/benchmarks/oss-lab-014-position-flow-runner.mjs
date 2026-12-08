import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31',variant=process.argv[2];
assert(['before','after'].includes(variant));
const paths=git('diff','--name-only',base,'HEAD','--','src');
assert.equal(paths,variant==='before'?'':'src/nodes/core/NodeBuilder.js');
assert.equal(git('rev-parse','HEAD:src/nodes/core/NodeBuilder.js'),variant==='before'?'989fe23e057be42a76729d89cf7bdccc576ca896':'6392a0e2285bf84423416eae96533b47fbf8f82b');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab014-position-flow-r3-'+variant+'-results';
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
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-014-position-flow.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+90000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab014),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');assert(!r.state.error,r.state.error);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
   assert.deepEqual(r.state.cases.map(c=>c.control),[true,false]);
   for(const c of r.state.cases){
    assert.deepEqual(c.frames.map(f=>f.value),[0.5,0.75,0.25,0.5]);
    assert(c.frames.every(f=>!f.error&&!f.validation&&!f.glError));
    assert.equal(c.setupCalls,4);
    assert.equal(c.shaderChecks.length,4);
    assert(c.shaderChecks.every(q=>q.baseUsed&&!q.unusedAssigned));
    const shouldPass=variant==='after'||c.control;
    assert(c.shaderChecks.every(q=>q.baseAssigned===shouldPass),'Unexpected base assignment');
    if(shouldPass)assert(c.frames.every(f=>f.correct),'Pixel mismatch');
    else assert(c.frames.every(f=>!f.correct),'Expected defect was not reproduced for every value');
    console.log('LAB014_POSITION_FLOW '+JSON.stringify({variant,backend,control:c.control,frames:c.frames,setupCalls:c.setupCalls,shaderChecks:c.shaderChecks}));
   }
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB014_POSITION_FLOW_ERROR '+JSON.stringify(r));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]),frames=cases.flatMap(c=>c.frames);
 const summary={head:git('rev-parse','HEAD'),variant,pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length};
 console.log('OSS_LAB014_POSITION_FLOW_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,4);assert.equal(summary.frames,16);
 assert.equal(summary.correctFrames,variant==='after'?16:8);
 console.log('OSS_LAB014_POSITION_FLOW_PASS '+variant);
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),variant,reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
