import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const hardware=process.argv.includes('--hardware');
const expectedVendor=process.argv.find(a=>a.startsWith('--expect-vendor='))?.split('=')[1]??'';
const query=hardware?'?hardware=1&vendor='+encodeURIComponent(expectedVendor):'';
const server=createServer();let browser,result=null,environment=null;const logs=[];
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:hardware?[]:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 if(hardware){const session=await browser.target().createCDPSession();try{environment={browser:await browser.version(),system:await session.send('SystemInfo.getInfo')};}finally{await session.detach();}}
 const page=await browser.newPage();page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
 await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-006-strategy.html'+query,{waitUntil:'load',timeout:60000});
 await page.waitForFunction(()=>window.ossLab006Strategy?.ready,{timeout:480000});
 result=await page.evaluate(()=>window.ossLab006Strategy);assert.equal(result.error,null);assert.deepEqual(result.errors,[]);assert.deepEqual(logs,[]);assert.equal(result.report.scenarios.length,36);
 if(hardware){assert.equal(result.adapter?.isFallbackAdapter,false,'physical adapter required');assert(result.adapter?.architecture&&!/swiftshader|llvmpipe|software|warp/i.test(JSON.stringify(result.adapter)),'software or unknown adapter');}
 console.log('OSS_LAB006_STRATEGY_NATIVE '+JSON.stringify({adapter:result.adapter,scenarios:result.report.scenarios.map(({name,summary})=>({name,summary}))}));
}finally{await mkdir('oss-lab006-strategy-results',{recursive:true});await writeFile('oss-lab006-strategy-results/native.json',JSON.stringify({result,logs,environment},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
