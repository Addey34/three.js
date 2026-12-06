import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
const reports=[];
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(const mode of ['safe','prematureData','prematureBitmap']){
   const page=await browser.newPage(),logs=[];
   page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
   page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-legacy-ownership.html?mode='+mode,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.ossLegacy?.ready,{timeout:60000});
   const result=await page.evaluate(()=>window.ossLegacy);
   reports.push({result,logs});
   await page.close();
 }
 await mkdir('oss-lab-legacy-results',{recursive:true});
 await writeFile('oss-lab-legacy-results/result.json',JSON.stringify(reports,null,2));
 console.log('OSS_LEGACY '+JSON.stringify(reports));
 for(const {result:r,logs} of reports){
   assert.equal(r.error,null);
   assert.equal(r.revision,'176');
   assert.match(r.webgl,/WebGL 2/);
   assert.equal(r.cycles.length,r.mode==='safe'?4:1);
   for(const c of r.cycles){
     for(const p of c.initialPixels)assert.deepEqual(p,[255,0,0,255]);
     assert.deepEqual(c.initialErrors,[]);
     assert.deepEqual(c.detached,c.allocated,'cache eviction and scene detach do not dispose');
     assert.equal(c.allocated.textures,c.before.textures+1);
     if(r.mode==='safe'){
       assert.equal(c.eventsBeforeFinal,0);
       assert.deepEqual(c.sourceAfterRelease,[4,4]);
       assert.deepEqual(c.afterSurvivor,c.allocated);
       assert.deepEqual(c.survivor,[255,0,0,255]);
       assert.equal(c.renderError,null);
       assert.deepEqual(c.survivorErrors,[]);
       assert.deepEqual(c.sourceAfterFinal,[0,0]);
       assert.deepEqual(c.released,c.before);
       assert.deepEqual(c.cleanupErrors,[]);
     }else{
       assert.equal(c.eventsBeforeFinal,1);
       assert.equal(c.afterRelease.textures,c.allocated.textures-1);
       if(r.mode==='prematureData'){
         assert.deepEqual(c.survivor,[255,0,0,255]);
         assert.equal(c.renderError,null);
         assert.deepEqual(c.survivorErrors,[]);
         assert.equal(c.afterSurvivor.textures,c.allocated.textures);
         assert.deepEqual(c.released,c.before);
       }else{
         assert.deepEqual(c.sourceAfterRelease,[0,0],'premature release closes source while still borrowed');
         // Intentional invalid ownership. Record the actual downstream rendering outcome;
         // do not require a specific driver-dependent pixel or error signature.
       }
     }
   }
   if(r.mode!=='prematureBitmap'){
     assert.deepEqual(r.finalErrors,[]);
     assert.deepEqual(r.targetReleased,{textures:0,geometries:0,programs:0});
     assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   }
 }
 console.log('OSS_LEGACY_PASS');
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
