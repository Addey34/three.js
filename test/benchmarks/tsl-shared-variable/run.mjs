import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import puppeteer from 'puppeteer';
const root=resolve('.');
const out=resolve('oss-tsl-repro-results');
await mkdir(out);
const server=createServer(async(req,res)=>{
  try {
    const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
    if(!path.startsWith(root+sep)||! /\.(html|js)$/.test(path)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':'text/javascript','Cache-Control':'no-store'});
    res.end(await readFile(path));
  }catch{res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const results=[];
let browser;
try{
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox'],env:{...process.env,VK_DRIVER_FILES:'/usr/share/vulkan/icd.d/lvp_icd.x86_64.json'}});
  for(const mode of ['direct','return','reported','inline']){
    const page=await browser.newPage();
    try{
      const errors=[];
      page.on('pageerror',e=>errors.push(String(e)));
      await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/tsl-shared-variable/index.html');
      await page.waitForFunction(()=>typeof window.runProbe==='function',{timeout:30000});
      const result=await page.evaluate(mode=>Promise.race([window.runProbe(mode),new Promise((_,reject)=>setTimeout(()=>reject(Error('GPU probe timeout')),45000))]),mode);
      result.pageErrors=errors;
      results.push(result);
      await writeFile(resolve(out,mode+'.json'),JSON.stringify(result,null,2));
      console.log('OSS_TSL_PROBE '+JSON.stringify({...result,shaders:result.shaders.map(s=>({messages:s.messages,inspectionError:s.inspectionError,length:s.code.length}))}));
      assert(result.adapter && result.shaders.length>0,'Missing device or shader evidence');
      assert(!result.deviceLost && errors.length===0,'Unexpected device or page failure');
      if(mode==='direct'||mode==='return'){
        assert.equal(result.error,null);
        assert.equal(result.validation,null);
        assert.deepEqual(result.actual,[4]);
        assert(result.shaders.every(s=>!s.inspectionError&&s.messages.every(m=>m.type!=='error')));
      }
    }finally{await page.close();}
  }
  assert(results.every(r=>JSON.stringify(r.adapter)===JSON.stringify(results[0].adapter)),'Adapter changed');
  const reported=results.find(r=>r.mode==='reported');
  const status=reported.error||reported.validation||reported.shaders.some(s=>s.messages?.some(m=>m.type==='error'))?'COMPILE_OR_EXECUTION_ERROR':JSON.stringify(reported.actual)==='[4]'?'NOT_REPRODUCED':'INCORRECT_RESULT';
  console.log('OSS_TSL_REPRO_CLASSIFICATION '+status);
  await writeFile(resolve(out,'summary.json'),JSON.stringify({status,results},null,2));
}finally{if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
