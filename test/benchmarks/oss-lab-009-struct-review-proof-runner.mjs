import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31',review='150ffaa22eb0aefc2c695405b91e9cbc5696bbc5',source='src/nodes/tsl/TSLCore.js';
assert.equal(git('diff','--name-only',review,'HEAD','--','src','test/unit'),'');
assert.equal(git('diff','--name-only','HEAD','--','src','test/unit'),'');
assert.deepEqual(git('diff','--name-only',base,review).split('\n').sort(),[source,'test/unit/src/nodes/tsl/TSLFnLayout.tests.js'].sort());
const original=execFileSync('git',['show',base+':'+source]),candidate=execFileSync('git',['show',review+':'+source]);
assert(!original.equals(candidate));
const out='oss-lab009-struct-review-proof-results';await mkdir(out);
const reports=[],server=createServer();let browser,error=null,bytes=original,served=0,active=null;
const handler=server.listeners('request')[0];assert.equal(server.listenerCount('request'),1);server.removeListener('request',handler);
server.on('request',(req,res)=>{
 if(req.method==='GET'&&req.url==='/'+source){served++;res.writeHead(200,{'Content-Type':'application/javascript','Content-Length':bytes.length,'Cache-Control':'no-store'});res.end(bytes);}
 else handler(req,res);
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false});
 for(const variant of ['baseline','candidate']){
  const page=await browser.newPage(),logs=[];active={variant,logs};bytes=variant==='baseline'?original:candidate;served=0;
  try{
   await page.setCacheEnabled(false);
   page.on('pageerror',e=>logs.push({type:'pageerror',message:String(e)}));
   page.on('console',m=>{if(m.type()==='error')logs.push({type:'error',message:m.text()});});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-009-struct-review-proof.html',{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab009Proof?.ready,{timeout:90000});
   const result=await page.evaluate(()=>window.lab009Proof);
   reports.push({variant,served,sourceSHA256:createHash('sha256').update(bytes).digest('hex'),result,logs});active=null;
   assert.equal(served,1);assert.equal(result.error,null);assert.equal(result.tests.length,2);
   assert.equal(result.assertions.length,12);assert(!result.assertions.some(a=>a.message?.startsWith('SKIPPED:')));
   assert.deepEqual(result.gpuErrors,[]);assert.equal(result.glError,0);
   for(const backend of ['webgpu','webgl']){
    const t=result.tests.find(t=>t.name.endsWith('['+backend+']'));
    assert(t);
    const a=result.assertions.filter(x=>x.name===t.name);
    assert.equal(a.length,6);
    for(const mode of ['direct','context','variable']){
     const cross=a.find(x=>x.message===mode+' cross-stage'),reused=a.find(x=>x.message===mode+' reused function');
     assert(cross&&reused);
     if(variant==='baseline'){assert.equal(cross.result,false);assert.deepEqual(cross.actual,[255,127,64,255]);}
     else{assert.equal(cross.result,true);assert.equal(reused.result,true);}
    }
    assert.equal(t.status,variant==='baseline'?'failed':'passed');
   }
   if(variant==='candidate')assert.deepEqual(logs,[]);
   else{assert(logs.length>0);assert(logs.every(x=>x.type==='error'&&x.message.includes('not found in struct "SharedLayoutParams"')));}
  }finally{await page.close();}
 }
 console.log('OSS_LAB009_REVIEW_PROOF_PASS '+JSON.stringify(reports.map(r=>({variant:r.variant,adapters:r.result.adapters,tests:r.result.tests.map(t=>({name:t.name,status:t.status})),passed:r.result.assertions.filter(a=>a.result).length,total:r.result.assertions.length,sourceSHA256:r.sourceSHA256}))));
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),error,active,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
