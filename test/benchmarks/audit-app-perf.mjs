import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const finite=(v,label)=>{assert(Number.isFinite(v)&&v>=0,label);return v;};
const count=(v,label)=>{finite(v,label);assert(Number.isSafeInteger(v),label);return v;};
const median=xs=>{assert(xs.length);const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const metrics=['frames.p50Ms','frames.p95Ms','frames.maxMs','longTasks.totalMs','drawCalls','triangles','programs','driver.total'];
const metric=(x,key)=>key.split('.').reduce((a,k)=>a?.[k],x);
export function audit(report){
 assert(report&&typeof report.origin==='string'&&report.origin.length,'origin');
 assert(Number.isFinite(report.cpu)&&report.cpu>=1,'CPU rate');
 assert(Array.isArray(report.results)&&report.results.length,'nonempty results');
 const scenes=new Map();
 for(const row of report.results){
  assert(typeof row.scene==='string'&&row.scene.length,'scene');
  finite(row.seconds,'elapsed seconds');
  for(const phase of ['approach','steady']){
   const p=row[phase];assert(p&&typeof p.renderer==='string'&&p.renderer.trim(),'renderer');
   count(p.frames.count,'frame count');
   assert(p.frames.count>0,'nonempty frame sample');
   for(const k of metrics.filter(k=>k!=='driver.total'))finite(metric(p,k),phase+'.'+k);
   assert(p.frames.p50Ms>0&&p.frames.p50Ms<=p.frames.p95Ms&&p.frames.p95Ms<=p.frames.maxMs,'percentile order');
   count(p.longTasks.count,'long task count');finite(p.longTasks.maxMs,'long task max');
   assert(p.longTasks.maxMs<=p.longTasks.totalMs,'long task aggregate');
   assert(p.driver,'missing WebGL ledger');
   const d=p.driver;
   for(const k of ['total','materialBytes','materialUploaded','notUploaded'])count(d[k],k);
   for(const k of ['textures','renderbuffers','buffers']){count(d[k].live,k+'.live');count(d[k].bytes,k+'.bytes');}
   count(d.textures.cubeBytes,'cube bytes');
   assert(d.textures.cubeBytes<=d.textures.bytes,'cube subtotal');
   assert(d.total===d.textures.bytes+d.renderbuffers.bytes+d.buffers.bytes,'ledger arithmetic');
   assert(d.materialBytes<=d.textures.bytes,'material subtotal');
   assert(Array.isArray(d.unknownFormats)&&d.unknownFormats.length===0,'unknown formats');
   assert(Array.isArray(d.mismatches)&&d.mismatches.length===0,'texture mismatches');
   for(const k of ['drawCalls','triangles','programs'])count(p[k],k);
  }
  assert.equal(row.approach.renderer,row.steady.renderer,'renderer changed');
  const list=scenes.get(row.scene)||[];list.push(row);scenes.set(row.scene,list);
 }
 for(const [scene,rows] of scenes)assert(new Set(rows.map(r=>r.steady.renderer)).size===1,'mixed renderer '+scene);
 return {origin:report.origin,cpu:report.cpu,scenes:Object.fromEntries([...scenes].map(([scene,rows])=>[scene,{runs:rows.length,renderer:rows[0].steady.renderer,phases:Object.fromEntries(['approach','steady'].map(phase=>[phase,Object.fromEntries(metrics.map(key=>{const values=rows.map(r=>metric(r[phase],key));return [key,{min:Math.min(...values),median:median(values),max:Math.max(...values)}];}))]))}]))};
}
export function compare(a,b){
 assert.equal(a.cpu,b.cpu,'CPU mismatch');
 assert.deepEqual(Object.keys(a.scenes).sort(),Object.keys(b.scenes).sort(),'scene mismatch');
 const scenes={};
 for(const [name,x] of Object.entries(a.scenes)){
  const y=b.scenes[name];assert.equal(x.renderer,y.renderer,'renderer mismatch');
  assert.equal(x.runs,y.runs,'unequal repetitions');
  assert(x.runs>=3,'at least three samples per condition');
  scenes[name]={};
  for(const phase of ['approach','steady']){
   scenes[name][phase]={};
   for(const k of metrics){
    const l=x.phases[phase][k],r=y.phases[phase][k];
    scenes[name][phase][k]={baseline:l,candidate:r,delta:r.median-l.median,relative:l.median===0?null:(r.median-l.median)/l.median,observedRangesOverlap:l.min<=r.max&&r.min<=l.max};
   }
  }
 }
 return {status:'DESCRIPTIVE_ONLY',limitations:['No raw frame samples or CPU/GPU timing in existing report','No proof of matching build, tier, browser, viewport, network or balanced order from JSON alone','Ranges are not confidence intervals; no automatic performance verdict'],scenes};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const files=process.argv.slice(2);assert(files.length===1||files.length===2,'usage: node audit-app-perf.mjs baseline.json [candidate.json]');
 const reports=await Promise.all(files.map(async f=>audit(JSON.parse(await readFile(f,'utf8')))));
 console.log(JSON.stringify(reports.length===1?reports[0]:compare(...reports),null,2));
}
