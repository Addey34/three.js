import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.equal(git('diff','--name-only',base,'HEAD','--','src','examples/jsm'),'');
assert.equal(git('diff','--name-only','HEAD','--','src','examples/jsm','test/benchmarks'),'');
const out='oss-lab010-effect-ownership-results';await mkdir(out);
const server=createServer(),reports=[];let browser,active=null,error=null;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl']){
  browser=await puppeteer.launch({headless:false});
  try{
   for(const kind of ['smaa','fxaa','gaussianBlur'])for(const mode of ['implicit','explicit','pass']){
    active={backend,kind,mode,logs:[]};console.log('LAB010_CASE '+JSON.stringify({backend,kind,mode}));
    const page=await browser.newPage();
    try{
     page.on('pageerror',e=>active?.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['error','warn'].includes(m.type()))active?.logs.push({type:m.type(),message:m.text()});});
     const q=new URLSearchParams({backend,kind,mode});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-010-effect-ownership.html?'+q,{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+45000;
     let state=null;
     while(Date.now()<deadline){
      let timer;
      try{state=await Promise.race([page.evaluate(()=>window.lab010??null),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP snapshot timeout')),3000);})]);}
      finally{clearTimeout(timer);}
      active.state=state;
      if(state?.ready)break;
      await sleep(100);
     }
     assert(state?.ready,'Readiness deadline exceeded');
     assert.equal(state.error,null);assert.equal(state.backend,backend);
     assert.equal(state.cycles.length,3);assert.deepEqual(state.gpuErrors,[]);
     assert(!active.logs.some(x=>x.type==='error'||x.type==='pageerror'),JSON.stringify(active.logs));
     reports.push({...active,state});active=null;
    }finally{await page.close();}
   }
  }finally{await browser.close();browser=null;}
 }
 const summary=reports.map(r=>({backend:r.backend,kind:r.kind,mode:r.mode,adapter:r.state.adapter,cycles:r.state.cycles.map(c=>({i:c.i,active:c.active,remaining:c.remaining,ownerRemaining:c.ownerRemaining,textures:c.afterEffect.textures,bytes:c.afterEffect.texturesSize,pixel:c.pixel})),cleanup:r.state.beforeCleanup.textures-r.state.afterImplicitCleanup.textures,afterOwnerCleanup:r.state.afterOwnerCleanup}));
 console.log('OSS_LAB010_BASELINE_DIAGNOSTIC '+JSON.stringify(summary));
 for(const backend of ['webgpu','webgl'])for(const kind of ['smaa','fxaa','gaussianBlur']){
  const group=reports.filter(r=>r.backend===backend&&r.kind===kind);
  const imp=group.find(r=>r.mode==='implicit'),exp=group.find(r=>r.mode==='explicit'),pass=group.find(r=>r.mode==='pass');
  assert(exp.state.cycles.every(c=>c.remaining.color&&!c.ownerRemaining.color),'Explicit owner control failed');
  assert(pass.state.cycles.every(c=>c.remaining.color),'Pass owner control failed');
  for(let i=0;i<3;i++)assert(imp.state.cycles[i].pixel.every((v,k)=>Math.abs(v-exp.state.cycles[i].pixel[k])<=2),'Implicit/explicit pixel mismatch');
 }
 console.log('OSS_LAB010_BASELINE_CAPTURED');
}catch(e){error=String(e.stack??e);console.error('LAB010_FAILURE '+JSON.stringify(active));throw e;}
finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
