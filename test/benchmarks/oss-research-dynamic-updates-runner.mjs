import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const backend=process.env.OSS_BACKEND;
assert(['webgpu','webgl'].includes(backend));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
const reports=[];
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(const mode of ['full','individual','coalesced']){
   const page=await browser.newPage(),logs=[];
   page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
   page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-dynamic-updates.html?backend='+backend+'&mode='+mode,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.ossUpdates?.ready,{timeout:90000});
   reports.push({result:await page.evaluate(()=>window.ossUpdates),logs});
   await page.close();
 }
 await mkdir('oss-updates-results',{recursive:true});
 await writeFile('oss-updates-results/result.json',JSON.stringify(reports,null,2));
 console.log('OSS_UPDATES '+JSON.stringify(reports.map(({result:r,logs})=>({...r,logs,phases:r.phases.map(({writes,...p})=>({...p,callCount:writes.length}))}))));
 const ref=reports[0].result;
 for(const {result:r,logs} of reports){
   assert.equal(r.error,null);
   assert.deepEqual(r.gpuErrors,[]);
   assert(r.lost.every(reason=>reason==='destroyed'));
   assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   assert.deepEqual(r.initial,ref.initial);
   assert(r.initial.red>0&&r.initial.green===0&&r.initial.blue===0);
   assert.equal(r.phases.length,4);
   for(const [i,p] of r.phases.entries()){
     assert.equal(p.glError,0);
     assert.equal(p.remainingRanges,0);
     assert.deepEqual(p.witness,ref.phases[i].witness);
     assert.equal(p.witness.red+p.witness.green+p.witness.blue,r.initial.red);
     assert.equal(p.totalBytes,i===3?0:r.mode==='full'?12288:768);
     const calls=i===3?0:r.mode==='full'?1:r.mode==='individual'&&backend==='webgpu'?64:[1,64,8][i];
     assert.equal(p.writes.length,calls,r.mode+' '+p.name);
     for(const w of p.writes)assert.equal(w.offset,w.start*4);
   }
   assert.notEqual(r.initial.hash,r.phases[0].witness.hash);
   assert.notEqual(r.phases[0].witness.hash,r.phases[1].witness.hash);
   assert.notEqual(r.phases[1].witness.hash,r.phases[2].witness.hash);
   assert.deepEqual(r.phases[2].witness,r.phases[3].witness);
   assert.equal(r.phases[0].witness.green,r.initial.red/16);
 }
 console.log('OSS_UPDATES_PASS '+backend);
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
