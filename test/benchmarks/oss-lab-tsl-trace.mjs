import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { Fn, float, wgslFn, glslFn } from '../../src/Three.TSL.js';
import NodeBuilder from '../../src/nodes/core/NodeBuilder.js';
import { generateCode } from '../unit/tsl/code.js';

const variant=process.env.OSS_VARIANT;
assert(['baseline','candidate'].includes(variant));
const results=[];
let active=null,depth=0;
const original=new Map();
function wrap(name,fn){
  const method=NodeBuilder.prototype[name];
  assert.equal(typeof method,'function',name);
  original.set(name,method);
  NodeBuilder.prototype[name]=function(...args){return fn.call(this,method,args);};
}
try{
  wrap('setBuildStage',function(method,args){
    if(active)active.push({event:'stage',depth,stage:args[0],shader:this.shaderStage});
    return method.apply(this,args);
  });
  wrap('flowStagesNode',function(method,args){
    if(active)active.push({event:'enterFlow',depth,shader:this.shaderStage});
    depth++;
    try{return method.apply(this,args);}
    finally{depth--;if(active)active.push({event:'exitFlow',depth,shader:this.shaderStage});}
  });
  wrap('addLineFlowCode',function(method,args){
    if(active&&args[0])active.push({event:'statement',depth,stage:this.buildStage,code:args[0]});
    return method.apply(this,args);
  });
  for(const language of ['wgsl','glsl']){
    for(const mode of ['inline','layout','nativeVoid']){
      active=[];
      const code=generateCode(()=>Fn(()=>{
        if(mode==='nativeVoid'){
          const mark=language==='wgsl'?wgslFn('fn labMark() -> void { }'):glslFn('void labMark() { }');
          mark().toStack();
          mark().toStack();
          return float(4);
        }
        const add=Fn(([v])=>v.add(2));
        if(mode==='layout')add.setLayout({name:'labAdd',type:'float',inputs:[{name:'v',type:'float'}]});
        return add(float(2));
      })(),language);
      assert.equal(depth,0);
      const events=active;active=null;
      const stages=events.filter(e=>e.event==='stage').map(e=>e.stage);
      for(const stage of ['setup','analyze','generate'])assert(stages.includes(stage),stage);
      assert.equal(events.filter(e=>e.event==='enterFlow').length,events.filter(e=>e.event==='exitFlow').length);
      assert(code.length>0);
      if(mode==='inline')assert(!/\blabAdd\s*\(/.test(code));
      if(mode==='layout'){
        assert(/\blabAdd\s*\(/.test(code));
        assert(events.some(e=>e.event==='enterFlow'&&e.depth>0),'nested layout flow');
      }
      if(mode==='nativeVoid'){
        const count=(code.match(/\blabMark\s*\(\s*\)\s*;/g)||[]).length;
        assert.equal(count,variant==='candidate'?2:0);
      }
      results.push({language,mode,code,events});
    }
  }
}finally{for(const [name,method] of original)NodeBuilder.prototype[name]=method;}
assert.equal(results.length,6);
await mkdir('oss-lab-trace-results',{recursive:true});
await writeFile('oss-lab-trace-results/result.json',JSON.stringify({variant,results},null,2));
console.log('OSS_LAB_TRACE '+JSON.stringify({variant,results}));
