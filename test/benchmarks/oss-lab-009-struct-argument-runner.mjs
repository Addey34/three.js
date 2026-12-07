import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const original='ac926522cc6c56dbf89c9d914791da28367b4b31';
const source='src/nodes/tsl/TSLCore.js';
assert.deepEqual(git('diff','--name-only',original,'HEAD','--','src').split('\n'),[source]);
const originalBytes=execFileSync('git',['show',original+':'+source]);
const candidateBytes=execFileSync('git',['show','HEAD:'+source]);
assert(!originalBytes.equals(candidateBytes));
assert.equal(git('diff','--name-only','HEAD','--','src'),'');
const out='oss-lab009-struct-argument-r2-results';await mkdir(out);
const reports=[],server=createServer();let browser,error=null,active=null,served=0,bytes=originalBytes;
const handler=server.listeners('request')[0];
assert.equal(server.listenerCount('request'),1);
server.removeListener('request',handler);
server.on('request',(req,res)=>{
 if(req.method==='GET'&&req.url==='/'+source){
  served++;
  res.writeHead(200,{'Content-Type':'application/javascript','Content-Length':bytes.length,'Cache-Control':'no-store'});res.end(bytes);
 }else handler(req,res);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false});
 for(const variant of ['baseline','candidate'])for(const backend of ['webgpu','webgl'])for(const kind of ['direct','context','var','nested'])for(const cross of [false,true])for(let repeat=0;repeat<2;repeat++){
  const page=await browser.newPage(),logs=[];
  try{
   active={variant,backend,kind,cross,repeat,logs,phase:'navigation'};
   served=0;bytes=variant==='baseline'?originalBytes:candidateBytes;
   await page.setCacheEnabled(false);
   page.on('requestfailed',req=>logs.push({type:'requestfailed',message:req.url()+' '+req.failure()?.errorText}));
   page.on('response',res=>{if(res.status()>=400)logs.push({type:'http-error',message:res.status()+' '+res.url()});});
   console.log('LAB009_CASE '+JSON.stringify({variant,backend,kind,cross,repeat}));
   page.on('pageerror',e=>logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['error','warn'].includes(m.type()))logs.push({type:m.type(),message:m.text()});});
   const q=new URLSearchParams({backend,kind,cross:cross?'1':'0'});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-009-struct-argument.html?'+q,{waitUntil:'load',timeout:60000});
   active.phase='wait-ready';
   await page.waitForFunction(()=>window.lab009?.ready,{timeout:45000});
   const state=await page.evaluate(()=>window.lab009);
   active.state=state;
   assert.equal(state.error,null);
   const missing=state.lookups.filter(x=>!x.found),pixelOK=state.frames.length===3&&state.frames.every(f=>f.pixel?.length===4&&f.pixel.every((v,i)=>Math.abs(v-f.expected[i])<=2)&&!f.validation&&!f.renderError);
   assert.equal(served,1,'Expected one source module');
   const report={variant,backend,kind,cross,repeat,state,logs,missing:missing.length,pixelOK:!!pixelOK};
   reports.push(report);
   assert.equal(state.error,null);assert.equal(state.backend,backend);
   assert(state.lookups.length>0,'No struct lookup witnessed');
   assert(state.registrations.length>0,'No struct registration witnessed');
   // A negative observation is data, not a harness failure. Verify the
   // control separately and report all cross-stage diagnostics.
   active=null;
  }catch(e){
   if(active){
    active.error=String(e.stack??e);active.served=served;
    // CDP snapshot is bounded; do not hang if renderer thread is blocked.
    let timer;
    try{active.state=await Promise.race([page.evaluate(()=>window.lab009??null),new Promise(ok=>{timer=setTimeout(()=>ok({snapshot:'timed-out'}),3000);})]);}
    catch(snapshotError){active.snapshotError=String(snapshotError);}
    finally{clearTimeout(timer);}
    console.error('LAB009_CASE_FAILED '+JSON.stringify(active));
   }
   throw e;
  }finally{await page.close();}
 }
 const clean=r=>r.pixelOK&&r.missing===0&&!r.state.validation&&!r.state.renderError&&r.state.gpuErrors.length===0&&!r.logs.some(l=>['error','pageerror','requestfailed','http-error'].includes(l.type));
 const summary=[];
 for(const variant of ['baseline','candidate'])for(const backend of ['webgpu','webgl'])for(const kind of ['direct','context','var','nested'])for(const cross of [false,true]){
  const group=reports.filter(r=>r.variant===variant&&r.backend===backend&&r.kind===kind&&r.cross===cross);
  assert.equal(group.length,2);
  summary.push({variant,backend,kind,cross,clean:group.filter(clean).length,missing:group.map(r=>r.missing),frames:group.map(r=>r.state.frames),functionBuilds:group.map(r=>r.state.functionBuilds),errors:group.flatMap(r=>r.logs.filter(x=>x.type==='error'||x.type==='pageerror').map(x=>x.message)).filter((v,i,a)=>a.indexOf(v)===i),validation:group.map(r=>r.state.validation)});
 }
 const baseline=reports.filter(r=>r.variant==='baseline'),candidate=reports.filter(r=>r.variant==='candidate');
 // Full matrix is retained in result.json; console contains compact diagnostics.
 const compact=summary.map(({frames,functionBuilds,errors,...s})=>({...s,badPixels:frames.flat().filter(f=>!f.pixel||f.pixel.some((v,i)=>Math.abs(v-f.expected[i])>2)).length,reusedFunction: functionBuilds.map(events=>events.some((e,i)=>events.slice(0,i).some(p=>p.name===e.name&&p.stage===e.stage&&p.id===e.id))),errors:errors.length}));
 console.log('OSS_LAB009_ARGUMENT_DIAGNOSTIC '+JSON.stringify({trials:reports.length,adapter:reports[0].state.adapter,baselineClean:baseline.filter(clean).length,candidateClean:candidate.filter(clean).length,summary:compact}));
 assert(baseline.filter(r=>!r.cross&&r.kind==='direct').every(clean),'Original control failed');
 assert(baseline.filter(r=>r.cross&&r.kind==='direct').every(r=>r.missing>0),'Original defect not reproduced');
 const failures=candidate.filter(r=>!clean(r)).map(r=>({backend:r.backend,kind:r.kind,cross:r.cross,repeat:r.repeat,missing:r.missing,frames:r.state.frames}));
 console.log('OSS_LAB009_ARGUMENT_CAPTURED '+JSON.stringify({trials:reports.length,frames:reports.reduce((n,r)=>n+r.state.frames.length,0),candidateClean:candidate.filter(clean).length,candidateTotal:candidate.length,failures}));
 assert(candidate.every(clean),'Candidate composition incomplete');
 console.log('OSS_LAB009_ARGUMENT_PASS');
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
