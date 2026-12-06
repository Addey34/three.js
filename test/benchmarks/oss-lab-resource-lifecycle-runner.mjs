import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const mode=process.env.OSS_BACKEND;
assert(['webgpu','webgl'].includes(mode));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 const page=await browser.newPage(),logs=[];
 page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
 page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
 await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-resource-lifecycle.html?backend='+mode,{waitUntil:'load',timeout:60000});
 await page.waitForFunction(()=>window.ossLifecycle?.ready,{timeout:90000});
 const result=await page.evaluate(()=>window.ossLifecycle);
 await mkdir('oss-lab-lifecycle-results',{recursive:true});
 await writeFile('oss-lab-lifecycle-results/result.json',JSON.stringify({result,logs},null,2));
 console.log('OSS_LIFECYCLE '+JSON.stringify({result,logs}));
 assert.equal(result.error,null);
 assert.equal(result.cycles.length,8);
 assert.deepEqual(result.gpuErrors,[]);
 assert(result.lost.every(reason=>reason==='destroyed'),'only intentional device disposal allowed');
 assert(!logs.some(x=>x.type==='pageerror'||x.type==='error'),'unexpected browser errors');
 for(const c of result.cycles){
   assert.deepEqual(c.ownResources,{texture:true,attributes:{position:true,normal:false,uv:true},index:true},'only attributes used by this unlit shader allocated');
   assert.deepEqual(c.survivorResources,c.ownResources,'shared used resources remain allocated');
   assert(c.ownReleased,'all owned attributes, index and texture released');
   assert.equal(c.glError,0);
   for(const p of [...c.initialPixels,c.survivor])assert.deepEqual(p,[255,0,0,255],'red pixel witness');
   assert.deepEqual(c.removed,c.allocated,'detach only does not explicitly dispose');
   assert.equal(c.released.memory.geometries,c.before.memory.geometries);
   assert.equal(c.released.memory.textures,c.before.memory.textures);
   assert.equal(c.released.memory.attributes,c.before.memory.attributes);
   assert.equal(c.released.memory.indexAttributes,c.before.memory.indexAttributes);
   assert.deepEqual(c.released,c.before,'all sampled counters restored in this fixture');
   assert.deepEqual([c.allocated.renderObjects,c.afterOne.renderObjects,c.released.renderObjects],[2,1,0]);
   assert.deepEqual([c.allocated.pipelines,c.afterOne.pipelines,c.released.pipelines],[1,1,0]);
 }
 assert.equal(result.targetReleased.resources,0);
 assert.equal(result.targetReleased.pipelines,0);
 assert.equal(result.targetReleased.renderObjects,0);
 assert(Object.values(result.targetReleased.memory).every(v=>v===0),'all tracked counters zero before renderer reset');
 assert.equal(result.afterDispose.resources,0);
 assert(Object.values(result.afterDispose.memory).every(v=>v===0));
 console.log('OSS_LIFECYCLE_PASS '+mode);
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
