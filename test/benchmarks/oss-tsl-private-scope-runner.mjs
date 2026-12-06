import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const variant=process.env.OSS_VARIANT;
assert(['baseline','cacheCandidate'].includes(variant));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage(),logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-private-scope.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossPrivate?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossPrivate);
  await mkdir('oss-tsl-private-results',{recursive:true});
  await writeFile('oss-tsl-private-results/result.json',JSON.stringify({variant,result,logs},null,2));
  console.log('OSS_PRIVATE '+JSON.stringify({variant,result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.lost,[]);
  assert.equal(result.results.length,10);
  assert.equal(new Set(result.results.map(r=>r.mode+'/'+r.offset)).size,10);
  for(const r of result.results.filter(r=>['nativePrivate','parameterReturn'].includes(r.mode)))assert.equal(r.outcome,'MATCH',JSON.stringify(r));
  assert(!logs.some(x=>x.type==='pageerror'));
  console.log('OSS_PRIVATE_CONTROLS_PASS '+variant);
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
