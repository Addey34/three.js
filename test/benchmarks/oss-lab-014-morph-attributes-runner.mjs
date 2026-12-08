import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from '../../utils/server.js';
import puppeteer from 'puppeteer';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const base='ac926522cc6c56dbf89c9d914791da28367b4b31';
const expectedBlobs={
 'src/nodes/core/NodeBuilder.js':'6392a0e2285bf84423416eae96533b47fbf8f82b',
 'src/nodes/accessors/Morph.js':'b2fee2fb4cf55aa92f26060029889b957b521dab',
 'src/renderers/shaders/ShaderChunk/morphtarget_pars_vertex.glsl.js':'47458205e8f0606573c87a5d4b6c6899386d09a3',
 'src/renderers/webgl/WebGLMorphtargets.js':'0813b7f775cc990c451fda1e7c17022d81e34224'
};
assert.deepEqual(git('diff','--name-only',base,'HEAD','--','src').split('\n').sort(),Object.keys(expectedBlobs).sort());
for(const [path,blob] of Object.entries(expectedBlobs))assert.equal(git('rev-parse','HEAD:'+path),blob);
assert.equal(git('status','--porcelain','--untracked-files=no'),'');
const dir='oss-lab014-normal-flow-candidate-results';
await mkdir(dir,{recursive:true});
const server=createServer(),reports=[];
let browser;
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
try{
 for(const backend of ['webgpu','webgl','classic']){
  browser=await puppeteer.launch({headless:false,protocolTimeout:15000});
  try{
   for(const kind of ['normal','color'])for(const relative of [false,true])for(const position of [true,false]){
    const r={backend,kind,relative,position,logs:[]};reports.push(r);
    console.log('LAB014_MORPH_CASE '+JSON.stringify({backend,kind,relative,position}));
    const page=await browser.newPage();
    try{
     await page.bringToFront();
     page.on('pageerror',e=>r.logs.push({type:'pageerror',message:String(e)}));
     page.on('console',m=>{if(['warn','error'].includes(m.type()))r.logs.push({type:m.type(),message:m.text()});});
     await page.goto('http://127.0.0.1:'+server.address().port+'/test/benchmarks/oss-lab-014-morph-attributes.html?'+new URLSearchParams({backend,kind,relative:String(relative),position:String(position)}),{waitUntil:'load',timeout:60000});
     const deadline=Date.now()+90000;
     while(Date.now()<deadline){
      const state=await Promise.race([page.evaluate(()=>window.lab014),sleep(3000).then(()=>null)]);
      if(state)r.state=state;
      if(r.state?.ready)break;
      await sleep(100);
     }
     assert(r.state?.ready,'Diagnostic deadline exceeded');
     assert(!r.state.error,r.state.error);
     assert.equal(r.state.references.length,3);
     assert(r.state.frames.length>=1&&r.state.frames.length<=3);
     assert(!r.logs.some(l=>l.type==='pageerror'),'Uncaught browser error');
     if(backend!=='classic'){
      assert(r.state.shaders?.length>0,'Missing shader capture');
      assert(r.state.shaders.every(s=>typeof s.vertex==='string'&&typeof s.fragment==='string'));
      if(kind==='normal'){
       for(const shader of r.state.shaders){
        const init=shader.vertex.search(/\bmorphBase\s*=/);
        const use=shader.vertex.search(/normalLocal\s*=\s*\(\s*normalLocal\s*\*/);
        assert(init>=0&&use>init,'Missing or late morphBase initialization');
       }
      }
     }
     assert.equal(r.state.gpuErrors.length,0);
     assert(!r.logs.some(l=>l.type==='error'));
     r.captured=true;
     r.conformant=r.state.frames.length===3&&r.state.frames.every(f=>f.correct&&!f.error&&!f.validation&&!f.glError)&&r.state.gpuErrors.length===0&&!r.logs.some(l=>l.type==='error');
    }catch(e){r.error=String(e.stack??e);}
    finally{await page.close();}
    await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
   }
  }finally{await browser.close();browser=null;}
 }
 const frames=reports.flatMap(r=>r.state?.frames??[]);
 const summary={head:git('rev-parse','HEAD'),pages:reports.length,captured:reports.filter(r=>r.captured).length,controlsConformant:reports.filter(r=>r.position&&r.conformant).length,independentConformant:reports.filter(r=>!r.position&&r.conformant).length,references:reports.reduce((n,r)=>n+(r.state?.references?.length??0),0),frames:frames.length,correctFrames:frames.filter(f=>f.correct&&!f.error&&!f.validation&&!f.glError).length,exceptions:frames.filter(f=>f.error).length,reports};
 for(const r of reports){
  if(!r.conformant)console.log('LAB014_NORMAL_FLOW_FAILURE '+JSON.stringify(r));
 }
 console.log('OSS_LAB014_NORMAL_FLOW_CANDIDATE_CAPTURED '+JSON.stringify({...summary,reports:undefined}));
 assert.equal(summary.pages,24);
 assert.equal(summary.captured,24);
 assert.equal(summary.references,72);
 assert.equal(summary.controlsConformant,12);
 assert.equal(summary.independentConformant,12);
 assert.equal(summary.frames,72);
 assert.equal(summary.correctFrames,72);
 assert.equal(summary.exceptions,0);
 console.log('OSS_LAB014_NORMAL_FLOW_CANDIDATE_PASS');
}finally{
 await writeFile(dir+'/result.json',JSON.stringify({head:git('rev-parse','HEAD'),reports},null,2));
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
