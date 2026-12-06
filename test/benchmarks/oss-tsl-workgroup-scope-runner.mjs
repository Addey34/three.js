import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage(),logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-workgroup-scope.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossScope?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossScope);
  await mkdir('oss-tsl-scope-results',{recursive:true});
  await writeFile('oss-tsl-scope-results/result.json',JSON.stringify({result,logs},null,2));
  console.log('OSS_SCOPE '+JSON.stringify({result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.lost,[]);
  assert.equal(result.results.length,16);
  assert.equal(new Set(result.results.map(r=>r.mode+'/'+r.offset)).size,16);
  for(const r of result.results.filter(r=>r.mode==='inline'))assert.equal(r.outcome,'MATCH',JSON.stringify(r));
  assert(!logs.some(x=>x.type==='pageerror'));
  const variant=process.env.OSS_VARIANT;
  assert(['baseline','candidate'].includes(variant));
  const failures=result.results.filter(r=>r.outcome!=='MATCH');
  if(variant==='candidate'){
    assert.equal(failures.length,0,JSON.stringify(failures));
    assert.deepEqual(result.gpuErrors,[]);
    assert.deepEqual(logs,[]);
    assert.equal(result.cacheCounts.dependentBuilds,2,'dependent layout built once per builder');
  }else{
    // Atomic caller access registers its declaration, so atomic may already work.
    assert.deepEqual(failures.map(r=>r.mode+'/'+r.offset).sort(),['dependentCache/11','nestedLayout/11','reusedLayout/11']);
    for(const r of failures)assert.equal(r.outcome,'GPU_ERROR');
    assert.equal(result.cacheCounts.dependentBuilds,1);
  }
  assert.equal(result.cacheCounts.pureBuilds,1,'pure layout still shared between builders');
  console.log('OSS_SCOPE_AB_PASS '+JSON.stringify({variant,cacheCounts:result.cacheCounts,failures:failures.map(r=>r.mode+'/'+r.offset)}));
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
