import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus,platform,release} from 'node:os';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const hardware=process.argv.includes('--hardware'),vendor=process.argv.find(a=>a.startsWith('--expect-vendor='))?.split('=')[1]??'nvidia';
assert(process.argv.slice(2).every(a=>a==='--hardware'||/^--expect-vendor=[a-zA-Z0-9._-]+$/.test(a)));
const out='oss-lab006-batched-performance-results';
await mkdir(out); // exclusive: never overwrite evidence
const reports=[],summary=[];let browser,environment=null,error=null;
const server=createServer(),git=(...a)=>execFileSync('git',a,{encoding:'utf8'}).trim();
const head=git('rev-parse','HEAD'),source='src/renderers/webgpu/utils/WebGPUAttributeUtils.js',baseline='src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js';
const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const manifest={head,sourceTree:git('rev-parse','HEAD:src'),hardware,expectedVendor:vendor,node:process.version,cpu:cpus()[0]?.model,platform:platform(),release:release(),sources:{candidate:await hash(source),baseline:await hash(baseline)}};
assert.equal(manifest.sources.candidate,'5075f825d848b2a72b66139c8e4c441a714d3bcee54878119530901f9a707633');
assert.equal(manifest.sources.baseline,'301ee6bf268fcf8c5fc54ade8fc8a9a3589d226f659123d9816911082d41b0e9');
const save=()=>writeFile(out+'/result.json',JSON.stringify({manifest,environment,error,reports,summary},null,2));
await save();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const median=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
try{
 browser=await puppeteer.launch({headless:false,args:hardware?[]:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 const session=await browser.target().createCDPSession();try{environment={browser:await browser.version(),system:await session.send('SystemInfo.getInfo')};}finally{await session.detach();}
 for(const n of [64,256,1024])for(let repeat=0;repeat<3;repeat++){
  // A/A controls and candidate in a rotated order; each is a fresh page.
  const orders=[['a','b','c'],['c','a','b'],['b','c','a']];
  for(const label of orders[repeat]){
   const mode=label==='c'?'v3':'baseline',page=await browser.newPage(),logs=[];
   try{
    page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const query=new URLSearchParams({mode,n:String(n),repeat:String(repeat),hardware:hardware?'1':'0',vendor});
    await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-006-batched-performance.html?'+query,{waitUntil:'load',timeout:60000});
    await page.waitForFunction(()=>window.lab006BatchedPerf?.ready,{timeout:240000});
    const result=await page.evaluate(()=>window.lab006BatchedPerf);reports.push({label,result,logs});await save();
    assert.equal(result.error,null);assert.deepEqual(logs,[]);assert.deepEqual(result.errors,[]);assert(result.lost.every(x=>x==='destroyed'));assert.equal(result.cases.length,7);
    if(hardware)assert.equal(result.adapter.isFallbackAdapter,false);
    for(const c of result.cases){assert.equal(c.samples.length,12);for(const s of c.samples)for(const v of Object.values(s))assert(Number.isFinite(v)&&v>=0);}
   }finally{await page.close();}
  }
 }
 assert.equal(reports.length,27);
 const adapter=reports[0].result.adapter;for(const x of reports)assert.deepEqual(x.result.adapter,adapter);
 for(const n of [64,256,1024]){
  const group=reports.filter(x=>x.result.n===n);
  for(const name of group[0].result.cases.map(c=>c.name)){
   const rows=group.map(x=>({label:x.label,repeat:x.result.repeat,...x.result.cases.find(c=>c.name===name)}));
   for(const r of rows)assert.deepEqual(r.witness,rows[0].witness,n+':'+name);
   const blocks=[];
   for(let repeat=0;repeat<3;repeat++){
    const values=Object.fromEntries(rows.filter(r=>r.repeat===repeat).map(r=>[r.label,Object.fromEntries(['mutationMs','submissionMs','totalSubmissionMs','completionWallMs'].map(k=>[k,median(r.samples.map(s=>s[k]))]))]));
    blocks.push({repeat,...values});
   }
   summary.push({n,name,blocks});
  }
 }
 assert.equal(summary.length,21);
 console.log('OSS_LAB006_BATCHED_PERF_PASS '+JSON.stringify({hardware,adapter,trials:reports.length,samples:reports.length*7*12,summary}));
}catch(e){error=String(e.stack??e);throw e;}finally{await save();if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
