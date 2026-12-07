import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31',review='cc89c9951e5a54542b23b2c0fc593e365e1c6a1c',source='src/renderers/webgpu/utils/WebGPUUtils.js';
assert.equal(git('rev-parse','HEAD:src'),'34308964ffca820e2624be0f651112c4a78f3e80');
assert.equal(git('diff','--name-only','HEAD','--','src','test/unit'),'');
assert.equal(git('diff','--name-only',review,'HEAD','--','src','test/unit'),'');
const original=execFileSync('git',['show',base+':'+source]);
const candidate=execFileSync('git',['show',review+':'+source]);
assert(!original.equals(candidate));
const out='oss-lab008-external-review-proof-results';await mkdir(out);
const server=createServer(),reports=[];let browser,error=null;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false});
 const origin='http://127.0.0.1:'+server.address().port;
 for(const variant of ['baseline','candidate']){
  const page=await browser.newPage(),logs=[];let served=0;
  try{
   await page.setCacheEnabled(false);
   await page.setRequestInterception(true);
   const bytes=variant==='baseline'?original:candidate;
   page.on('request',req=>{
    if(req.url()===origin+'/'+source){served++;void req.respond({status:200,contentType:'text/javascript',body:bytes});}
    else void req.continue();
   });
   page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
   await page.goto(origin+'/test/benchmarks/oss-lab-008-external-review-proof.html',{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab008Proof?.ready,{timeout:120000});
   const result=await page.evaluate(()=>window.lab008Proof);
   reports.push({variant,served,sourceSHA256:createHash('sha256').update(bytes).digest('hex'),result,logs});
   assert.equal(served,1);assert.equal(result.error,null);assert.deepEqual(result.gpuErrors,[]);assert.deepEqual(logs,[]);
   assert.equal(result.tests.length,3);
   const metadata=result.tests.find(t=>t.name==='external GPU texture sample metadata');
   const gpu=result.tests.find(t=>t.name==='load individual samples of an external GPU texture');
   const mrt=result.tests.find(t=>t.name==='render pipelines honor the formats of all color attachments');
   assert(metadata&&gpu&&mrt);assert.equal(mrt.status,'passed');
   assert(!result.assertions.some(a=>a.message?.startsWith('SKIPPED:')));
   const assertions=result.assertions.filter(a=>a.name===gpu.name);
   if(variant==='baseline'){
    assert.equal(metadata.status,'failed');assert.deepEqual(metadata.errors,['Multisampled external texture.']);
    assert.equal(gpu.status,'failed');assert.deepEqual(gpu.errors,['Shader binding uses four samples.']);
    assert.equal(assertions.filter(a=>a.message?.startsWith('Sample ')).length,0);
   }else{
    assert.equal(metadata.status,'passed');assert.equal(gpu.status,'passed');
    for(let i=0;i<4;i++){const a=assertions.find(a=>a.message==='Sample '+i+'.');assert(a?.result);assert.deepEqual(a.actual,[51*(i+1),0,0,255]);}
    assert(assertions.some(a=>a.message==='No GPU validation error.'&&a.result));
   }
  }finally{await page.close();}
 }
 console.log('OSS_LAB008_REVIEW_PROOF_PASS '+JSON.stringify(reports.map(x=>({variant:x.variant,sourceSHA256:x.sourceSHA256,adapter:x.result.adapter,tests:x.result.tests,samples:x.result.assertions.filter(a=>/^Sample [0-3]\.$/.test(a.message??'')).map(a=>a.actual)}))));
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
