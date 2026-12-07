import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from './utils/server.js';
import puppeteer from 'puppeteer';

const [kind, variant] = process.argv.slice(2);
const configs = {
 ownership: {
  filter: 'Disposes both history textures',
  baseline: '3fbb08481cd2b93039f34fe464043ce1b5485c89',
  candidate: 'f993f5632171c2b990d5b7cb4b72e6e6d93d69b2',
  failures: /cloned depth belongs|owned history textures are released/i,
  suffixes: ['[webgpu]', '[webgl]'],
  backends: ['webgpu', 'webgl']
 },
 resolve: {
  filter: 'Shared depth fallback preserves current color',
  baseline: '7973f96955ec0ed17841054871be4cd4664c7268',
  candidate: '14a8d0dd52cfe324b45bb3a4b63266ce7f85cd20',
  failures: /Current color survives the depth attachment change on frame [13]\./,
  suffixes: ['[render]', '[clear]'],
  backends: ['webgl']
 }
};
const cfg = configs[kind];
assert(cfg && ['baseline','candidate'].includes(variant));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse','HEAD'),cfg[variant]);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab011-final-review-results';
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
 },cfg.backends);
 for(const name of cfg.backends){
  const adapter=report.adapters[name];
  if(name==='webgpu')assert(adapter?.vendor?.toLowerCase()==='nvidia'&&adapter.isFallbackAdapter===false);
  else assert(typeof adapter==='string'&&/nvidia/i.test(adapter)&&!/swiftshader|llvmpipe|software/i.test(adapter));
 }
 assert.equal(report.stats.total,2);
 assert.equal(report.tests.length,2);
 assert(report.assertions.length>2,'Missing assertion evidence');
 assert(!report.assertions.some(a=>/SKIPPED:/i.test(a.message??'')),'Soft skip is not qualification');
 assert(!report.logs.some(l=>l.type==='pageerror'),'Page error');
 for(const suffix of cfg.suffixes){
  const t=report.tests.find(t=>t.name.endsWith(suffix));
  assert(t,'Missing test '+suffix);
  assert.equal(t.status,variant==='baseline'?'failed':'passed');
  if(variant==='baseline'){
   assert(t.errors.length>0);
   assert(t.errors.every(e=>cfg.failures.test(e)),'Unexpected baseline failure '+JSON.stringify(t));
   if(kind==='resolve')assert.equal(t.errors.length,2);
  }
 }
 if(variant==='candidate')assert(report.assertions.every(a=>a.result===true));
 console.log('OSS_LAB011_FINAL_REVIEW_PASS '+JSON.stringify({kind,variant,head:report.head,adapters:report.adapters,stats:report.stats,tests:report.tests,assertions:report.assertions.length}));
} catch(e) {
 report.error=String(e.stack??e);
 console.error('OSS_LAB011_FINAL_REVIEW_FAILED '+JSON.stringify(report));
 throw e;
} finally {
 await writeFile(dir+'/'+kind+'-'+variant+'.json',JSON.stringify(report,null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
