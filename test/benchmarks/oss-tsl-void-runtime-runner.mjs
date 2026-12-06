import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const variant=process.env.OSS_VARIANT;
assert(['baseline','candidate'].includes(variant));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try {
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage();
  const logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-void-runtime.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossVoidRuntime?.ready,{timeout:90000});
  await new Promise(ok=>setTimeout(ok,100));
  const result=await page.evaluate(()=>window.ossVoidRuntime);
  await mkdir('oss-tsl-runtime-results',{recursive:true});
  await writeFile('oss-tsl-runtime-results/result.json',JSON.stringify({variant,result,logs},null,2));
  console.log('OSS_VOID_RUNTIME '+JSON.stringify({variant,result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.gpuErrors,[]);
  assert.deepEqual(result.glErrors,[]);
  assert.deepEqual(result.lost,[]);
  assert(!logs.some(x=>x.type==='pageerror'||/GPUValidationError|Device Lost|Compute pipeline creation failed|Shader Error|GL_INVALID/.test(x.text)));
  const permanent=result.tests.find(t=>t.name==='Void layout functions preserve storage writes');
  assert(permanent,'permanent QUnit test missing');
  assert.equal(permanent.total,2,'GPU test soft-skipped or unexpected assertion count');
  assert.deepEqual(permanent.assertions.map(a=>a.message),['successive calls','nested calls']);
  assert.deepEqual(permanent.assertions.map(a=>a.actual),variant==='candidate'?[4,4]:[0,0]);
  assert.deepEqual(permanent.assertions.map(a=>a.expected),[4,4]);
  const nativeGPU=result.native.find(x=>x.backend==='webgpu');
  assert(nativeGPU,'native WebGPU test missing');
  for(const n of result.native){
    assert.equal(n.sentinel,91,n.backend+' canary');
    assert.equal(n.value,variant==='candidate'?4:0,n.backend+' native result');
  }
  const previousNames=['A layout function reads uniforms','A layout function reads uniforms in another shader','A layout function samples a texture','A layout function samples a texture in another shader'];
  const expectedPrevious=previousNames.flatMap(name=>['webgpu','webgl'].map(backend=>name+' ['+backend+']')).sort();
  const previous=result.tests.filter(t=>!t.name.startsWith('Native void side effects')&&t!==permanent);
  assert.deepEqual(previous.map(t=>t.name).sort(),expectedPrevious,'exact existing test identities');
  assert.deepEqual(result.native.map(n=>n.backend).sort(),['webgl','webgpu'],'both native backends required');
  assert.equal(result.tests.length,11);
  for(const t of previous){
    assert.equal(t.failed,0,t.name);
    assert.equal(t.total,t.name.includes('another shader')?2:1,t.name+' assertion count');
    assert(t.assertions.every(a=>a.result===true&&!String(a.message).includes('SKIPPED:')),t.name+' skipped or failed');
  }
  assert.equal(result.stats.total,18);
  assert.equal(result.stats.failed,variant==='candidate'?0:4);
  assert.equal(result.stats.passed,variant==='candidate'?18:14);
  assert.deepEqual(logs,[],'unexpected browser warnings or errors');
  console.log('OSS_VOID_RUNTIME_GATE '+JSON.stringify({variant,permanentAssertions:2,nativeBackends:result.native.map(x=>x.backend),webglUnavailable:!!result.adapters.webgl?.unavailable}));
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
