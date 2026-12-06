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
const modes=['individual','global','chunks'];
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(let repeat=0;repeat<3;repeat++){
   for(let i=0;i<3;i++){
     const mode=modes[(repeat+i)%3],page=await browser.newPage(),logs=[];
     page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
     page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-spatial-instancing.html?backend='+backend+'&mode='+mode+'&repeat='+repeat,{waitUntil:'load',timeout:60000});
     await page.waitForFunction(()=>window.ossSpatial?.ready,{timeout:120000});
     reports.push({result:await page.evaluate(()=>window.ossSpatial),logs});
     await page.close();
   }
 }
 await mkdir('oss-spatial-results',{recursive:true});
 await writeFile('oss-spatial-results/result.json',JSON.stringify(reports,null,2));
 const witnesses=new Map();
 for(const {result:r,logs} of reports){
   assert.equal(r.error,null);
   assert.equal(r.backend,backend);
   assert.deepEqual(r.gpuErrors,[]);
   assert(r.lost.every(reason=>reason==='destroyed'));
   assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   assert.equal(r.sceneObjects,{individual:1024,global:1,chunks:16}[r.mode]);
   assert.equal(r.views.length,2);
   for(const v of r.views){
     assert.equal(v.glError,0);
     assert.deepEqual(v.before,v.after,'stable frame');
     assert.equal(v.before.bytes,65536);
     assert(v.before.red>0&&v.before.red<16384,'nonempty witness');
     if(witnesses.has(v.view))assert.deepEqual(v.before,witnesses.get(v.view),'identical pixels across representations');
     else witnesses.set(v.view,v.before);
     assert.equal(v.samples.length,40);
     assert(v.samples.every(t=>Number.isFinite(t)&&t>=0));
     assert.equal(v.counts.length,40);
     assert(v.counts.every(c=>c.draws===v.counts[0].draws&&c.triangles===v.counts[0].triangles));
     const c=v.counts[0];
     if(v.view==='full')assert.deepEqual(c,{draws:{individual:1024,global:1,chunks:16}[r.mode],triangles:2048});
     else if(r.mode==='global')assert.deepEqual(c,{draws:1,triangles:2048});
     else if(r.mode==='individual')assert.deepEqual(c,{draws:64,triangles:128});
     else{assert(c.draws>=1&&c.draws<16);assert.equal(c.triangles,c.draws*128);}
   }
 }
 const median=a=>{const s=[...a].sort((a,b)=>a-b);return(s[(s.length-1)>>1]+s[s.length>>1])/2;};
 const summary=reports.map(({result:r,logs})=>({mode:r.mode,repeat:r.repeat,adapter:r.adapter,logs,views:r.views.map(v=>({view:v.view,witness:v.before,counts:v.counts[0],medianSubmissionMs:median(v.samples),p95SubmissionMs:[...v.samples].sort((a,b)=>a-b)[37]}))}));
 console.log('OSS_SPATIAL '+JSON.stringify({backend,summary}));
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
