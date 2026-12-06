import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from '../../utils/server.js';
import puppeteer from 'puppeteer';
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
 for(let repeat=0;repeat<3;repeat++)for(const mode of [['baseline','v2','v3'],['v2','v3','baseline'],['v3','baseline','v2']][repeat]){
  const page=await browser.newPage(),logs=[];
  try{page.on('pageerror',e=>logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')logs.push(m.text());});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-006-render.html?mode='+mode+'&repeat='+repeat,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.lab006Render?.ready,{timeout:120000});
   reports.push({result:await page.evaluate(()=>window.lab006Render),logs});
  }finally{await page.close();}
 }
 assert.equal(reports.length,9);const witnesses=new Map();
 const expected={contiguous:[64,1,768,768],sparse:[64,64,768,768],cluster:[64,8,768,768],reverse:[64,1,768,768],duplicates:[128,8,16,1536,768,1536],shuffled:[64,1,64,768,768,768],single:[1,1,12,12],full:[1,1,12288,12288],unchanged:[0,0,0,0]};
 for(const {result:r,logs} of reports){
  assert.equal(r.error,null);assert.deepEqual(logs,[]);assert.deepEqual(r.gpuErrors,[]);assert(r.lost.every(x=>x==='destroyed'));assert.equal(r.phases.length,27);assert.equal(r.initial.red,4096);
  for(const p of r.phases){const exp=expected[p.name];assert(exp,'unknown phase');
   const idx=['baseline','v2','v3'].indexOf(r.mode);
   if(exp.length===6){assert.equal(p.writes,exp[idx],r.mode+':'+p.name);assert.equal(p.totalBytes,exp[idx+3]);}
   else{const index=idx===0?0:1;assert.equal(p.writes,exp[index],r.mode+':'+p.name);assert.equal(p.totalBytes,exp[index+2]);}assert.equal(p.remaining,0);
   const key=p.cycle+':'+p.name;if(witnesses.has(key))assert.deepEqual(p.witness,witnesses.get(key),key);else witnesses.set(key,p.witness);
   assert.equal(p.witness.red+p.witness.green+p.witness.blue,4096);
   if(p.name==='full'||p.name==='unchanged')assert.deepEqual(p.witness,r.initial);
  }
  assert.notEqual(r.phases[0].witness.hash,r.initial.hash);
 }
 console.log('OSS_LAB006_V3_RENDER_PASS '+JSON.stringify({trials:reports.length,witnesses:reports.length*27,adapter:reports[0].result.adapter,phases:reports.filter(x=>x.result.repeat===0).map(x=>({mode:x.result.mode,phases:x.result.phases.slice(0,9)}))}));
}finally{await mkdir('oss-lab006-render-results',{recursive:true});await writeFile('oss-lab006-render-results/result.json',JSON.stringify(reports,null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
