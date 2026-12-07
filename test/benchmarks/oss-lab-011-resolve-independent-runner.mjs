import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const path='src/renderers/webgl-fallback/WebGLBackend.js';
const variant=process.argv[2];
assert(['baseline','candidate'].includes(variant),'Pass baseline or candidate');
assert.equal(git('diff','--name-only',base,'HEAD','--','src','examples/jsm'),variant==='baseline'?'':path);
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
assert.equal(git('rev-parse','HEAD:'+path),variant==='baseline'?'ad7c1ee987e9d0c23743d10d33f7197f8d402ac6':'e43b5df53962636f12cc48349ea0dfcdf8fb8ee1');
const out='oss-lab011-independent-resolve-results/'+variant;
await mkdir(out,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false});
 for(const operation of ['render','clear']){
  for(const [mode,samples] of [['owned',4],['borrowed-cold',4],['transition',0],['transition',4]]){
   const report={variant,operation,mode,samples,logs:[]};reports.push(report);
   console.log('LAB011_INDEPENDENT_CASE '+JSON.stringify({variant,operation,mode,samples}));
   const page=await browser.newPage();
   try{
    await page.bringToFront();await page.setCacheEnabled(false);
    page.on('pageerror',e=>report.logs.push({type:'pageerror',message:String(e)}));
    page.on('console',m=>{if(['error','warn'].includes(m.type()))report.logs.push({type:m.type(),message:m.text()});});
    await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-011-resolve-independent.html?'+new URLSearchParams({operation,mode,samples}),{waitUntil:'load',timeout:60000});
    const deadline=Date.now()+45000;
    while(Date.now()<deadline){
     let timer;
     try{report.state=await Promise.race([page.evaluate(()=>window.lab011??null),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP snapshot timeout')),3000);})]);}
     finally{clearTimeout(timer);}
     if(report.state?.ready)break;
     await sleep(100);
    }
    assert(report.state?.ready,'Readiness deadline exceeded');
    assert.equal(report.state.error,null);assert.equal(report.state.frames.length,4);
    assert(!report.logs.some(x=>x.type==='error'||x.type==='pageerror'),JSON.stringify(report.logs));
    for(const f of report.state.frames){
     assert(f.actualSamples.length>0&&f.actualSamples.every(x=>x===f.expectedSamples),'Framebuffer samples '+JSON.stringify(f));
     assert.equal(f.resolves,1,'Resolve count');
     assert.equal(f.glError,0,'WebGL error '+JSON.stringify(f));
     const defect=mode==='transition'&&samples===4&&f.shared&&!f.extensionUsed;
     if(defect)assert.equal(f.cached,true,'Warm MSAA framebuffer required');
     const expectedPixel=variant==='baseline'&&defect?report.state.frames[f.i-1].expected:f.expected;
     assert(f.pixel.length===4&&f.pixel.every((v,k)=>Math.abs(v-expectedPixel[k])<=2),'Pixel '+JSON.stringify(f));
     assert.equal(f.blits,variant==='baseline'&&defect?1:f.expectedBlits,'Blits '+JSON.stringify(f));
    }
    if(mode==='transition'&&samples===4)assert.equal(report.state.frames.filter(f=>f.shared&&!f.extensionUsed&&f.cached).length,2,'Fallback not exercised');
   }catch(e){report.error=String(e.stack??e);console.error('LAB011_INDEPENDENT_FAILURE '+JSON.stringify(report));}
   finally{await page.close();}
   await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
  }
 }
 const failures=reports.filter(r=>r.error);
 const frames=reports.flatMap(r=>r.state?.frames??[]);
 console.log('OSS_LAB011_INDEPENDENT_CAPTURED '+JSON.stringify({variant,pages:reports.length,frames:frames.length,failures,summary:reports.map(r=>({operation:r.operation,mode:r.mode,samples:r.samples,adapter:r.state?.adapter,frames:r.state?.frames}))}));
 assert.equal(reports.length,8);assert.equal(failures.length,0);assert.equal(frames.length,32);
 console.log('OSS_LAB011_INDEPENDENT_'+variant.toUpperCase()+'_PASS');
}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
