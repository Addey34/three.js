import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const priorHead='e7cb21e6cf98fe11ae06cc66f08aa0cef47354c7';
assert.equal(git('diff','--name-only',priorHead,'HEAD','--','src','test/benchmarks/oss-lab-009-struct-perf.js','test/benchmarks/oss-lab-009-struct-perf.html'),'');
assert.equal(git('diff','--name-only','HEAD','--','src','test/benchmarks/oss-lab-009-struct-perf.js','test/benchmarks/oss-lab-009-struct-perf.html'),'');
const priorBytes=await readFile('oss-lab009-struct-perf-r3-results/result.json');
const prior=JSON.parse(priorBytes);
assert.equal(prior.head,priorHead);
assert.match(prior.error,/Readiness deadline exceeded/);
assert.equal(prior.reports.length,58);
assert.equal(prior.active?.arm,'A');
assert.equal(prior.active?.backend,'webgl');
assert.equal(prior.active?.kind,'struct');
assert.equal(prior.active?.repeat,2);
assert.equal(prior.active?.state?.ready,false);
const orders=[['A','B','C','D'],['B','C','D','A'],['C','D','A','B'],['D','A','B','C']];
const matrix=[];
for(const backend of ['webgpu','webgl'])for(const kind of ['ordinary','struct'])for(let repeat=0;repeat<4;repeat++)for(const arm of orders[repeat])matrix.push({backend,kind,repeat,arm});
function verifyReport(r,expected){
 for(const key of ['backend','kind','repeat','arm'])assert.equal(r[key],expected[key]);
 assert.equal(r.variant,r.arm==='D'?'optimized':r.arm==='C'?'previous':'baseline');
 const s=r.state;
 assert.equal(s.ready,true);assert.equal(s.error,null);assert.equal(s.backend,r.backend);
 assert.deepEqual(s.gpuErrors,[]);
 assert(!r.logs.some(x=>['error','pageerror','requestfailed','http-error'].includes(x.type)));
 if(r.backend==='webgpu'){
  assert.equal(s.adapter.vendor.toLowerCase(),'nvidia');assert.equal(s.adapter.isFallbackAdapter,false);assert(s.adapter.architecture);
 }else{assert.match(s.adapter.renderer,/nvidia/i);assert(!/swiftshader|llvmpipe|software/i.test(s.adapter.renderer));}
 assert.equal(s.samples.length,11);
 for(let i=0;i<11;i++){
  const v=s.samples[i];
  assert.equal(v.i,i);assert.equal(v.warmup,i<3);assert.equal(v.builds,1);assert.equal(v.calls,64);
  assert(Number.isFinite(v.buildMs)&&v.buildMs>=0);assert(v.vertexLength>0&&v.fragmentLength>0);assert.equal(v.validation,null);
  assert(v.pixel.length===4&&v.pixel.every((x,k)=>Math.abs(x-[64,128,255,255][k])<=2));
 }
}
prior.reports.forEach((r,i)=>verifyReport(r,matrix[i]));
const inherited=56,priorSHA256=createHash('sha256').update(priorBytes).digest('hex');

assert.equal(priorSHA256,'9e91c2bf6b5d0f59a0e905bf4b488ede8cfd153776c046ae5004409fd9cbfccf','R3 report differs from the verified R4 input');
const r4Bytes=await readFile('oss-lab009-struct-perf-r4-results/result.json');
const r4=JSON.parse(r4Bytes);
assert.equal(r4.head,'f3ae09feba082a3b79fe365ba9080a1055a30144');
assert.equal(r4.priorSHA256,priorSHA256);
assert.equal(r4.inherited,56);
assert.equal(r4.reports.length,58);
assert.match(r4.error,/Readiness deadline exceeded/);
assert.equal(r4.active.arm,'A');
assert.equal(r4.active.backend,'webgl');
assert.equal(r4.active.kind,'struct');
assert.equal(r4.active.repeat,2);
assert.equal(r4.active.state.ready,false);
r4.reports.forEach((r,i)=>verifyReport(r,matrix[i]));
for(let i=0;i<56;i++){
 const {origin,...r}=r4.reports[i];assert.equal(origin,'R3');assert.deepEqual(r,prior.reports[i]);
}
const median=values=>{const a=values.slice().sort((x,y)=>x-y),n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2;};
const blocks=[];
for(let i=0;i<56;i+=4){
 const group=prior.reports.slice(i,i+4),{backend,kind,repeat}=group[0];
 const arms=Object.fromEntries(group.map(r=>[r.arm,r.state.samples.filter(s=>!s.warmup)]));
 const [A,B,C,D]=['A','B','C','D'].map(k=>median(arms[k].map(s=>s.buildMs)));
 const base=(A+B)/2;assert(base>0&&C>0);
 blocks.push({backend,kind,repeat,A,B,C,D,noisePct:100*Math.abs(A-B)/base,previousDeltaPct:100*(C-base)/base,optimizedDeltaPct:100*(D-base)/base,optimizedVsPreviousPct:100*(D-C)/C});
}
const summary=[];
for(const backend of ['webgpu','webgl'])for(const kind of ['ordinary','struct']){
 const group=blocks.filter(r=>r.backend===backend&&r.kind===kind);
 const m=k=>median(group.map(r=>r[k]));
 summary.push({backend,kind,blocks:group.length,expected:4,medianBaselineMs:median(group.map(r=>(r.A+r.B)/2)),medianPreviousMs:m('C'),medianOptimizedMs:m('D'),medianNoisePct:m('noisePct'),maxNoisePct:Math.max(...group.map(r=>r.noisePct)),previousDeltaPct:m('previousDeltaPct'),optimizedDeltaPct:m('optimizedDeltaPct'),optimizedVsPreviousPct:m('optimizedVsPreviousPct'),optimizedBelowPrevious:group.filter(r=>r.D<r.C).length,optimizedBelowBoth:group.filter(r=>r.D<Math.min(r.A,r.B)).length,optimizedAboveBoth:group.filter(r=>r.D>Math.max(r.A,r.B)).length});
}
const result={head:git('rev-parse','HEAD'),status:'PARTIAL_TIMING_ONLY',priorSHA256,r4SHA256:createHash('sha256').update(r4Bytes).digest('hex'),completedBlocks:14,expectedBlocks:16,measurements:448,warmups:168,excluded:{R3:2,R4:2},missing:[{backend:'webgl',kind:'struct',repeat:2},{backend:'webgl',kind:'struct',repeat:3}],summary,blocks};
const out='oss-lab009-struct-perf-partial-analysis';await mkdir(out);await writeFile(out+'/result.json',JSON.stringify(result,null,2));
console.log('OSS_LAB009_PARTIAL_TIMING_CAPTURED '+JSON.stringify(result));
