import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const argv=process.argv.slice(2),flag=(k,d)=>{const i=argv.indexOf(k);return i<0?d:argv[i+1];};
const root=resolve(flag('--galaxy','.')),a=flag('--origin-a'),b=flag('--origin-b'),out=resolve(flag('--out','r07d-results'));
const software=argv.includes('--software'),rounds=Number(flag('--rounds','4')),kind=flag('--kind','ab'),cpu=Number(flag('--cpu','1')),tier=flag('--tier','high'),scenes=flag('--scenes','earth-surface,moon-surface,mars-surface').split(',');
assert(a&&b&&Number.isInteger(rounds)&&rounds>=2&&rounds<=10);
assert(['aa','ab'].includes(kind));assert(kind==='aa'?a===b:a!==b);
assert(['low','medium','high'].includes(tier));assert(Number.isFinite(cpu)&&cpu>=1);
assert(scenes.length&&scenes.every(x=>['earth-surface','moon-surface','mars-surface'].includes(x)));
for(const origin of [a,b]){const u=new URL(origin);assert(['localhost','127.0.0.1'].includes(u.hostname)&&u.protocol==='http:','Local previews only');}
const script=resolve(root,'scripts/measure-perf.mjs');assert(existsSync(script));
const original=readFileSync(script,'utf8');
// Measurement script copied next to original to preserve package resolution. No production edits.
const marker='  const approach = await page.evaluate(() => window.perfProbe.snapshot());';
const steadyMarker='  const steady = await page.evaluate(() => window.perfProbe.snapshot());';
assert.equal(original.split(marker).length,2);assert.equal(original.split(steadyMarker).length,2);
assert.equal(original.split('    buildings,\n  });').length,2);
const probe=`await page.evaluate(()=>{const r=window.__r07d;if(!r)return null;return {mode:r.mode,calls:r.calls,nonempty:r.nonempty,totalMs:r.totalMs,rows:r.rows.slice(),surface:document.querySelector('#surface-probe')?.textContent??null,painted:document.querySelector('#surface-imagery')?.getAttribute('data-painted')??null};})`;
const modified=original.replace(marker,marker+'\n  const r07Approach = '+probe+';\n  await page.evaluate(()=>{const r=window.__r07d;if(r){r.calls=0;r.nonempty=0;r.totalMs=0;r.rows.length=0;}});').replace(steadyMarker,steadyMarker+'\n  const r07Steady = '+probe+';').replace('    buildings,\n  });','    buildings,\n    altitude, r07Approach, r07Steady,\n  });');
const measure=resolve(dirname(script),'measure-perf-r07d.local.mjs');
assert(!existsSync(measure),'Refusing to overwrite existing local measurement script');
assert(!existsSync(out),'Choose a new report directory; existing evidence must not be overwritten');
mkdirSync(out,{recursive:true});
writeFileSync(measure,modified,{flag:'wx'});
const results={kind,software,rounds,cpu,tier,scenes,records:[],errors:[]};
const save=()=>writeFileSync(resolve(out,'summary.json'),JSON.stringify(results,null,2));
const med=x=>{const s=[...x].sort((a,b)=>a-b);return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null;};
const metrics=r=>({frameP50:r.steady.frames.p50Ms,frameP95:r.steady.frames.p95Ms,blockedMs:r.approach.longTasks.totalMs,driverBytes:r.steady.driver?.total??null,selectionApproachMsPerCall:r.r07Approach.totalMs/r.r07Approach.calls,selectionSteadyMsPerCall:r.r07Steady.calls?r.r07Steady.totalMs/r.r07Steady.calls:null});
try{
 for(let round=0;round<rounds;round++)for(const scene of scenes)for(const side of (round%2?['b','a']:['a','b'])){
   const file=resolve(out,scene+'-'+round+'-'+side+'.json');
   const origin=side==='a'?a:b;
   try{
     execFileSync(process.execPath,[measure,'--origin',origin,'--only',scene,'--extra','debug-surface','--tier',tier,'--cpu',String(cpu),'--attempts','1','--json',file,...(software?['--software']:[])],{cwd:root,stdio:'inherit',timeout:600000});
     const rows=JSON.parse(readFileSync(file,'utf8')).results;assert.equal(rows.length,1);const r=rows[0];assert.equal(r.scene,scene);
     const expected=side==='a'||kind==='aa'?'baseline':'heap';
     for(const p of [r.r07Approach,r.r07Steady]){assert(p,'missing selection probe');assert.equal(p.mode,expected);assert(Number.isFinite(p.totalMs));}
     assert(r.r07Approach.nonempty>0,'surface path did not select tiles');
     assert(r.steady.frames.count>0,'no steady frames');
     assert(r.r07Steady.painted!==null&&Number(r.r07Steady.painted)>0,'no painted tiles at end');
     assert(Number.isFinite(Number(r.altitude))&&Number(r.altitude)>=0,'missing/invalid altitude');
     const gpu=r.steady.renderer;assert(typeof gpu==='string'&&gpu!=='unknown'&&gpu.length>0);
     if(!software)assert(!/swiftshader|llvmpipe|software|basic render|warp/i.test(gpu),'software adapter in hardware campaign');
     results.records.push({scene,round,side,gpu,altitude:Number(r.altitude),painted:Number(r.r07Steady.painted),metrics:metrics(r),file});
   }catch(e){results.errors.push({scene,round,side,error:String(e)});}
   finally{save();}
 }
 const expected=scenes.length*rounds*2;
 assert.equal(results.records.length,expected,'incomplete campaign: inspect errors');
 assert.equal(new Set(results.records.map(r=>r.gpu)).size,1,'adapter mismatch');
 results.comparison=Object.fromEntries(scenes.map(scene=>{
   const rows=results.records.filter(r=>r.scene===scene);
   const comparison={};
   for(const name of Object.keys(rows[0].metrics)){
     const vals=side=>rows.filter(r=>r.side===side).map(r=>r.metrics[name]).filter(Number.isFinite);
     const av=med(vals('a')),bv=med(vals('b'));
     comparison[name]={a:av,b:bv,ratio:av!==null&&bv!==null&&av>0?bv/av:null,nA:vals('a').length,nB:vals('b').length};
   }
   return [scene,{comparison,altitudes:rows.map(r=>({side:r.side,round:r.round,altitude:r.altitude,painted:r.painted}))}];
 }));
 console.log('OSS_GALAXY_HARDWARE_AB_COMPLETE '+JSON.stringify(results.comparison));
}finally{save();const {unlinkSync}=await import('node:fs');unlinkSync(measure);}
