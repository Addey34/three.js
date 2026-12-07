import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const original='ac926522cc6c56dbf89c9d914791da28367b4b31';
const source='src/nodes/tsl/TSLCore.js';
assert.deepEqual(git('diff','--name-only',original,'HEAD','--','src').split('\n'),[source]);
const originalBytes=execFileSync('git',['show',original+':'+source]);
const candidateBytes=execFileSync('git',['show','HEAD:'+source]);
const previousBytes=execFileSync('git',['show','3d11316d2b980c693c37f841dd92ca4d64858c16:'+source]);
assert(!previousBytes.equals(candidateBytes));
assert(!originalBytes.equals(candidateBytes));
assert.equal(git('diff','--name-only','HEAD','--','src'),'');
const priorHead='e7cb21e6cf98fe11ae06cc66f08aa0cef47354c7';
assert.equal(git('diff','--name-only',priorHead,'HEAD','--','src','test/benchmarks/oss-lab-009-struct-perf.js','test/benchmarks/oss-lab-009-struct-perf.html'),'');
assert.equal(git('diff','--name-only','HEAD','--','src','test/benchmarks/oss-lab-009-struct-perf.js','test/benchmarks/oss-lab-009-struct-perf.html'),'');
const priorBytes=await readFile('oss-lab009-struct-perf-r3-results/result.json');
const prior=JSON.parse(priorBytes);
assert.equal(prior.head,priorHead);
assert.match(prior.error,/Readiness deadline exceeded/);
assert.equal(prior.reports.length,58);
assert.equal(prior.active?.arm,'A');
assert.equal(prior.active?.backend,'webgl');
assert.equal(prior.active?.kind,'struct');
assert.equal(prior.active?.repeat,2);
assert.equal(prior.active?.state?.ready,false);
const orders=[['A','B','C','D'],['B','C','D','A'],['C','D','A','B'],['D','A','B','C']];
const matrix=[];
for(const backend of ['webgpu','webgl'])for(const kind of ['ordinary','struct'])for(let repeat=0;repeat<4;repeat++)for(const arm of orders[repeat])matrix.push({backend,kind,repeat,arm});
function verifyReport(r,expected){
 for(const key of ['backend','kind','repeat','arm'])assert.equal(r[key],expected[key]);
 assert.equal(r.variant,r.arm==='D'?'optimized':r.arm==='C'?'previous':'baseline');
 const s=r.state;
 assert.equal(s.ready,true);assert.equal(s.error,null);assert.equal(s.backend,r.backend);
 assert.deepEqual(s.gpuErrors,[]);
 assert(!r.logs.some(x=>['error','pageerror','requestfailed','http-error'].includes(x.type)));
 if(r.backend==='webgpu'){
  assert.equal(s.adapter.vendor.toLowerCase(),'nvidia');assert.equal(s.adapter.isFallbackAdapter,false);assert(s.adapter.architecture);
 }else{assert.match(s.adapter.renderer,/nvidia/i);assert(!/swiftshader|llvmpipe|software/i.test(s.adapter.renderer));}
 assert.equal(s.samples.length,11);
 for(let i=0;i<11;i++){
  const v=s.samples[i];
  assert.equal(v.i,i);assert.equal(v.warmup,i<3);assert.equal(v.builds,1);assert.equal(v.calls,64);
  assert(Number.isFinite(v.buildMs)&&v.buildMs>=0);assert(v.vertexLength>0&&v.fragmentLength>0);assert.equal(v.validation,null);
  assert(v.pixel.length===4&&v.pixel.every((x,k)=>Math.abs(x-[64,128,255,255][k])<=2));
 }
}
prior.reports.forEach((r,i)=>verifyReport(r,matrix[i]));
const inherited=56,priorSHA256=createHash('sha256').update(priorBytes).digest('hex');
const out='oss-lab009-struct-perf-r4-results';await mkdir(out);
const reports=prior.reports.slice(0,inherited).map(r=>({...r,origin:'R3'})),server=createServer();
console.log('LAB009_RESUME '+JSON.stringify({inherited,discardedPartial:2,remaining:8,priorSHA256}));let browser,error=null,active=null,served=0,bytes=originalBytes;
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
 for(let start=inherited;start<matrix.length;start+=4){
  browser=await puppeteer.launch({headless:false});
  try{
   for(const {backend,kind,repeat,arm} of matrix.slice(start,start+4)){
  const variant=arm==='D'?'optimized':arm==='C'?'previous':'baseline';
  const page=await browser.newPage(),logs=[];
  try{
   active={variant,arm,backend,kind,repeat,logs,phase:'navigation'};
   served=0;bytes=variant==='baseline'?originalBytes:variant==='previous'?previousBytes:candidateBytes;
   await page.setCacheEnabled(false);
   page.on('requestfailed',req=>logs.push({type:'requestfailed',message:req.url()+' '+req.failure()?.errorText}));
   page.on('response',res=>{if(res.status()>=400)logs.push({type:'http-error',message:res.status()+' '+res.url()});});
   console.log('LAB009_CASE '+JSON.stringify({variant,arm,backend,kind,repeat}));
   page.on('pageerror',e=>logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(['error','warn'].includes(m.type()))logs.push({type:m.type(),message:m.text()});});
   const q=new URLSearchParams({backend,kind});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-009-struct-perf.html?'+q,{waitUntil:'load',timeout:60000});
   active.phase='wait-ready';
   // Poll from Node rather than relying on page animation frames.
   const deadline=performance.now()+45000;
   let state=null;
   while(performance.now()<deadline){
    let timer;
    try{
     state=await Promise.race([
      page.evaluate(()=>window.lab009?.ready===true?window.lab009:null),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP readiness snapshot timed out')),Math.min(3000,Math.max(1,deadline-performance.now())));})
     ]);
    }finally{clearTimeout(timer);}
    if(state!==null)break;
    await sleep(Math.min(100,Math.max(0,deadline-performance.now())));
   }
   assert(state?.ready===true,'Readiness deadline exceeded');
   active.state=state;
   assert.equal(state.error,null);
   assert.equal(served,1,'Expected one source module');
   assert.equal(state.backend,backend);
   assert.equal(state.samples.length,11);
   assert.equal(state.samples.filter(x=>!x.warmup).length,8);
   assert.deepEqual(state.gpuErrors,[]);
   assert(!logs.some(x=>['error','pageerror','requestfailed','http-error'].includes(x.type)),JSON.stringify(logs));
   const report={variant,arm,backend,kind,repeat,state,logs,origin:'R4'};
   verifyReport(report,matrix[reports.length]);
   reports.push(report);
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
  }finally{await browser.close();browser=null;}
 }
 assert.equal(reports.length,64);
 const median=values=>{const a=values.slice().sort((x,y)=>x-y),n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2;};
 const summary=[];
 for(const backend of ['webgpu','webgl'])for(const kind of ['ordinary','struct'])for(let repeat=0;repeat<4;repeat++){
  const group=reports.filter(r=>r.backend===backend&&r.kind===kind&&r.repeat===repeat);
  assert.equal(group.length,4);
  const arms=Object.fromEntries(group.map(r=>[r.arm,r.state.samples.filter(s=>!s.warmup)]));
  for(let i=0;i<8;i++){
   assert.equal(arms.A[i].calls,arms.B[i].calls);
   assert.equal(arms.A[i].calls,arms.C[i].calls);
   assert.equal(arms.A[i].calls,arms.D[i].calls);
  }
  const [A,B,C,D]=['A','B','C','D'].map(k=>median(arms[k].map(s=>s.buildMs)));
  const base=(A+B)/2;
  summary.push({backend,kind,repeat,origin:group[0].origin,A,B,C,D,noisePct:base?100*Math.abs(A-B)/base:null,previousDeltaPct:base?100*(C-base)/base:null,optimizedDeltaPct:base?100*(D-base)/base:null,layoutCalls:arms.A[0].calls});
 }
 console.log('OSS_LAB009_PERF_R4_CAPTURED '+JSON.stringify({trials:reports.length,inherited,newTrials:8,priorSHA256,warmups:192,measurements:512,adapter:reports[0].state.adapter,summary}));
 console.log('OSS_LAB009_PERF_R4_WITNESSES_PASS');
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports,inherited,priorSHA256},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
