import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const variant='scalarPrototype';
const server=createServer();
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await puppeteer.launch({headless:false,args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox']});
  const page=await browser.newPage(),logs=[];
  page.on('console',m=>{if(['warning','error'].includes(m.type()))logs.push({type:m.type(),text:m.text()});});
  page.on('pageerror',e=>logs.push({type:'pageerror',text:String(e)}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-tsl-private-scope.html',{waitUntil:'load',timeout:60000});
  await page.waitForFunction(()=>window.ossPrivate?.ready,{timeout:90000});
  const result=await page.evaluate(()=>window.ossPrivate);
  await mkdir('oss-tsl-private-results',{recursive:true});
  await writeFile('oss-tsl-private-results/result.json',JSON.stringify({variant,result,logs},null,2));
  console.log('OSS_PRIVATE '+JSON.stringify({variant,result,logs}));
  assert.equal(result.error,null);
  assert.deepEqual(result.lost,[]);
  assert.equal(result.results.length,12);
  assert.equal(new Set(result.results.map(r=>r.mode+'/'+r.offset)).size,12);
  for(const r of result.results){
    assert.equal(r.outcome,'MATCH',JSON.stringify(r));
    if(r.mode.startsWith('scalar')){
      const shader=r.shaders.join('\n');
      const space=r.mode==='scalarPrivate'?'private':'workgroup';
      const declaration=new RegExp('var<'+space+'> ossScalar_\\d+: u32;','g');
      assert.equal((shader.match(declaration)||[]).length,1,'exact scalar declaration');
      assert(!/ossScalar_\d+\[/.test(shader),'scalar is not an array');
    }
  }
  assert.deepEqual(result.gpuErrors,[]);
  assert.deepEqual(logs,[]);
  console.log('OSS_SCALAR_PROTOTYPE_PASS');
}finally{
  if(browser)await browser.close();
  await new Promise(ok=>server.close(ok));
}
