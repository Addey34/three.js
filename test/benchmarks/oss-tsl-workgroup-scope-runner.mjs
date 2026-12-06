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
  assert.equal(result.results.length,8);
  assert.equal(new Set(result.results.map(r=>r.mode+'/'+r.offset)).size,8);
  for(const r of result.results.filter(r=>r.mode==='inline'))assert.equal(r.outcome,'MATCH',JSON.stringify(r));
  assert(!logs.some(x=>x.type==='pageerror'));
  for(const r of result.results)assert.equal(r.outcome,'MATCH',JSON.stringify(r));
  assert.deepEqual(result.gpuErrors,[]);
  assert.deepEqual(logs,[]);
  console.log('OSS_SCOPE_CANDIDATE_PASS');
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
