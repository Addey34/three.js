import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
assert.equal(git('diff','--name-only','6ec27c9339e469f02e1e7f1392e1f959d0a50756','HEAD','--','src','examples'),'');
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-issue-34982-multicanvas-results';await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const aa of [0,1])for(const mode of ['color','depth','combined']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:30000});
  const page=await browser.newPage(),r={aa,mode,logs:[]};reports.push(r);
  try{
   page.on('pageerror',e=>r.logs.push(String(e)));page.on('console',m=>{if(m.type()==='error')r.logs.push(m.text());});
   await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-issue-34982-multicanvas.html?mode='+mode+'&aa='+aa,{waitUntil:'load',timeout:60000});
   await page.waitForFunction(()=>window.report?.ready,{timeout:120000});
   r.state=await page.evaluate(()=>window.report);
   for(const c of r.state.controls??[])console.log('ISSUE34982_CONTROL '+JSON.stringify({aa,mode,...c}));
   for(const row of r.state.rows??[])console.log('ISSUE34982_ROW '+JSON.stringify({aa,mode,...row}));
   assert(!r.state.error,r.state.error);assert.deepEqual(r.state.gpuErrors,[]);assert.deepEqual(r.logs,[]);
   assert.equal(r.state.rows.length,9);assert.equal(r.state.controls.length,12);
   for(const [phase,order] of [[0,[0,1,2]],[1,[2,1,0]],[2,[1,0,2]]]){
    const rows=r.state.rows.filter(v=>v.phase===phase);
    assert.deepEqual(rows.map(v=>v.id),order);assert.equal(new Set(rows.flatMap(v=>[v.frame,v.frameAfter])).size,1,'Not the same frame');
    for(const v of rows){assert.equal(v.canary,v.pixels);assert.equal(v.opaque,v.pixels);}
   }
   const negative=r.state.controls.find(v=>v.kind==='wrong-camera');
   assert(negative.wrongDiff.bad>negative.wrongDiff.pixels*.25,'Negative control did not differ');
   assert.equal(negative.otherDiff.bad,0,'Wrong camera did not match its own reference');assert.equal(negative.frame,negative.frameAfter);
   r.pass=true;
   r.visualPass=r.state.rows.every(v=>v.bad===0)&&negative.restoreDiff.bad===0;
  }catch(e){r.error=String(e.stack??e);console.log('ISSUE34982_ERROR '+JSON.stringify({aa,mode,error:r.error,logs:r.logs,state:r.state?.error,gpuErrors:r.state?.gpuErrors}));}
  finally{await page.close();await browser.close();browser=null;}
 }
 const rows=reports.flatMap(r=>r.state?.rows??[]);console.log('ISSUE34982_A_CAPTURED '+JSON.stringify({head:git('rev-parse','HEAD'),pages:reports.filter(r=>r.pass).length,visualPages:reports.filter(r=>r.visualPass).length,images:rows.length,pixels:rows.reduce((n,r)=>n+r.pixels,0),badPixels:rows.reduce((n,r)=>n+r.bad,0)}));
 assert.equal(reports.filter(r=>r.pass).length,6);
 console.log('ISSUE34982_A_CAPTURE_PASS');
 if(reports.every(r=>r.visualPass))console.log('ISSUE34982_A_ALL_VISUAL_PASS');
}finally{await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));if(browser)await browser.close();await new Promise(ok=>server.close(ok));}
