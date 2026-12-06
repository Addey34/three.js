import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer();let browser,result=null;const logs=[];
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 const page=await browser.newPage();page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
 await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-006-cost.html',{waitUntil:'load',timeout:60000});
 await page.waitForFunction(()=>window.ossLab006Cost?.ready,{timeout:240000});
 result=await page.evaluate(()=>window.ossLab006Cost);
 assert.equal(result.error,null);assert.deepEqual(result.errors,[]);assert.deepEqual(logs,[]);assert.equal(result.report.scenarios.length,14);
 for(const s of result.report.scenarios){assert.equal(s.aa.length,5);assert.equal(s.ab.length,7);}
 console.log('OSS_LAB006_COST_NATIVE '+JSON.stringify({adapter:result.adapter,iterations:result.report.iterations,scenarios:result.report.scenarios.map(({name,expected,summary})=>({name,expected,summary}))}));
}finally{await mkdir('oss-lab006-cost-results',{recursive:true});await writeFile('oss-lab006-cost-results/native-cost.json',JSON.stringify({result,logs},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
