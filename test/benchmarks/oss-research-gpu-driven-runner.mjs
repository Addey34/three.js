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
 await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-gpu-driven.html',{waitUntil:'load',timeout:60000});
 await page.waitForFunction(()=>window.ossIndirect?.ready,{timeout:90000});
 const result=await page.evaluate(()=>window.ossIndirect);
 await mkdir('oss-indirect-results',{recursive:true});
 await writeFile('oss-indirect-results/result.json',JSON.stringify({result,logs},null,2));
 console.log('OSS_INDIRECT '+JSON.stringify({error:result.error,adapter:result.adapter,gpuErrors:result.gpuErrors,lost:result.lost,logs,cases:result.cases.map(c=>({name:c.name,expectedCount:c.expected.length,command:c.command,compactedCount:c.compacted.length,idsMatch:JSON.stringify([...c.compacted].sort((a,b)=>a-b))===JSON.stringify(c.expected),gpuImage:c.gpuImage,cpuImage:c.cpuImage,preReadback:c.preReadback,cpuCommand:c.cpuCommand,cpuIdsUnchanged:c.cpuIdsUnchanged}))}));
 assert.equal(result.error,null);
 assert.deepEqual(result.gpuErrors,[]);
 assert(result.lost.every(reason=>reason==='destroyed'));
 assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
 assert.equal(result.cases.length,6);
 assert.deepEqual(result.cases.map(c=>c.expected.length),[256,64,0,12,256,0]);
 for(const c of result.cases){
   assert.deepEqual(c.command,[6,c.expected.length,0,0],c.name+' indirect args');
   assert.deepEqual([...c.compacted].sort((a,b)=>a-b),c.expected,c.name+' visible IDs');
   assert.equal(new Set(c.compacted).size,c.expected.length);
   assert.deepEqual(c.gpuImage,c.cpuImage,c.name+' pixel equality');
   assert.equal(c.gpuImage.bytes,65536);
   assert.equal(c.gpuImage.red,c.expected.length*16);
   assert.equal(c.preReadback,0);
   assert.deepEqual(c.cpuCommand,[0,0,0,0]);
   assert(c.cpuIdsUnchanged);
 }
 console.log('OSS_INDIRECT_PASS');
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
