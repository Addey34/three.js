import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(let repeat=0;repeat<3;repeat++)for(const side of (repeat%2?[64,32]:[32,64]))for(const mode of (repeat%2?['gpu','cpu']:['cpu','gpu'])){
   const page=await browser.newPage(),logs=[];
   try{
     page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
     page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-research-dynamic-architecture.html?mode='+mode+'&side='+side+'&repeat='+repeat,{waitUntil:'load',timeout:60000});
     await page.waitForFunction(()=>window.ossDynamic?.ready,{timeout:120000});
     reports.push({result:await page.evaluate(()=>window.ossDynamic),logs});
   }catch(e){reports.push({side,mode,repeat,error:String(e),logs});}finally{await page.close();}
 }
 assert.equal(reports.length,12);const witnesses=new Map();
 for(const entry of reports){
   assert(!entry.error,entry.error);const {result:r,logs}=entry;
   assert.equal(r.error,null);assert.deepEqual(r.gpuErrors,[]);assert(r.lost.every(reason=>reason==='destroyed'));assert(!logs.some(x=>x.type==='error'||x.type==='pageerror'));
   assert.equal(r.phases.length,42);
   const diag=r.phases.filter(x=>x.witness);assert.equal(diag.length,14);
   for(const p of r.phases){assert.equal(p.preReadback,0);assert(Number.isFinite(p.ms)&&p.ms>=0);}
   for(const p of diag){
     const n=p.expected.length,key=r.side+':'+p.name;
     assert.equal(p.witness.red,n*(128/r.side)**2);
     if(witnesses.has(key))assert.deepEqual(p.witness,witnesses.get(key),key);else witnesses.set(key,p.witness);
     if(r.mode==='gpu'){assert.deepEqual(p.command,[6,n,0,0]);assert.deepEqual([...p.ids].sort((a,b)=>a-b),p.expected);assert(p.cpuBackingUnchanged);}
     else assert.equal(p.count,n);
   }
   const first=diag.filter(p=>p.cycle===0);
   assert.deepEqual(first[0].witness,first[5].witness);assert.deepEqual(first[2].witness,first[6].witness);
   assert.notEqual(first[1].witness.hash,first[4].witness.hash);
 }
 console.log('OSS_DYNAMIC_ARCHITECTURE_PASS 12 trials 504 submissions 168 witnesses');
}finally{
 await mkdir('oss-dynamic-architecture-results',{recursive:true});await writeFile('oss-dynamic-architecture-results/result.json',JSON.stringify(reports,null,2));
 console.log('OSS_DYNAMIC_ARCHITECTURE '+JSON.stringify(reports.map(e=>e.result?{side:e.result.side,mode:e.result.mode,repeat:e.result.repeat,adapter:e.result.adapter,error:e.result.error,gpuErrors:e.result.gpuErrors,logs:e.logs,phases:e.result.phases.map(({expected,ids,...p})=>({...p,expectedCount:expected?.length,idsCount:ids?.length}))}:e)));
 if(browser)await browser.close();await new Promise(ok=>server.close(ok));
}
