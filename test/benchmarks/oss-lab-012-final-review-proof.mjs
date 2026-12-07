import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from './utils/server.js';
import puppeteer from 'puppeteer';

const [kind, variant] = process.argv.slice(2);
const configs = {
 release: {
  filter: 'ReadbackBuffer requires release before reuse',
  baseline: 'e3aa1c6bcb27ded315e4f164d5220c8616a996c5',
  candidate: '46b7277b18c6c5d3c244dc670087f3d833f3e0c1',
  failure: 'Held readback must reject reuse and preserve its buffer.',
  assertions: 3
 },
 range: {
  filter: 'Readback preserves bytes beyond requested count',
  baseline: '3c422da9d3f81555fed010eb5c614973d0dca153',
  candidate: '0deedcc5f699841250b916ebe3140148061669b8',
  failure: 'Only the requested bytes are overwritten.',
  assertions: 2
 },
 pbo: {
  filter: 'Compute PBO preserves the first result after storage disposal',
  baseline: '61b07346c8b8fee1a362947b9d339844e61fe7e5',
  candidate: '3a8e183baa6bad6e16876e5511fc737fa6c4922f',
  failure: 'First render after storage disposal uses the computed data.',
  assertions: 4
 }
};
const cfg = configs[kind];
assert(cfg && ['baseline','candidate'].includes(variant));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse','HEAD'),cfg[variant]);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab012-final-review-results';
await mkdir(dir,{recursive:true});
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
const report={kind,variant,head:cfg[variant],tests:[],assertions:[],logs:[],adapters:{}};
try {
 browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
 const page=await browser.newPage();
 await page.bringToFront();
 page.on('pageerror', e=>report.logs.push({type:'pageerror',message:String(e)}));
 page.on('console', m=>{if(['warn','error'].includes(m.type()))report.logs.push({type:m.type(),message:m.text()});});
 await page.evaluateOnNewDocument(()=>{
  window.labReview={tests:[],assertions:[]};
  const timer=setInterval(()=>{
   if(!window.QUnit)return;
   clearInterval(timer);
   QUnit.on('testEnd',t=>window.labReview.tests.push({name:t.name,status:t.status,errors:t.errors.map(e=>e.message)}));
   QUnit.log(a=>window.labReview.assertions.push({name:a.name,result:a.result,message:a.message}));
  },1);
 });
 const origin='http://127.0.0.1:'+server.address().port;
 await page.goto(origin+'/test/unit/UnitTests.html?'+new URLSearchParams({filter:cfg.filter}),{waitUntil:'load',timeout:60000});
 const deadline=Date.now()+90000;
 let state;
 while(Date.now()<deadline){
  state=await page.evaluate(()=>({stats:window._QUnitStats??null,...window.labReview}));
  if(state.stats)break;
  await sleep(100);
 }
 assert(state?.stats,'QUnit deadline exceeded');
 Object.assign(report,state);
 report.adapters=await page.evaluate(async backends=>{
  const {getSharedRenderer}=await import('/test/unit/src/nodes/tsl/gpu-test-utils.js');
  const result={};
  for(const name of backends){
   const renderer=await getSharedRenderer(name);
   if(!renderer){result[name]=null;continue;}
   if(name==='webgpu'){
    const a=renderer.backend.device?.adapterInfo;
    result[name]=a?{vendor:a.vendor,architecture:a.architecture,isFallbackAdapter:a.isFallbackAdapter}:null;
   }else{
    const gl=renderer.backend.gl,e=gl.getExtension('WEBGL_debug_renderer_info');
    result[name]=e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   }
  }
  return result;
 },['webgl']);
 for(const name of ['webgl']){
  const adapter=report.adapters[name];
  if(name==='webgpu')assert(adapter?.vendor?.toLowerCase()==='nvidia'&&adapter.isFallbackAdapter===false);
  else assert(typeof adapter==='string'&&/nvidia/i.test(adapter)&&!/swiftshader|llvmpipe|software/i.test(adapter));
 }
 assert.equal(report.stats.total,1);
 assert.equal(report.tests.length,1);
 assert.equal(report.assertions.length,cfg.assertions,'Missing assertion evidence');
 assert(!report.assertions.some(a=>/SKIPPED:/i.test(a.message??'')),'Soft skip is not qualification');
 assert(!report.logs.some(l=>l.type==='pageerror'),'Page error');
 const t=report.tests[0];
 assert.equal(t.name,cfg.filter);
 assert.equal(t.status,variant==='baseline'?'failed':'passed');
 const failed=report.assertions.filter(a=>a.result!==true);
 if(variant==='baseline'){
  assert.deepEqual(t.errors,[cfg.failure]);
  assert.deepEqual(failed.map(a=>a.message),[cfg.failure]);
 }else{
  assert.equal(t.errors.length,0);
  assert.equal(failed.length,0);
 }
 console.log('OSS_LAB012_FINAL_REVIEW_PASS '+JSON.stringify({kind,variant,head:report.head,adapters:report.adapters,stats:report.stats,tests:report.tests,assertions:report.assertions.length}));
} catch(e) {
 report.error=String(e.stack??e);
 console.error('OSS_LAB012_FINAL_REVIEW_FAILED '+JSON.stringify(report));
 throw e;
} finally {
 await writeFile(dir+'/'+kind+'-'+variant+'.json',JSON.stringify(report,null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
