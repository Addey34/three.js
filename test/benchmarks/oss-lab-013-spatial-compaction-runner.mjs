import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='1c670707b2dba2dadd08b79204f4e58ec425ad45';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Qualified engine required');
assert.equal(git('rev-parse','HEAD:src/renderers/common/Renderer.js'),'e11ad35dbed41cb1c17226dad52a1c1b482390ab');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-spatial-compaction-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const median=values=>{const a=[...values].sort((a,b)=>a-b);return(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
try{
 browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
 for(const side of [64,128,256])for(let repeat=0;repeat<2;repeat++)for(const mode of repeat===0?['cpu','gpu']:['gpu','cpu']){
  const r={side,size:side*side,mode,repeat,logs:[]};reports.push(r);
  console.log('LAB013_SPATIAL_CASE '+JSON.stringify({side,mode,repeat}));
  const page=await browser.newPage();
  try{
   await page.bringToFront();
   page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-013-spatial-compaction.html?'+new URLSearchParams({side:String(side),mode}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+180000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab013),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');
   assert(!r.state.error,r.state.error);
   assert.equal(r.state.checks.length,9);
   assert(r.state.checks.every(f=>f.correct));
   assert.equal(r.state.timings.length,3);
   for(const t of r.state.timings){
    assert.equal(t.blocks.length,5);
    assert(t.blocks.every(b=>b.frames===8&&Number.isFinite(b.submissionMs)&&Number.isFinite(b.completionMs)&&b.submissionMs>=0&&b.completionMs>=b.submissionMs));
   }
   assert.deepEqual(r.state.before,r.state.after);
   assert(r.state.remaining.every(v=>!v));
   assert.equal(r.state.validation,null);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'));
   r.passed=true;
  }catch(e){r.error=String(e.stack??e);console.error('LAB013_SPATIAL_CASE_FAILED '+JSON.stringify(r));}
  finally{await page.close();}
  await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 }
 const checks=reports.flatMap(r=>r.state?.checks??[]);
 const timing=[];
 for(const side of [64,128,256])for(const mode of ['cpu','gpu'])for(const ratio of ['full','quarter','sparse']){
  const rows=reports.filter(r=>r.passed&&r.side===side&&r.mode===mode).flatMap(r=>r.state.timings.find(t=>t.ratio===ratio).blocks);
  if(rows.length)timing.push({size:side*side,mode,ratio,blocks:rows.length,submissionMedianMs:median(rows.map(b=>b.submissionMs)),completionMedianMs:median(rows.map(b=>b.completionMs))});
 }
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,passed:reports.filter(r=>r.passed).length,checks:checks.length,correct:checks.filter(f=>f.correct).length,pixels:reports.reduce((n,r)=>n+(r.state?.checks.length??0)*r.size,0),timedFrames:reports.reduce((n,r)=>n+(r.state?.timings??[]).reduce((m,t)=>m+t.blocks.reduce((k,b)=>k+b.frames,0),0),0),timing,failures:reports.filter(r=>!r.passed)};
 console.log('OSS_LAB013_SPATIAL_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,12);
 assert.equal(summary.passed,12);
 assert.equal(summary.checks,108);
 assert.equal(summary.correct,108);
 assert.equal(summary.pixels,3096576);
 assert.equal(summary.timedFrames,1440);
 console.log('OSS_LAB013_SPATIAL_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
