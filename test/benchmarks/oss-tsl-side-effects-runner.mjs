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
const names=['constant','local','pureLayout','localLayout','inlineCapture','reported','returnValue','localRepeated','sharedRead','propertyWrite','propertyRead','sharedVoid','nestedLayout','sharedRepeated','explicitVoid','inlineVoid','parameterReturn','storageWrite','storageRead','storageVoid','storageVoidTwice','storageVoidNested','storageVoidInline','storageVoidLayoutOnly'];
const controls=new Set(['constant','local','pureLayout','localLayout','inlineCapture','returnValue','localRepeated','inlineVoid','parameterReturn','storageWrite','storageRead','storageVoidInline']);
await mkdir('oss-tsl-results',{recursive:true});
try {
  for(const name of names){
    const browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox'],env:{...process.env,VK_DRIVER_FILES:'/usr/share/vulkan/icd.d/lvp_icd.x86_64.json'}});
    try{
      const page=await browser.newPage();
      const logs=[];
      page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()})});
      page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
      await page.goto(origin+'/test/benchmarks/oss-tsl-side-effects.html?case='+name);
      await page.waitForFunction(()=>window.ossTSL?.ready,{timeout:60000});
      const state=await page.evaluate(()=>window.ossTSL);
      const c=state.cases[0];
      const outcome=state.error?'JS_ERROR':!c?'MISSING_RESULT':c.gpuErrors.length?'GPU_ERROR':JSON.stringify(c.actual)===JSON.stringify(c.expected)?'MATCH':'WRONG_VALUE';
      records.push({name,state,logs,outcome});
      console.log('OSS_TSL_OUTCOME '+JSON.stringify({name,outcome,expected:c?.expected,actual:c?.actual}));
      console.log('OSS_TSL_SHADER '+JSON.stringify({name,shaders:c?.shaders}));
      await writeFile('oss-tsl-results/'+name+'.json',JSON.stringify({name,state,logs},null,2));
      console.log('OSS_TSL_CASE '+JSON.stringify({name,error:state.error,adapter:state.adapter,actual:state.cases[0]?.actual,gpuErrors:state.cases[0]?.gpuErrors,shaderCount:state.cases[0]?.shaders.length,logs}));
    }finally{await browser.close();}
  }
  assert.equal(records.length,names.length);
  for(const r of records.filter(r=>controls.has(r.name))){
    assert.equal(r.outcome,'MATCH',r.name);
  }
  assert(records.every(r=>JSON.stringify(r.state.adapter)===JSON.stringify(records[0].state.adapter)),'adapter mismatch');
  console.log('OSS_TSL_CONTROLS_PASS');
  const required=['storageVoid','storageVoidTwice','storageVoidNested'];
  const candidateFailures=records.filter(r=>required.includes(r.name)&&r.outcome!=='MATCH');
  console.log('OSS_TSL_VOID_PROBE '+JSON.stringify({required,failures:candidateFailures.map(r=>({name:r.name,outcome:r.outcome}))}));
  if(process.env.OSS_VARIANT==='baseline'){
    assert.equal(candidateFailures.length,required.length,'baseline unexpectedly passed a targeted case');
  }else if(process.env.OSS_VARIANT==='candidate'){
    assert.equal(candidateFailures.length,0,'explicit void call candidate did not meet targeted gate');
  }else throw Error('OSS_VARIANT required');
  console.log('OSS_TSL_OBSERVATION '+JSON.stringify(records.filter(r=>!controls.has(r.name)).map(r=>({name:r.name,outcome:r.outcome,error:r.state.error,actual:r.state.cases[0]?.actual,gpuErrors:r.state.cases[0]?.gpuErrors}))));
}finally{
  await writeFile('oss-tsl-results/results.json',JSON.stringify(records,null,2));
  await new Promise(ok=>server.close(ok));
}
