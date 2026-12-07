import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'src/objects/InstancedMesh.js');
assert.equal(git('rev-parse','HEAD:src/objects/InstancedMesh.js'),'126bfac79c0b0853b96a46e07604897069e0b230');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab013-morph-render-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl','classic']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const mode of ['full','cold'])for(const relative of [false,true])for(let repeat=0;repeat<2;repeat++){
    const r={backend,mode,relative,repeat,logs:[]};reports.push(r);
    console.log('LAB013_MORPH_RENDER_CASE '+JSON.stringify({backend,mode,relative,repeat}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-013-morph-render.html?'+new URLSearchParams({backend,mode,relative:String(relative)}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+90000;
     while(Date.now()<deadline){
      r.state=await Promise.race([page.evaluate(()=>window.lab013),sleep(3000).then(()=>null)]);
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Morph render deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert(!r.logs.some(l=>l.type==='pageerror'||l.type==='error'),'Browser error');
     assert.deepEqual(r.state.allocation,{width:2,height:4,length:8});
     assert.equal(r.state.frames.length,6);
     assert(r.state.frames.every(f=>f.correct&&!f.validation&&!f.glError&&f.sameTexture&&f.height===4),'Frame mismatch');
     assert(r.state.frames.every(f=>f.actual.length===8),'Incomplete pixel evidence');
     assert.equal(r.state.remaining,backend==='classic'?null:false);
     assert.equal(r.state.gpuErrors.length,0);
     r.passed=true;
    }catch(e){r.error=String(e.stack??e);console.error('LAB013_MORPH_RENDER_FAILED '+JSON.stringify(r));}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const frames=reports.flatMap(r=>r.state?.frames??[]);
 const summary={pages:reports.length,completed:reports.filter(r=>r.passed).length,frames:frames.length,correctFrames:frames.filter(f=>f.correct).length,pixelChecks:frames.reduce((n,f)=>n+f.actual.length,0),failures:reports.filter(r=>!r.passed),summary:reports.map(r=>({backend:r.backend,mode:r.mode,relative:r.relative,repeat:r.repeat,adapter:r.state?.adapter,allocation:r.state?.allocation,frames:r.state?.frames,remaining:r.state?.remaining}))};
 console.log('OSS_LAB013_MORPH_RENDER_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,24);
 assert.equal(summary.completed,24,'Morph render qualification incomplete');
 assert.equal(summary.frames,144);
 assert.equal(summary.correctFrames,144);
 assert.equal(summary.pixelChecks,1152);
 console.log('OSS_LAB013_MORPH_RENDER_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
