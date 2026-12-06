import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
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
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-integration-review.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossCombined?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossCombined);
  await mkdir('oss-combined-results',{recursive:true});
  await writeFile('oss-combined-results/result.json',JSON.stringify({result,logs},null,2));
  console.log('OSS_COMBINED '+JSON.stringify({result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.gpuErrors,[]);
  assert.deepEqual(result.lost,[]);
  assert.deepEqual(logs,[]);
  const expected={'sort opaque items':4,'sort opaque depth edge cases':3,'Void layout functions preserve storage writes':2,'A layout function declares workgroup arrays in each shader':2,'Nested layout functions declare workgroup arrays in each shader':2,'Combined void workgroup layout across shaders':4};
  for(const [name,count] of Object.entries(expected)){
    const t=result.tests.find(t=>t.name===name);
    assert(t,name);
    assert.equal(t.total,count,name);
  }
  assert.equal(result.tests.length,14);
  assert.equal(result.stats.total,29);
  assert.equal(result.stats.failed,0);
  assert(result.tests.every(t=>t.failed===0&&t.assertions.every(a=>a.result&&!String(a.message).includes('SKIPPED:'))));
  console.log('OSS_COMBINED_PASS');
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
