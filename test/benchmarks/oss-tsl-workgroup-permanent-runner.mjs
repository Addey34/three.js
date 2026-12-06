import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const variant=process.env.OSS_VARIANT;
assert(['baseline','candidate'].includes(variant));
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage(),logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-workgroup-permanent.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossPermanent?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossPermanent);
  await mkdir('oss-tsl-permanent-results',{recursive:true});
  await writeFile('oss-tsl-permanent-results/result.json',JSON.stringify({variant,result,logs},null,2));
  console.log('OSS_WORKGROUP_PERMANENT '+JSON.stringify({variant,result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.lost,[]);
  assert.equal(result.tests.length,10);
  const names=['A layout function declares workgroup arrays in each shader','Nested layout functions declare workgroup arrays in each shader'];
  for(const name of names){
    const t=result.tests.find(t=>t.name===name);
    assert(t,name);
    assert.equal(t.total,2,name+' must execute both shaders');
    for(let i=0;i<2;i++){
      const expected=Array.from({length:16},(_,j)=>j+(i===0?1:11));
      const a=t.assertions[i];
      assert.deepEqual(a.expected,expected);
      assert.deepEqual(a.actual,variant==='baseline'&&i===1?Array(16).fill(0):expected);
      assert.equal(a.result,variant==='candidate'||i===0);
    }
  }
  for(const t of result.tests.filter(t=>!names.includes(t.name))){
    assert.equal(t.failed,0,t.name);
    assert(t.assertions.every(a=>a.result&&!String(a.message).includes('SKIPPED:')),t.name);
  }
  assert.equal(result.stats.total,16);
  assert.equal(result.stats.failed,variant==='baseline'?2:0);
  assert(!logs.some(l=>l.type==='pageerror'));
  if(variant==='candidate'){
    assert.deepEqual(result.gpuErrors,[]);
    assert.deepEqual(logs,[]);
  }else assert.equal(result.gpuErrors.filter(e=>/unresolved value 'WorkgroupArray_/.test(e)).length,2);
  console.log('OSS_WORKGROUP_PERMANENT_PASS '+variant);
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
