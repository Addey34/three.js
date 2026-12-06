import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {selectTilesHeap} from './oss-research-galaxy-tile-heap.mjs';
const root=pathToFileURL(resolve(process.argv[2]??'galaxy')+'/').href;
const hook=registerHooks({resolve(s,c,next){return next(c.parentURL?.startsWith(root)&&s.startsWith('.')&&!/\.[a-z]+$/i.test(s)?s+'.ts':s,c);}});
const {selectTiles}=await import(new URL('src/core/tileSelection.ts',root).href);
const {tileMatrix,tileBounds,groundResolutionKm,WMTS_EQUIRECTANGULAR_2x1}=await import(new URL('src/core/tilePyramid.ts',root).href);
const {maxLevelFor,regionalMaxLevel}=await import(new URL('src/core/regionalImagery.ts',root).href);
const shapes=[WMTS_EQUIRECTANGULAR_2x1,{columnsAtLevelZero:10,rowsAtLevelZero:5,tileSizePx:512,referenceLevel:3}];
const rad=x=>x*Math.PI/180,R=6371;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function viewOf(shape,lat,lon,h){
 const d=R+h,horizon=Math.acos(R/d);
 const nearest=i=>{const b=tileBounds(i,shape),l=lon+360*Math.round(((b.west+b.east)/2-lon)/360),a=clamp(lat,b.south,b.north),o=clamp(l,b.west,b.east);
 return Math.acos(clamp(Math.sin(rad(lat))*Math.sin(rad(a))+Math.cos(rad(lat))*Math.cos(rad(a))*Math.cos(rad(o-lon)),-1,1));};
 return {visible:i=>nearest(i)<=horizon,pixelsPerTexel:i=>{const a=nearest(i),distance=Math.sqrt(h*h+4*R*d*Math.sin(a/2)**2);return groundResolutionKm(i.level,R,shape)*800/(2*distance*Math.tan(rad(27.5)));}};
}
const region={publishedPixelsPerDegree:372800,coverage:{boxDeg:1,rows:Object.fromEntries([39,40,41,42,43].map(r=>[String(r),[[180,184]]]))}};
const cases=[];
for(const shape of shapes)for(const [lat,lon] of [[48.85,2.35],[48,0],[48,5],[45.83,6.86],[0,179.9],[0,-179.9],[89.9,0],[-89.9,100],[0,0]])for(const h of [.3,3,50,458,10000])for(const budget of [25,128,512])for(const regional of [false,true]){
 const base=13,level=regionalMaxLevel(shape,region.publishedPixelsPerDegree);
 cases.push({shape,lat,lon,h,budget,regional,view:viewOf(shape,lat,lon,h),options:{shape,maxLevel:regional?Math.max(base,level):base,firstDrawableLevel:(shape.referenceLevel??0)+1,maxTiles:budget,...(regional?{maxLevelAt:i=>maxLevelFor(i,shape,base,region,level)}:{})}});
}
const report={cases:0,nonempty:0,regional:0,callbackCounts:{baseline:{visible:0,pixels:0,limit:0},heap:{visible:0,pixels:0,limit:0}},timings:[]};
function run(c,mode,measure=false){
 const counts=report.callbackCounts[mode],view=measure?{visible:i=>{counts.visible++;return c.view.visible(i);},pixelsPerTexel:i=>{counts.pixels++;return c.view.pixelsPerTexel(i);}}:c.view;
 const opts=measure&&c.options.maxLevelAt?{...c.options,maxLevelAt:i=>{counts.limit++;return c.options.maxLevelAt(i);}}:c.options;
 return mode==='baseline'?selectTiles(view,opts):selectTilesHeap(view,opts,tileMatrix);
}
try{
 for(const c of cases){const a=run(c,'baseline',true),b=run(c,'heap',true);assert.deepEqual(a,b,JSON.stringify({lat:c.lat,lon:c.lon,h:c.h,budget:c.budget,regional:c.regional,shape:c.shape}));report.cases++;report.nonempty+=Number(a.length>0);report.regional+=Number(c.regional);}
 assert.equal(report.cases,540);assert(report.nonempty>0);
 assert.equal(report.callbackCounts.baseline.visible,report.callbackCounts.heap.visible);
 assert.equal(report.callbackCounts.baseline.pixels,report.callbackCounts.heap.pixels);
 const sample=cases.filter(c=>c.budget===512);
 for(let i=0;i<2;i++)for(const c of sample){run(c,'baseline');run(c,'heap');}
 for(let i=0;i<9;i++){const row={repeat:i};for(const mode of (i%2?['heap','baseline']:['baseline','heap'])){let count=0;const t=performance.now();for(const c of sample)count+=run(c,mode).length;row[mode+'Ms']=performance.now()-t;row[mode+'Count']=count;}assert.equal(row.baselineCount,row.heapCount);report.timings.push(row);}
 console.log('OSS_GALAXY_GEO_PASS '+JSON.stringify(report));
}finally{await mkdir('oss-galaxy-geo-results',{recursive:true});await writeFile('oss-galaxy-geo-results/result.json',JSON.stringify(report,null,2));hook.deregister();}
