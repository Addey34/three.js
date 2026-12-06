import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(const kind of ['webgpu','webgl'])for(const n of [64,256,1024])for(let repeat=0;repeat<2;repeat++)for(const mode of (repeat%2?['candidate','baseline']:['baseline','candidate'])){
  const page=await browser.newPage(),logs=[];
  try{
   page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-007-render.html?mode='+mode+'&n='+n+'&repeat='+repeat+'&backend='+kind,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab007Batched?.ready,{timeout:120000});
   const result=await page.evaluate(()=>window.lab007Batched);reports.push({result,logs});
   assert.equal(result.error,null,mode+' '+n);assert.deepEqual(logs,[]);assert.deepEqual(result.gpuErrors,[]);
  }finally{await page.close();}
 }
 assert.equal(reports.length,24);
 const reference=new Map();
 for(const {result:r} of reports){
  assert(r.lost.every(x=>x==='destroyed'));assert.equal(r.phases.length,8);
  const n=r.n,key=r.kind+':'+n;
  const counts={'matrix-only':[0,0],'ordered-replacement':[n,n],'reverse-replacement':[n,n],'sparse-replacement':[n/4,n/4],'shuffled-replacement':[n,n],'compact-first-hole':[n+1,3],'compact-many-holes':[3*n/4-3,1],'append-after-compaction':[n/4,n/4]};
  const initKey=key+':initial';
  if(reference.has(initKey))assert.deepEqual(r.initial,reference.get(initKey));else reference.set(initKey,r.initial);
  for(const p of r.phases){
   const [original,candidate]=counts[p.name];assert.equal(Object.keys(p.writes).length,4);
   for(const name of ['position','normal','uv','index']){
    assert.equal(p.pending[name],name==='index'||r.mode==='baseline'?original:candidate,r.mode+':'+p.name+':'+name+' pending');
    assert.equal(p.writes[name].calls,name==='index'||r.mode==='baseline'?original:candidate,r.mode+':'+p.name+':'+name+' calls');
    assert.equal(p.remaining[name],0);
   }
   const k=key+':'+p.name;
   if(reference.has(k)){
    const a=reference.get(k);assert.deepEqual(p.image,a.image,k+' image');
    for(const name of Object.keys(p.writes))assert.equal(p.writes[name].bytes,a.writes[name].bytes,k+' bytes '+name);
   }else reference.set(k,p);
  }
  assert.notEqual(r.phases[1].image.hash,r.phases[0].image.hash,'replacement witness');
  assert(r.phases[5].image.nonblack<r.phases[4].image.nonblack,'first deletion witness');
  assert(r.phases[6].image.nonblack<r.phases[5].image.nonblack,'many deletion witness');
  assert(r.phases[7].image.nonblack>r.phases[6].image.nonblack,'append witness');
  assert.deepEqual(r.final,r.phases[7].image);
 }
 console.log('OSS_LAB007_RENDER_PASS '+JSON.stringify({trials:reports.length,witnesses:reports.length*8,adapters:Object.fromEntries(reports.map(x=>[x.result.kind,x.result.adapter])),examples:reports.filter(x=>x.result.repeat===0).map(({result:r})=>({kind:r.kind,n:r.n,mode:r.mode,phases:r.phases.map(p=>({name:p.name,vertexCalls:p.writes.position.calls+p.writes.normal.calls+p.writes.uv.calls,indexCalls:p.writes.index.calls,bytes:Object.values(p.writes).reduce((s,w)=>s+w.bytes,0),nonblack:p.image.nonblack}))}))}));
}finally{await mkdir('oss-lab007-render-results',{recursive:true});await writeFile('oss-lab007-render-results/result.json',JSON.stringify(reports,null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
