import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src'),'','Original engine required');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab014-morph-attributes-baseline-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl','classic']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const kind of ['normal','color'])for(const relative of [false,true])for(const position of [true,false]){
    const r={backend,kind,relative,position,logs:[]};reports.push(r);
    console.log('LAB014_MORPH_CASE '+JSON.stringify({backend,kind,relative,position}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-014-morph-attributes.html?'+new URLSearchParams({backend,kind,relative:String(relative),position:String(position)}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+90000;
     while(Date.now()<deadline){
      const state=await Promise.race([page.evaluate(()=>window.lab014),sleep(3000).then(()=>null)]);
      if(state)r.state=state;
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Diagnostic deadline exceeded');
     // A failed renderer can rethrow the original morph exception during cleanup.
     const first=r.state.frames?.[0];
     const expectedSite=backend==='classic'?'/src/renderers/webgl/WebGLMorphtargets.js:':'/src/nodes/accessors/Morph.js:';
     const expectedException=!position&&first?.weight===0&&typeof first.error==='string'&&first.error.includes("reading 'count'")&&first.error.includes(expectedSite);
     if(r.state.error){
      assert(expectedException&&r.state.failedPhase==='morph-0'&&r.state.error===first.error,r.state.error);
      r.cleanupRethrew=true;
     }
     if(!position)assert(expectedException,'Expected missing-position failure not reproduced');
     assert.equal(r.state.references.length,3);
     assert(r.state.frames.length>=1&&r.state.frames.length<=3);
     assert(!r.logs.some(l=>l.type==='pageerror'),'Uncaught browser error');
     if(!position)assert.equal(r.state.frames.length,1);
     r.captured=true;
     r.conformant=r.state.frames.length===3&&r.state.frames.every(f=>f.correct&&!f.error&&!f.validation&&!f.glError)&&r.state.gpuErrors.length===0&&!r.logs.some(l=>l.type==='error');
    }catch(e){r.error=String(e.stack??e);}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const frames=reports.flatMap(r=>r.state?.frames??[]);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,controlsConformant:reports.filter(r=>r.position&&r.conformant).length,independentConformant:reports.filter(r=>!r.position&&r.conformant).length,references:reports.reduce((n,r)=>n+(r.state?.references?.length??0),0),frames:frames.length,correctFrames:frames.filter(f=>f.correct&&!f.error&&!f.validation&&!f.glError).length,exceptions:frames.filter(f=>f.error).length,reports};
 console.log('OSS_LAB014_MORPH_ATTRIBUTES_CAPTURED '+JSON.stringify(summary));
 assert.equal(summary.pages,24);
 assert.equal(summary.captured,24,'Incomplete diagnostic capture');
 assert.equal(summary.references,72);
 assert.equal(summary.controlsConformant,12,'Position morph controls must pass');
 assert.equal(summary.independentConformant,0);
 assert.equal(summary.frames,48);
 assert.equal(summary.correctFrames,36);
 assert.equal(summary.exceptions,12);
 console.log('OSS_LAB014_MORPH_ATTRIBUTES_CAPTURE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
