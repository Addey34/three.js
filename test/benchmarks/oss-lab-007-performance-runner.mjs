import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus,platform,release} from 'node:os';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const hardware=process.argv.includes('--hardware'),vendor=process.argv.find(a=>a.startsWith('--expect-vendor='))?.split('=')[1]??'nvidia';
assert(process.argv.slice(2).every(a=>a==='--hardware'||/^--expect-vendor=[a-zA-Z0-9._-]+$/.test(a)||/^--backend=(all|webgpu|webgl|legacy)$/.test(a)));
const selected=process.argv.find(a=>a.startsWith('--backend='))?.split('=')[1]??'all';
assert(['all','webgpu','webgl','legacy'].includes(selected));
const kinds=selected==='all'?['webgpu','webgl','legacy']:[selected];
const out='oss-lab007-performance-results-'+selected;
await mkdir(out); // exclusive: never overwrite evidence
const reports=[],summary=[];let browser,environment=null,error=null;
const server=createServer(),git=(...a)=>execFileSync('git',a,{encoding:'utf8'}).trim();
const head=git('rev-parse','HEAD'),source='src/objects/BatchedMesh.js',baseline='src/objects/BatchedMesh.lab007-baseline.js';
const original='ac926522cc6c56dbf89c9d914791da28367b4b31',reference='5497a90081ebe443080e571e908fd2734837a87d';
const hash=data=>createHash('sha256').update(data).digest('hex');
const canonical=execFileSync('git',['show',reference+':'+source]),current=await readFile(source);
const originalBytes=execFileSync('git',['show',original+':'+source]);
assert.equal(git('rev-parse','HEAD:src'),git('rev-parse',reference+':src'),'Engine subtree mismatch');
assert.equal(git('diff','--name-only','HEAD','--','src'),'','Tracked engine changes');
const normalized=Buffer.from(current.toString('utf8').replace(/\r\n/g,'\n'));
assert(current.equals(canonical)||normalized.equals(canonical),'Candidate differs beyond CRLF');
try{await writeFile(baseline,originalBytes,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
const baselineBytes=await readFile(baseline);assert(baselineBytes.equals(originalBytes),'Baseline bytes mismatch');
const manifest={head,reference,original,sourceTree:git('rev-parse','HEAD:src'),hardware,expectedVendor:vendor,node:process.version,cpu:cpus()[0]?.model,platform:platform(),release:release(),sources:{candidate:hash(current),candidateCanonical:hash(canonical),baseline:hash(baselineBytes)},candidateCRLF:!current.equals(canonical)};
const save=()=>writeFile(out+'/result.json',JSON.stringify({manifest,environment,error,reports,summary},null,2));
await save();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const median=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[(s.length-1)>>1]+s[s.length>>1])/2;};
try{
 browser=await puppeteer.launch({headless:false,args:hardware?[]:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 const session=await browser.target().createCDPSession();try{environment={browser:await browser.version(),system:await session.send('SystemInfo.getInfo')};}finally{await session.detach();}
 for(const kind of kinds)for(const n of [256,1024])for(let repeat=0;repeat<3;repeat++){
  // A/A controls and candidate in a rotated order; each is a fresh page.
  const orders=[['a','b','c'],['c','a','b'],['b','c','a']];
  for(const label of orders[repeat]){
   const mode=label==='c'?'candidate':'baseline',page=await browser.newPage(),logs=[];
   try{
    page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
    const query=new URLSearchParams({mode,backend:kind,n:String(n),repeat:String(repeat),hardware:hardware?'1':'0',vendor});
    await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-007-performance.html?'+query,{waitUntil:'load',timeout:60000});
    await page.waitForFunction(()=>window.lab007BatchedPerf?.ready,{timeout:240000});
    const result=await page.evaluate(()=>window.lab007BatchedPerf);reports.push({label,result,logs});await save();
    assert.equal(result.error,null);assert.deepEqual(logs,[]);assert.deepEqual(result.errors,[]);assert(result.lost.every(x=>x==='destroyed'));assert.equal(result.cases.length,5);assert.equal(result.kind,kind);
    if(hardware&&kind==='webgpu')assert.equal(result.adapter.isFallbackAdapter,false);
    for(const c of result.cases){assert.equal(c.samples.length,12);for(const s of c.samples)for(const v of Object.values(s))assert(Number.isFinite(v)&&v>=0);}
   }finally{await page.close();}
  }
 }
 assert.equal(reports.length,kinds.length*18);
 const adapters=Object.fromEntries(kinds.map(kind=>[kind,reports.find(x=>x.result.kind===kind).result.adapter]));
 for(const x of reports)assert.deepEqual(x.result.adapter,adapters[x.result.kind]);
 for(const kind of kinds)for(const n of [256,1024]){
  const group=reports.filter(x=>x.result.n===n&&x.result.kind===kind);
  for(const name of group[0].result.cases.map(c=>c.name)){
   const rows=group.map(x=>({label:x.label,repeat:x.result.repeat,...x.result.cases.find(c=>c.name===name)}));
   for(const r of rows)assert.deepEqual(r.witness,rows[0].witness,n+':'+name);
   const blocks=[];
   for(let repeat=0;repeat<3;repeat++){
    const values=Object.fromEntries(rows.filter(r=>r.repeat===repeat).map(r=>[r.label,Object.fromEntries(['mutationMs','submissionMs','totalSubmissionMs','completionWallMs'].map(k=>[k,median(r.samples.map(s=>s[k]))]))]));
    blocks.push({repeat,...values});
   }
   summary.push({kind,n,name,blocks});
  }
 }
 assert.equal(summary.length,kinds.length*10);
 console.log('OSS_LAB007_PERF_PASS '+JSON.stringify({hardware,adapters,trials:reports.length,samples:reports.length*5*12,summary}));
}catch(e){error=String(e.stack??e);throw e;}finally{await save();if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
