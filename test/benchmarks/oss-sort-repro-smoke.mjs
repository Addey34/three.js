// Fork-only smoke test of the minimal same-build reproduction.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, readFile, readdir } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import puppeteer from 'puppeteer';

const icd = '/usr/share/vulkan/icd.d/lvp_icd.x86_64.json';
const icdPresent = await access(icd).then(()=>true,()=>false);
console.log('OSS_REPRO_ENV '+JSON.stringify({requestedICD:icd,icdPresent,availableICDs:await readdir('/usr/share/vulkan/icd.d')}));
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
try {
  for (const motion of ['static','dynamic']) {
    for (const mode of ['baseline','candidate']) {
      const browser=await puppeteer.launch({
        headless:false,
        args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist','--disable-gpu-driver-bug-workarounds','--disable-gpu-watchdog','--no-sandbox'],
        env:{...process.env,VK_DRIVER_FILES:'/usr/share/vulkan/icd.d/lvp_icd.x86_64.json'},
        defaultViewport:{width:640,height:360}
      });
      try {
        const page=await browser.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(String(e)));
        await page.goto(origin+'/test/benchmarks/oss-sort-repro.html?mode='+mode+'&objects=1000&motion='+motion+'&verifyOrder=1');
        await page.waitForFunction(()=>window.ossSortRepro?.error || window.ossSortRepro?.ready,{timeout:60000});
        const state=await page.evaluate(()=>window.ossSortRepro);
        assert.equal(state.error,null);
        assert.equal(state.ready,true);
        assert.equal(state.backend,'WebGPU');
        assert(state.adapter && (state.adapter.vendor || state.adapter.architecture || state.adapter.description),'Missing adapter identity');
        if(records.length)assert.deepEqual(state.adapter,records[0].adapter,'Adapter changed between runs');
        assert.equal(state.mode,mode);
        assert.equal(state.dynamic,motion==='dynamic');
        assert(state.drawCalls>=1000 && state.triangles>=12000);
        await page.waitForFunction(()=>window.ossSortRepro.error || window.ossSortRepro.frames>=150,{timeout:30000});
        assert.equal(await page.evaluate(()=>window.ossSortRepro.error),null);
        state.orders=await page.evaluate(()=>window.ossSortRepro.orders);
        assert.deepEqual(Object.keys(state.orders),['119','120','149']);
        for(const order of Object.values(state.orders)){
          assert.equal(order.length,state.count);
          assert.deepEqual(order.slice().sort((a,b)=>a-b),Array.from({length:state.count},(_,i)=>i));
        }
        assert.equal(errors.length,0,errors.join('\n'));
        if(motion==='static'){
          const canvas=await page.$('canvas');
          assert(canvas);
          state.screenshot=Buffer.from(await canvas.screenshot({type:'png'}));
        }
        records.push(state);
        console.log('OSS_REPRO_SMOKE '+JSON.stringify({...state,screenshot:undefined,orders:undefined,verifiedOrderFrames:Object.keys(state.orders)}));
      } finally {await browser.close();}
    }
    const [a,b]=records.slice(-2);
    for(const key of ['drawCalls','triangles','count','revision','backend'])assert.equal(a[key],b[key]);
    assert.deepEqual(a.orders,b.orders,'Mesh submission order differs');
    console.log('OSS_REPRO_ORDER_PASS '+JSON.stringify({motion,frames:Object.keys(a.orders),meshesPerFrame:a.count}));
    if(motion==='static')assert(a.screenshot.equals(b.screenshot),'Static canvas pixels differ');
  }
  console.log('OSS_REPRO_SMOKE_PASS');
} finally {await new Promise(ok=>server.close(ok));}
