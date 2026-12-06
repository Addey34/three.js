import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {selectTilesHeap} from './oss-research-galaxy-tile-heap.mjs';
const root=pathToFileURL(resolve(process.argv[2]??'galaxy')+'/').href;
// Galaxy's TS imports are extensionless. Only resolve relative imports from the pinned checkout.
const hook=registerHooks({resolve(specifier,context,next){
 if(context.parentURL?.startsWith(root)&&specifier.startsWith('.')&&!/\.[a-z]+$/i.test(specifier))return next(specifier+'.ts',context);
 return next(specifier,context);
}});
const {selectTiles}=await import(new URL('src/core/tileSelection.ts',root).href);
const {tileMatrix,WMTS_EQUIRECTANGULAR_2x1}=await import(new URL('src/core/tilePyramid.ts',root).href);
const shapes=[WMTS_EQUIRECTANGULAR_2x1,{columnsAtLevelZero:10,rowsAtLevelZero:5,tileSizePx:512,referenceLevel:3}];
function unit(seed,i,salt){let h=(seed*2654435761)^(i.level*40503)^(i.row*9973)^(i.column*7919)^(salt*104729);h=Math.imul(h^(h>>>15),2246822519);h=Math.imul(h^(h>>>13),3266489917);return ((h^(h>>>16))>>>0)/4294967296;}
function make(seed,shape,budget,kind){
 const ref=shape.referenceLevel??0,maxLevel=ref+4+seed%5;
 const options={shape,maxLevel,firstDrawableLevel:ref+seed%3,maxTiles:budget,maxLevelAt:i=>maxLevel+(unit(seed,i,3)<.5?0:1)};
 const view={visible:i=>kind==='none'?false:i.level<=ref+1||unit(seed,i,1)<.72,pixelsPerTexel:i=>kind==='tie'?2**(maxLevel-i.level):kind==='infinity'&&i.level===ref?Infinity:2**(maxLevel-i.level)*(.4+2.2*unit(seed,i,2))};
 return {view,options};
}
const cases=[];
for(let seed=1;seed<=60;seed++)for(const shape of shapes)for(const budget of [0,1,9,25,100,512])for(const kind of ['random','tie','infinity','none'])cases.push({seed,budget,kind,...make(seed,shape,budget,kind)});
const summary={cases:0,nonempty:0,comparisons:0,negativeControl:false,timing:[]};
try{
 for(const c of cases){
   const stats={comparisons:0};const a=selectTiles(c.view,c.options),b=selectTilesHeap(c.view,c.options,tileMatrix,stats);
   assert.deepEqual(b,a,JSON.stringify({seed:c.seed,budget:c.budget,kind:c.kind,shape:c.options.shape}));
   summary.cases++;summary.nonempty+=Number(a.length>0);summary.comparisons+=stats.comparisons;
   if(a.length>1&&!summary.negativeControl){const mutant=[...b].reverse();try{assert.deepEqual(mutant,a);}catch{summary.negativeControl=true;}}
 }
 assert(summary.negativeControl);assert.equal(summary.cases,2880);assert(summary.nonempty>0);
 // Fixed high-budget synthetic views on the real selection function. Alternate order, same process.
 const bench=cases.filter(c=>c.kind==='random'&&c.budget===512&&c.seed<=20);
 for(let i=0;i<2;i++)for(const c of bench){selectTiles(c.view,c.options);selectTilesHeap(c.view,c.options,tileMatrix);}
 for(let i=0;i<9;i++){
   const row={repeat:i,baselineMs:0,heapMs:0};
   for(const name of (i%2?['heap','baseline']:['baseline','heap'])){
     const t=performance.now();let count=0;
     for(const c of bench)count+=(name==='heap'?selectTilesHeap(c.view,c.options,tileMatrix):selectTiles(c.view,c.options)).length;
     row[name+'Ms']=performance.now()-t;row[name+'Count']=count;
   }
   assert.equal(row.baselineCount,row.heapCount);summary.timing.push(row);
 }
 console.log('OSS_GALAXY_TRANSFER_PASS '+JSON.stringify(summary));
}finally{await mkdir('oss-galaxy-transfer-results',{recursive:true});await writeFile('oss-galaxy-transfer-results/result.json',JSON.stringify(summary,null,2));hook.deregister();}
