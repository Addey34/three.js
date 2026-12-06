import test from 'node:test';
import assert from 'node:assert/strict';
import { audit,compare } from './audit-app-perf.mjs';
function fixture(){
 const p={renderer:'fixture software',frames:{count:100,p50Ms:10,p95Ms:20,maxMs:40},longTasks:{count:1,totalMs:60,maxMs:60},drawCalls:4,triangles:20,programs:2,driver:{total:140,textures:{live:1,bytes:100,cubeBytes:0},renderbuffers:{live:1,bytes:20},buffers:{live:1,bytes:20},materialBytes:100,materialUploaded:1,notUploaded:0,mismatches:[],unknownFormats:[]}};
 return {origin:'fixture',cpu:1,results:Array.from({length:3},()=>({scene:'fixture',seconds:10,approach:structuredClone(p),steady:structuredClone(p)}))};
}
test('valid report and descriptive A/A',()=>{const a=audit(fixture());assert.equal(a.scenes.fixture.runs,3);const c=compare(a,a);assert.equal(c.status,'DESCRIPTIVE_ONLY');assert.equal(c.scenes.fixture.steady['frames.p50Ms'].delta,0);assert(c.scenes.fixture.steady['driver.total'].observedRangesOverlap);});
test('median and relative delta',()=>{const a=fixture(),b=fixture();b.results.forEach((r,i)=>r.steady.frames.p50Ms=[8,9,10][i]);const d=compare(audit(a),audit(b)).scenes.fixture.steady['frames.p50Ms'];assert.equal(d.delta,-1);assert.equal(d.relative,-.1);});
for(const [name,mutate] of [
 ['missing report',r=>r.results=[]],
 ['empty sample',r=>r.results[0].steady.frames.count=0],
 ['wrong percentile order',r=>r.results[0].steady.frames.p95Ms=1],
 ['missing ledger',r=>r.results[0].steady.driver=null],
 ['wrong ledger sum',r=>r.results[0].steady.driver.total++],
 ['unknown format',r=>r.results[0].steady.driver.unknownFormats=[123]],
 ['texture mismatch',r=>r.results[0].steady.driver.mismatches=['bad']],
 ['mixed renderer',r=>{r.results[0].approach.renderer=r.results[0].steady.renderer='different';}],
 ['invalid metric',r=>r.results[0].steady.drawCalls=-1]
])test('reject '+name,()=>{const r=fixture();mutate(r);assert.throws(()=>audit(r));});
test('reject unequal CPU',()=>{const b=fixture();b.cpu=4;assert.throws(()=>compare(audit(fixture()),audit(b)));});
test('reject unequal sample counts',()=>{const b=fixture();b.results.pop();assert.throws(()=>compare(audit(fixture()),audit(b)));});
test('reject insufficient repeated samples',()=>{const b=fixture();b.results.pop();const a=audit(b);assert.throws(()=>compare(a,a));});
