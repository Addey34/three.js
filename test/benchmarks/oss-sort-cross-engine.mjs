// Fork-only cross-engine comparator and RenderList experiment.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(resolve('.oss-browser-lab/package.json'));
const { chromium, firefox, webkit } = require('playwright');
const ref = 'ac926522cc6c56dbf89c9d914791da28367b4b31';
const candidateRef = 'f4210a04afaa36ae22bba2c64fa9fa947d4ed60d';
const path = 'src/renderers/common/RenderList.js';
const original = execFileSync('git',['show',ref+':'+path],{encoding:'utf8'});
const candidate = await readFile(path,'utf8');
assert.equal(candidate,execFileSync('git',['show',candidateRef+':'+path],{encoding:'utf8'}));
assert.equal(original.split('return a.z - b.z;').length,2);
assert.equal(candidate,original.replace('return a.z - b.z;','return a.z < b.z ? - 1 : a.z > b.z ? 1 : a.z - b.z;'));
const before = '\t} else if ( a.z !== b.z ) {\n\n\t\treturn a.z - b.z;\n\n\t} else {';
const after = '\t} else if ( a.z < b.z ) {\n\n\t\treturn - 1;\n\n\t} else if ( a.z > b.z ) {\n\n\t\treturn 1;\n\n\t} else if ( a.z !== b.z ) {\n\n\t\treturn NaN;\n\n\t} else {';
assert.equal(original.split(before).length,2);
const ordered = original.replace(before,after);
const constants = execFileSync('git',['show',ref+':src/constants.js'],{encoding:'utf8'});
const doubleSide = Number(constants.match(/export const DoubleSide = (\d+);/)[1]);
const results=[];
await mkdir('oss-cross-engine-results',{recursive:true});
for (const [name,type] of Object.entries({chromium,firefox,webkit})) {
  const browser=await type.launch({headless:true});
  try {
    const page=await browser.newPage();
    const result=await page.evaluate(({original,candidate,ordered,doubleSide})=>{
      const sources={original,candidate,ordered};
      const getComparator=s=>new Function(s.match(/function painterSortStable\( a, b \) \{[\s\S]*?\n\}/)[0]+';return painterSortStable;')();
      const getList=s=>new Function('DoubleSide',s.replace(/^import[^\n]+\n/,'').replace('export default RenderList;','return RenderList;'))(doubleSide);
      const comps=Object.fromEntries(Object.entries(sources).map(([k,s])=>[k,getComparator(s)]));
      const classes=Object.fromEntries(Object.entries(sources).map(([k,s])=>[k,getList(s)]));
      let seed=0x5bc39a14;
      const uint=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;};
      const random=()=>uint()/4294967296;
      const dv=new DataView(new ArrayBuffer(8));
      const float=()=>{dv.setUint32(0,uint());dv.setUint32(4,uint());return dv.getFloat64(0);};
      const special=[NaN,Infinity,-Infinity,0,-0,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE,Number.EPSILON,-Number.EPSILON];
      const sign=x=>x<0?-1:x>0?1:0;
      const verify=(condition,message)=>{if(!condition)throw Error(message);};
      const x={groupOrder:0,renderOrder:0,id:1,z:0},y={groupOrder:0,renderOrder:0,id:2,z:0};
      for(let i=0;i<100000;i++){
        x.z=i%8===0?special[uint()%special.length]:float();
        y.z=i%7===0?x.z:i%9===0?special[uint()%special.length]:float();
        const p=comps.original(x,y);
        for(const k of ['candidate','ordered']){
          const q=comps[k](x,y);
          verify(sign(p)===sign(q)&&Number.isNaN(p)===Number.isNaN(q),'Comparator mismatch '+k+' '+i);
        }
      }
      let listChecks=0;
      const lighting={enabled:true,getNode:()=>({setLights(){}})};
      for(const reversedDepth of [false,true])for(const method of ['push','unshift'])for(const shape of ['random','mixed','ties','edge']){
        const lists=Object.fromEntries(Object.entries(classes).map(([k,C])=>[k,new C(lighting,{}, {reversedDepth})]));
        for(let cycle=0;cycle<16;cycle++){
          const n=cycle===15?0:100+(cycle%7)*25;
          const items=Array.from({length:n},(_,id)=>({
            object:{id,renderOrder:shape==='mixed'?Math.floor(random()*4):0},
            group:shape==='mixed'?Math.floor(random()*5):0,
            z:shape==='edge'?special[id%special.length]:shape==='ties'?Math.round(random()*8):random()*2-1,
            material:id%7===0?{transparent:true,transmission:1,side:doubleSide,forceSinglePass:false}:id%3===0?{transparent:true,transmission:0}:{transparent:false,transmission:0}
          }));
          for(const list of Object.values(lists)){
            list.begin();
            for(const item of items)list[method](item.object,null,item.material,item.group,item.z,null,null);
            list.sort();list.finish();
          }
          for(const listName of ['opaque','transparent','transparentDoublePass']){
            const expected=lists.original[listName].map(item=>item.id).join(',');
            for(const k of ['candidate','ordered']){
              verify(lists[k][listName].map(item=>item.id).join(',')===expected,'List mismatch '+k+' '+shape+' '+listName);
              listChecks++;
            }
          }
        }
      }
      const scenarios=[['100-random',100,'random'],['1000-random',1000,'random'],['3000-random',3000,'random'],['3000-ties',3000,'ties'],['3000-mixed',3000,'mixed'],['3000-near-sorted',3000,'near']];
      const measurements=[];
      const labels=['original-a','candidate','original-b','ordered'];
      const makeCmp=label=>getComparator(sources[label.startsWith('original')?'original':label]);
      // Same function bodies, distinct function objects for A/A control.
      const benchComps=Object.fromEntries(labels.map(k=>[k,makeCmp(k)]));
      for(const [scenario,n,shape] of scenarios){
        const fixtures=Array.from({length:64},()=>Array.from({length:n},(_,id)=>({
          id,groupOrder:shape==='mixed'?Math.floor(random()*4):0,
          renderOrder:shape==='mixed'?Math.floor(random()*3):0,
          z:shape==='ties'?Math.floor(random()*16):shape==='near'?id/n+random()*0.001:random()*2-1
        })));
        for(const k of labels)for(let i=0;i<128;i++)fixtures[i%64].slice().sort(benchComps[k]);
        // Four balanced orders, same inputs, one timed batch per label/round.
        const orders=[labels,[labels[1],labels[3],labels[0],labels[2]],[labels[2],labels[0],labels[3],labels[1]],[labels[3],labels[2],labels[1],labels[0]]];
        for(let round=0;round<orders.length;round++)for(const label of orders[round]){
          const copies=Array.from({length:128},(_,i)=>fixtures[i%64].slice());
          const t=performance.now();
          for(const list of copies)list.sort(benchComps[label]);
          const elapsed=performance.now()-t;
          verify(Number.isFinite(elapsed)&&elapsed>=0,'Invalid timing');
          measurements.push({scenario,n,shape,round,label,sorts:copies.length,elapsedMs:elapsed});
        }
      }
      const median=a=>{a=a.slice().sort((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
      const summary=Object.fromEntries(scenarios.map(([scenario])=>[scenario,Object.fromEntries(labels.map(label=>[label,median(measurements.filter(m=>m.scenario===scenario&&m.label===label).map(m=>m.elapsedMs))]))]));
      return {userAgent:navigator.userAgent,numericComparisons:200000,listChecks,measurements,summary};
    },{original,candidate,ordered,doubleSide});
    const receipt={browser:name,version:browser.version(),...result};
    results.push(receipt);
    await writeFile('oss-cross-engine-results/'+name+'.json',JSON.stringify(receipt,null,2));
    console.log('OSS_CROSS_ENGINE '+JSON.stringify({browser:name,version:receipt.version,numericComparisons:receipt.numericComparisons,listChecks:receipt.listChecks,summary:receipt.summary}));
  }finally{await browser.close();}
}
assert.equal(results.length,3);
