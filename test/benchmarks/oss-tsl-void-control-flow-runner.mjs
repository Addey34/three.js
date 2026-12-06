import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const variant=process.env.OSS_VARIANT;
assert(['baseline','candidate'].includes(variant));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try {
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage();
  const logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-void-control-flow.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossControl?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossControl);
  await mkdir('oss-tsl-control-results',{recursive:true});
  await writeFile('oss-tsl-control-results/result.json',JSON.stringify({variant,result,logs},null,2));
  console.log('OSS_VOID_CONTROL '+JSON.stringify({variant,result,logs}));
  assert.equal(result.error,null);
  for(const key of ['gpuErrors','glErrors','lost'])assert.deepEqual(result[key],[]);
  assert.deepEqual(logs,[]);
  assert.deepEqual(result.results.map(r=>r.backend+'/'+r.mode+'/'+r.enabled).sort(),['webgpu/layout/false','webgpu/layout/true','webgpu/native/false','webgpu/native/true','webgl/native/false','webgl/native/true'].sort());
  for(const r of result.results){
    assert.equal(r.sentinel,91);
    assert.equal(r.value,variant==='candidate'?r.expected:0,JSON.stringify(r));
  }
  console.log('OSS_VOID_CONTROL_PASS '+variant);
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
