import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='1c670707b2dba2dadd08b79204f4e58ec425ad45';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/objects/InstancedMesh.js','Integrated engine required');
assert.equal(git('rev-parse','HEAD:src/objects/InstancedMesh.js'),'46471f0d32c57d9192ba8a59edffdf53d054f746');
assert.equal(git('rev-parse','HEAD:src/renderers/common/Renderer.js'),'e11ad35dbed41cb1c17226dad52a1c1b482390ab');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-integrated-endurance-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
 for(const side of [64,256])for(let repeat=0;repeat<2;repeat++)for(const mode of repeat===0?['cpu','gpu','gpu-bundle']:['gpu-bundle','gpu','cpu']){
  const r={side,size:side*side,mode,repeat,logs:[]};reports.push(r);
  console.log('LAB013_ENDURANCE_CASE '+JSON.stringify({side,mode,repeat}));
  const page=await browser.newPage();
  try{
   await page.bringToFront();
   page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-013-spatial-compaction.html?'+new URLSearchParams({side:String(side),mode}),{waitUntil:'load',timeout:60000});
   const deadline=Date.now()+240000;
   while(Date.now()<deadline){
    const state=await Promise.race([page.evaluate(()=>window.lab013),sleep(3000).then(()=>null)]);
    if(state)r.state=state;
    if(r.state?.ready)break;
    await sleep(100);
   }
   assert(r.state?.ready,'Diagnostic deadline exceeded');
   assert(!r.state.error,r.state.error);
   assert.equal(r.state.checks.length,48);
   assert(r.state.checks.every(f=>f.correct));
   assert.equal(r.state.lifetimes.length,8);
   for(const life of r.state.lifetimes){
    assert(life.passed&&life.handlesDistinct);
    assert.deepEqual(life.before,life.after);
    assert(life.remaining.every(v=>!v)&&life.backendRemaining.every(v=>!v));
    assert.equal(life.active.storage-life.before.storage,mode==='cpu'?1:2);
    assert.equal(life.active.indirect-life.before.indirect,mode==='cpu'?0:1);
    assert.deepEqual(life.frames.map(f=>f.recordings),mode==='gpu-bundle'?[1,0,0,0,0,0]:[0,0,0,0,0,0]);
   }
   assert.deepEqual(r.state.before,r.state.after);
   assert.equal(r.state.validation,null);
   assert.equal(r.state.gpuErrors.length,0);
   assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'));
   r.passed=true;
  }catch(e){r.error=String(e.stack??e);console.error('LAB013_ENDURANCE_CASE_FAILED '+JSON.stringify(r));}
  finally{await page.close();}
  await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 }
 const checks=reports.flatMap(r=>r.state?.checks??[]);
 const lives=reports.flatMap(r=>r.state?.lifetimes??[]);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,passed:reports.filter(r=>r.passed).length,lifetimes:lives.length,cleanLifetimes:lives.filter(l=>l.passed).length,frames:checks.length,correct:checks.filter(f=>f.correct).length,pixels:reports.reduce((n,r)=>n+(r.state?.checks.length??0)*r.size,0),bundleRecordings:checks.reduce((n,f)=>n+f.recordings,0),indirectFrames:reports.filter(r=>r.mode!=='cpu').reduce((n,r)=>n+(r.state?.checks.length??0),0),failures:reports.filter(r=>!r.passed)};
 console.log('OSS_LAB013_INTEGRATED_ENDURANCE_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,12);
 assert.equal(summary.passed,12);
 assert.equal(summary.lifetimes,96);
 assert.equal(summary.cleanLifetimes,96);
 assert.equal(summary.frames,576);
 assert.equal(summary.correct,576);
 assert.equal(summary.pixels,20054016);
 assert.equal(summary.bundleRecordings,32);
 assert.equal(summary.indirectFrames,384);
 console.log('OSS_LAB013_INTEGRATED_ENDURANCE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
