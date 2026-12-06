import assert from 'node:assert/strict';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const pinned='a493561c2f0bb61921c4f43637162de802c4c104';
const [dir,mode]=process.argv.slice(2);
assert(dir&&['baseline','heap'].includes(mode),'Usage: node prepare.mjs <disposable Galaxy worktree> baseline|heap');
const galaxy=resolve(dir),core=resolve(galaxy,'src/core');
const git=(...args)=>execFileSync('git',['-C',galaxy,...args],{encoding:'utf8'}).trim();
assert.equal(git('rev-parse','HEAD'),pinned);
assert.equal(git('status','--porcelain'),'','Worktree must be clean');
assert.equal(git('rev-parse','--abbrev-ref','HEAD'),'HEAD','Use a detached disposable worktree'); 

const selection=resolve(core,'tileSelection.ts'),original=await readFile(selection,'utf8');
assert.equal((original.match(/export function selectTiles\(/g)??[]).length,1);
if(mode==='heap')await copyFile(new URL('./oss-research-galaxy-tile-heap.mjs',import.meta.url),resolve(core,'tileHeapR07Candidate.mjs'));
const implementation=mode==='heap'?'selectTilesHeap(view,options,tileMatrix) as TileIndex[]':'selectTilesBaseline(view,options)';
const prefix=mode==='heap'?"\n// @ts-ignore experimental JS module\nimport {selectTilesHeap} from './tileHeapR07Candidate.mjs';\n":"";
const wrapper=`
${prefix}
// Temporary R07D measurement wrapper. Exactly one selection implementation per call.
const r07d={mode:'${mode}',calls:0,nonempty:0,totalMs:0,rows:[] as {ms:number,count:number,budget:number}[]};
if(typeof window!=='undefined')Object.assign(window,{__r07d:r07d});
export function selectTiles(view:TileView,options:TileSelectionOptions):TileIndex[]{
 const start=performance.now();
 const result=${implementation};
 const ms=performance.now()-start;
 r07d.calls++;r07d.nonempty+=Number(result.length>0);r07d.totalMs+=ms;
 if(r07d.rows.length<20000)r07d.rows.push({ms,count:result.length,budget:options.maxTiles});
 return result;
}
`;
await writeFile(selection,original.replace('export function selectTiles(','function selectTilesBaseline(')+wrapper);
console.log('R07D prepared '+mode+' at '+pinned);
