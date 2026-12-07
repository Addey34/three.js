import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const hardware=process.argv.includes('--hardware'),vendor=process.argv.find(a=>a.startsWith('--expect-vendor='))?.split('=')[1]??'nvidia';
assert(process.argv.slice(2).every(a=>a==='--hardware'||/^--expect-vendor=[a-zA-Z0-9._-]+$/.test(a)));
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const original='ac926522cc6c56dbf89c9d914791da28367b4b31';
assert.deepEqual(git('diff','--name-only',original,'HEAD','--','src').split('\n').sort(),['src/renderers/webgpu/utils/WebGPUTextureUtils.js','src/renderers/webgpu/utils/WebGPUUtils.js'].sort());
assert.equal(git('diff','--name-only','HEAD','--','src'),'');
const out='oss-lab008-msaa-lifecycle-results';
await mkdir(out);
const reports=[],manifest={head:git('rev-parse','HEAD'),sourceTree:git('rev-parse','HEAD:src'),hardware,node:process.version,vendor};
const server=createServer();let browser,error=null;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:hardware?[]:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(let repeat=0;repeat<3;repeat++){
  const page=await browser.newPage(),logs=[];
  try{
   page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
   const q=new URLSearchParams({hardware:hardware?'1':'0',vendor});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-008-msaa-lifecycle.html?'+q,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab008?.ready,{timeout:120000});
   const result=await page.evaluate(()=>window.lab008);reports.push({result,logs});
   assert.equal(result.error,null);assert.deepEqual(logs,[]);assert.deepEqual(result.gpuErrors,[]);assert(result.lost.every(x=>x==='destroyed'));assert.equal(result.cases.length,4);assert.equal(result.lifecycle.length,3);assert.equal(result.diagnostics.length,8);
  }finally{await page.close();}
 }
 for(const x of reports.slice(1)){for(const key of ['cases','lifecycle','diagnostics'])assert.deepEqual(x.result[key],reports[0].result[key]);}
 console.log('OSS_LAB008_LIFECYCLE_PASS '+JSON.stringify({hardware,trials:reports.length,cases:reports[0].result.cases.length,lifecycle:reports[0].result.lifecycle,diagnostics:reports[0].result.diagnostics,adapter:reports[0].result.adapter}));
}catch(e){error=String(e.stack??e);throw e;}finally{await writeFile(out+'/result.json',JSON.stringify({manifest,error,reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
