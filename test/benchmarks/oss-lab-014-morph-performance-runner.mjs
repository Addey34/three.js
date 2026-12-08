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
const variant=process.argv[2];
assert(['before','after'].includes(variant),'Pass before or after');
if(variant==='before')delete expectedBlobs['src/nodes/core/NodeBuilder.js'];
assert.equal(git('rev-parse','HEAD:src/nodes/core/NodeBuilder.js'),variant==='before'?'989fe23e057be42a76729d89cf7bdccc576ca896':'6392a0e2285bf84423416eae96533b47fbf8f82b');
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src').split('\n').sort(),Object.keys(expectedBlobs).sort());
for(const [path,blob] of Object.entries(expectedBlobs))assert.equal(git('rev-parse','HEAD:'+path),blob);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab014-morph-performance-'+variant+'-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
const median=a=>{const b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);return b.length%2?b[i]:(b[i-1]+b[i])/2;};
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  const r={backend,logs:[]};reports.push(r);
  const page=await browser.newPage();
  try{
   await page.bringToFront();
   page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-014-morph-performance.html?'+new URLSearchParams({backend}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+240000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab014),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');
   assert(!r.state.error,r.state.error);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
   const keys=[];for(const segments of [16,64,128])for(const count of [2,8])for(const mask of ['P','PNC'])keys.push([segments,count,mask].join(':'));
   assert.deepEqual(r.state.cases.map(c=>[c.segments,c.count,c.mask].join(':')),keys);
   for(const c of r.state.cases){
    assert.equal(c.vertices,(c.segments+1)**2);
    assert.equal(c.inputMorphBytes,c.vertices*c.count*12*(c.mask==='P'?1:3));
    assert.equal(c.samples.length,30);
    assert([c.cold,...c.samples].every(x=>Number.isFinite(x.submit)&&x.submit>=0&&Number.isFinite(x.complete)&&x.complete>=x.submit));
    assert.equal(c.mismatchedPixels,0);assert.equal(c.finalMismatch,0);
    console.log('LAB014_PERF_ROW '+JSON.stringify({variant,backend,segments:c.segments,count:c.count,mask:c.mask,vertices:c.vertices,inputMorphBytes:c.inputMorphBytes,expectedPackedBytes:c.expectedPackedBytes,cold:c.cold,submitMedian:median(c.samples.map(x=>x.submit)),completeMedian:median(c.samples.map(x=>x.complete))}));
   }
   r.captured=true;
  }catch(e){r.error=String(e.stack??e);console.log('LAB014_PERF_ERROR '+JSON.stringify({backend,error:r.error,phase:r.state?.failedPhase,cases:r.state?.cases.map(({samples,...c})=>c),logs:r.logs}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const cases=reports.flatMap(r=>r.state?.cases??[]);
 const summary={head:git('rev-parse','HEAD'),variant,pages:reports.length,captured:reports.filter(r=>r.captured).length,cases:cases.length,samples:cases.reduce((n,c)=>n+c.samples.length,0),mismatchedPixels:cases.reduce((n,c)=>n+(c.mismatchedPixels??0)+(c.finalMismatch??0),0)};
 console.log('OSS_LAB014_PERF_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.captured,2);assert.equal(summary.cases,24);assert.equal(summary.samples,720);assert.equal(summary.mismatchedPixels,0);
 console.log('OSS_LAB014_PERF_PASS '+variant);
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),variant,reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
