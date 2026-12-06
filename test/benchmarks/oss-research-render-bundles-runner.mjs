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
 for(const mode of ['regular','static','dynamic']){
   const page=await browser.newPage(),logs=[];
   page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
   page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-render-bundles.html?mode='+mode,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.ossBundles?.ready,{timeout:90000});
   reports.push({result:await page.evaluate(()=>window.ossBundles),logs});
   await page.close();
 }
 await mkdir('oss-bundles-results',{recursive:true});
 await writeFile('oss-bundles-results/result.json',JSON.stringify(reports,null,2));
 console.log('OSS_BUNDLES '+JSON.stringify(reports));
 const baseline=reports[0].result;
 for(const {result:r,logs} of reports){
   assert.equal(r.error,null);
   assert.deepEqual(r.gpuErrors,[]);
   assert(r.lost.every(reason=>reason==='destroyed'));
   assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   assert.equal(r.phases.length,5);
   for(const [i,p] of r.phases.entries()){
     assert.equal(p.name,baseline.phases[i].name);
     assert.deepEqual(p.witness,baseline.phases[i].witness,'pixel equivalence '+r.mode+' '+p.name);
     assert.equal(p.witness.bytes,65536);
     assert(p.witness.red>0);
     assert.equal(p.frames.length,i===0?5:2);
     const objects=p.name==='remove'?255:256;
     for(const [j,f] of p.frames.entries()){
       if(r.mode==='regular')assert.deepEqual(f,{beginBundle:0,finishBundle:0,addBundle:0,draw:objects,projectMesh:objects});
       else{
         const record=j===0&&(['remove','add'].includes(p.name)||(r.mode==='static'&&p.name==='move'));
         assert.deepEqual(f,{beginBundle:record?1:0,finishBundle:record?1:0,addBundle:1,draw:record?objects:0,projectMesh:record?objects:0},r.mode+' '+p.name+' frame '+j);
       }
     }
   }
 }
 assert.notEqual(baseline.phases[0].witness.hash,baseline.phases[1].witness.hash,'move visible');
 assert.notEqual(baseline.phases[1].witness.hash,baseline.phases[2].witness.hash,'remove visible');
 assert.deepEqual(baseline.phases[1].witness,baseline.phases[3].witness,'add restores scene');
 assert.notEqual(baseline.phases[3].witness.hash,baseline.phases[4].witness.hash,'camera visible');
 console.log('OSS_BUNDLES_PASS');
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
