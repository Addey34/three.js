import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const modes=['individual','global','chunks','bundle'],reports=[];
let browser;
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(let repeat=0;repeat<3;repeat++){
   for(let j=0;j<modes.length;j++){
     const mode=modes[(j+repeat)%modes.length],page=await browser.newPage(),logs=[];
     try{
       page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
       page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
       await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-architecture-comparison.html?mode='+mode+'&repeat='+repeat,{waitUntil:'load',timeout:60000});
       await page.waitForFunction(()=>window.ossArchitecture?.ready,{timeout:120000});
       reports.push({result:await page.evaluate(()=>window.ossArchitecture),logs});
     }catch(e){reports.push({mode,repeat,error:String(e),logs});}
     finally{await page.close();}
   }
 }
 assert.equal(reports.length,12);
 const reference=new Map();
 for(const entry of reports){
   assert(!entry.error,entry.error);const {result:r,logs}=entry;
   assert.equal(r.error,null);assert.deepEqual(r.gpuErrors,[]);assert(r.lost.every(reason=>reason==='destroyed'));
   assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   assert.equal(r.views.length,4);assert.equal(new Set(r.views.map(v=>v.view)).size,4);
   const full=r.views.find(v=>v.view==='full'),back=r.views.find(v=>v.view==='return');
   assert.deepEqual(full.before,back.before);
   for(const name of ['zoomA','zoomB'])assert.notEqual(r.views.find(v=>v.view===name).before.hash,full.before.hash,'Camera zoom must change the witness');
   for(const v of r.views){
     assert(v.before.red>0);assert.deepEqual(v.before,v.after);
     if(reference.has(v.view))assert.deepEqual(v.before,reference.get(v.view),r.mode+' '+v.view);
     else reference.set(v.view,v.before);
     assert.equal(v.samples.length,20);assert(v.samples.every(x=>Number.isFinite(x)&&x>=0));
     const zoom=v.view.startsWith('zoom'),s=v.steady;
     if(r.mode==='individual')assert.equal(s.draw,zoom?64:1024);
     if(r.mode==='global')assert.equal(s.draw,1);
     if(r.mode==='chunks')assert(zoom?s.draw>=1&&s.draw<=16:s.draw===16);
     if(r.mode==='bundle'){
       assert.deepEqual(s,{draw:0,beginBundle:0,finishBundle:0,addBundle:1,projectMesh:0});
       if(v.view==='full'){assert.equal(v.first.draw,1024);assert.equal(v.first.beginBundle,1);assert.equal(v.first.finishBundle,1);}
     }else assert.equal(s.addBundle,0);
   }
 }
 console.log('OSS_ARCHITECTURE_PASS 12 trials 48 views 960 samples');
}finally{
 await mkdir('oss-architecture-results',{recursive:true});
 await writeFile('oss-architecture-results/result.json',JSON.stringify(reports,null,2));
 console.log('OSS_ARCHITECTURE '+JSON.stringify(reports.map(e=>e.result?{mode:e.result.mode,repeat:e.result.repeat,adapter:e.result.adapter,error:e.result.error,gpuErrors:e.result.gpuErrors,logs:e.logs,views:e.result.views.map(({samples,...v})=>{const sorted=[...samples].sort((a,b)=>a-b);return {...v,median:(sorted[9]+sorted[10])/2,p95:sorted[18]};})}:e)));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
