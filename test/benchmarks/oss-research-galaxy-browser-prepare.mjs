import assert from 'node:assert/strict';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const galaxy=resolve(process.argv[2]??'galaxy'),core=resolve(galaxy,'src/core');
await copyFile(new URL('./oss-research-galaxy-tile-heap.mjs',import.meta.url),resolve(core,'tileHeapR07Candidate.mjs'));
const file=resolve(core,'tileSelection.ts'),original=await readFile(file,'utf8');
assert.equal((original.match(/export function selectTiles\(/g)??[]).length,1);
const wrapper=`
// R07C temporary instrumentation: no changes committed to Galaxy.
import {selectTilesHeap} from './tileHeapR07Candidate.mjs';
type R07Row={baselineMs:number,heapMs:number,count:number,order:string,budget:number};
type R07Report={calls:number,nonempty:number,mismatches:number,errors:string[],distinctSelections:number,rows:R07Row[]};
const r07: R07Report={calls:0,nonempty:0,mismatches:0,errors:[],distinctSelections:0,rows:[]};
const r07seen=new Set<string>();
if(typeof window!=='undefined')Object.assign(window,{__r07c:r07});
export function selectTiles(view:TileView,options:TileSelectionOptions):TileIndex[]{
 if(typeof window==='undefined')return selectTilesBaseline(view,options);
 const order=r07.calls++%2?'heap-first':'baseline-first';
 let baseline:TileIndex[]=[],heap:TileIndex[]|null=null,baselineMs=0,heapMs=0;
 function runBaseline(){const t=performance.now();baseline=selectTilesBaseline(view,options);baselineMs=performance.now()-t;}
 function runHeap(){const t=performance.now();try{heap=selectTilesHeap(view,options,tileMatrix) as TileIndex[];}catch(e){if(r07.errors.length<10)r07.errors.push(String(e));}finally{heapMs=performance.now()-t;}}
 if(order==='heap-first'){runHeap();runBaseline();}else{runBaseline();runHeap();}
 const candidate=heap as TileIndex[]|null;
 const equal=candidate!==null&&candidate.length===baseline.length&&baseline.every((t,i)=>t.level===candidate[i]!.level&&t.row===candidate[i]!.row&&t.column===candidate[i]!.column);
 if(!equal)r07.mismatches++;
 if(baseline.length){
  r07.nonempty++;
  if(r07seen.size<256){r07seen.add(baseline.map(t=>t.level+'/'+t.row+'/'+t.column).join(','));r07.distinctSelections=r07seen.size;}
 }
 if(r07.rows.length<2048)r07.rows.push({baselineMs,heapMs,count:baseline.length,order,budget:options.maxTiles});
 // Use candidate result only after exact equivalence in the same frame.
 // Retain original result on mismatch; the test explicitly fails, not a silent fallback.
 return equal?candidate!:baseline;
}
`;
await writeFile(file,original.replace('export function selectTiles(','function selectTilesBaseline(')+wrapper);
const hook=`
test.afterEach(async ({page},testInfo)=>{
 const report=await page.evaluate(()=>{
  const r=(window as unknown as {__r07c?:{calls:number;nonempty:number;mismatches:number;errors:string[];distinctSelections:number;rows:unknown[]}}).__r07c;
  return {r,probe:document.querySelector('#surface-probe')?.textContent??null,painted:document.querySelector('#surface-imagery')?.getAttribute('data-painted')??null};
 }).catch(e=>({r:undefined,error:String(e)}));
 const {writeFile}=await import('node:fs/promises');
 const path=testInfo.outputPath('r07c-selection.json');
 await writeFile(path,JSON.stringify(report,null,2));
 await testInfo.attach('r07c-selection',{path,contentType:'application/json'});
 if(testInfo.status==='passed'){
  expect(report.r,'instrumentation did not execute').toBeDefined();
  expect(report.r!.calls).toBeGreaterThan(2);
  expect(report.r!.nonempty).toBeGreaterThan(0);
  expect(report.r!.mismatches).toBe(0);
  expect(report.r!.errors).toEqual([]);
 }
 console.log('OSS_GALAXY_BROWSER '+JSON.stringify({title:testInfo.title,status:testInfo.status,calls:report.r?.calls,nonempty:report.r?.nonempty,mismatches:report.r?.mismatches,distinctSelections:report.r?.distinctSelections,errors:report.r?.errors}));
});
`;
for(const name of ['surfaceImagery.spec.ts','surfaceImageryEarth.spec.ts']){
 const p=resolve(galaxy,'e2e',name),s=await readFile(p,'utf8');
 assert(s.includes('test.beforeEach('));await writeFile(p,s+hook);
}
