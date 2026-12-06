import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const union=rs=>{const out=[];for(const r of rs.filter(r=>r.count>0).map(r=>[r.start,r.start+r.count]).sort((a,b)=>a[0]-b[0])){const prev=out.at(-1);if(prev&&r[0]<=prev[1])prev[1]=Math.max(prev[1],r[1]);else out.push(r);}return out;};
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(const kind of ['webgpu','webgl','legacy'])for(const format of ['f32x3','u8x3','u16x3','u8x4'])for(const indexed of [true,false]){
  const pair=[];
  for(const mode of (indexed?['baseline','candidate']:['candidate','baseline'])){
   const page=await browser.newPage(),logs=[];
   try{
    page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const q=new URLSearchParams({backend:kind,format,indexed:indexed?'1':'0',mode});
    await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-007-formats.html?'+q,{waitUntil:'load',timeout:60000});
    await page.waitForFunction(()=>window.lab007Formats?.ready,{timeout:120000});
    const result=await page.evaluate(()=>window.lab007Formats);reports.push({result,logs});pair.push(result);
    assert.equal(result.error,null,kind+'/'+format+'/'+indexed+'/'+mode);assert.deepEqual(logs,[]);assert.deepEqual(result.errors,[]);assert(result.lost.every(x=>x==='destroyed'));assert.equal(result.phases.length,5);
   }finally{await page.close();}
  }
  const a=pair.find(x=>x.mode==='baseline'),b=pair.find(x=>x.mode==='candidate'),key=kind+'/'+format+'/'+indexed;
  assert.deepEqual(b.initial,a.initial,key+' initial');
  for(let i=0;i<5;i++){
   const x=a.phases[i],y=b.phases[i];assert.equal(y.name,x.name);
   assert.deepEqual(y.image,x.image,key+' image '+x.name);assert.deepEqual(y.gpu,x.gpu,key+' GPU bytes '+x.name);
   for(const name of Object.keys(x.pending)){
    assert.deepEqual(union(y.pending[name]),union(x.pending[name]),key+' union '+name);
    if(name==='index'||!['pending-first-hole','two-compactions'].includes(x.name)){
     assert.deepEqual(y.pending[name],x.pending[name]);assert.deepEqual(y.writes[name],x.writes[name]);
    }else{
     const expected=x.name==='pending-first-hole'?3:2;
     assert.equal(y.pending[name].length,expected,key+' pending '+x.name);
     assert(x.pending[name].length>expected);
     assert(y.writes[name].length<=x.writes[name].length,key+' writes '+name);
     assert(y.writes[name].reduce((s,w)=>s+w.bytes,0)<=x.writes[name].reduce((s,w)=>s+w.bytes,0),key+' bytes '+name);
    }
   }
  }
  assert.deepEqual(a.phases[0].image,a.initial.image);
  assert(a.phases[1].image.nonblack<a.phases[0].image.nonblack);
  assert(a.phases[2].image.nonblack<a.phases[1].image.nonblack);
  assert(a.phases[3].image.nonblack>a.phases[2].image.nonblack);
  assert.deepEqual(a.phases[4].image,a.phases[3].image);
  assert.deepEqual(a.phases[4].gpu,a.phases[3].gpu);
 }
 assert.equal(reports.length,48);
 console.log('OSS_LAB007_FORMATS_PASS '+JSON.stringify({trials:reports.length,witnesses:reports.length*5,bufferWitnesses:reports.reduce((s,x)=>s+x.result.phases.reduce((t,p)=>t+Object.keys(p.gpu).length,0),0),adapters:Object.fromEntries(reports.map(x=>[x.result.kind,x.result.adapter])),examples:reports.filter(x=>x.result.indexed&&x.result.format==='u16x3').map(({result:r})=>({kind:r.kind,mode:r.mode,phases:r.phases.map(p=>({name:p.name,colorCalls:p.writes.color.length,colorBytes:p.writes.color.reduce((s,w)=>s+w.bytes,0)}))}))}));
}finally{await mkdir('oss-lab007-formats-results',{recursive:true});await writeFile('oss-lab007-formats-results/result.json',JSON.stringify(reports,null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
