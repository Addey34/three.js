import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import puppeteer from 'puppeteer';

const root = resolve('.');
const server = createServer(async (req,res) => {
  try {
    const path = resolve(root, '.' + new URL(req.url,'http://127.0.0.1').pathname);
    if (!path.startsWith(root+sep) || !/\.(html|mjs|js)$/.test(path)) { res.writeHead(404); res.end(); return; }
    const data = await readFile(path);
    res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':'text/javascript','Cache-Control':'no-store'});
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const records=[];
await mkdir('oss-tsl-results',{recursive:true});
try {
  for(const name of ['constant','local','pureLayout','localLayout','inlineCapture','reported']){
    const browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox'],env:{...process.env,VK_DRIVER_FILES:'/usr/share/vulkan/icd.d/lvp_icd.x86_64.json'}});
    try{
      const page=await browser.newPage();
      const logs=[];
      page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()})});
      page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
      await page.goto(origin+'/test/benchmarks/oss-tsl-side-effects.html?case='+name);
      await page.waitForFunction(()=>window.ossTSL?.ready,{timeout:60000});
      const state=await page.evaluate(()=>window.ossTSL);
      records.push({name,state,logs});
      if(name==='reported' || name==='inlineCapture') console.log('OSS_TSL_SHADER '+JSON.stringify({name,shaders:state.cases[0]?.shaders}));
      await writeFile('oss-tsl-results/'+name+'.json',JSON.stringify({name,state,logs},null,2));
      console.log('OSS_TSL_CASE '+JSON.stringify({name,error:state.error,adapter:state.adapter,actual:state.cases[0]?.actual,gpuErrors:state.cases[0]?.gpuErrors,shaderCount:state.cases[0]?.shaders.length,logs}));
    }finally{await browser.close();}
  }
  assert.equal(records.length,6);
  for(const r of records.slice(0,4)){
    assert.equal(r.state.error,null,r.name);
    assert.deepEqual(r.state.cases[0].actual,[4],r.name);
    assert.deepEqual(r.state.cases[0].gpuErrors,[],r.name);
  }
  assert(records.every(r=>JSON.stringify(r.state.adapter)===JSON.stringify(records[0].state.adapter)),'adapter mismatch');
  console.log('OSS_TSL_CONTROLS_PASS');
  console.log('OSS_TSL_OBSERVATION '+JSON.stringify(records.slice(4).map(r=>({name:r.name,error:r.state.error,actual:r.state.cases[0]?.actual,gpuErrors:r.state.cases[0]?.gpuErrors}))));
}finally{
  await writeFile('oss-tsl-results/results.json',JSON.stringify(records,null,2));
  await new Promise(ok=>server.close(ok));
}
