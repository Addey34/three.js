import assert from 'node:assert/strict';
import { Fn, float, wgslFn, glslFn } from '../../src/Three.TSL.js';
import { generateCode } from '../unit/tsl/code.js';

const variant=process.env.OSS_VARIANT;
assert(['baseline','candidate'].includes(variant));
const results=[];
for(const language of ['wgsl','glsl']){
  const native=language==='wgsl'?wgslFn:glslFn;
  // The Three.js WGSL parser expects an explicit return type and strips -> void from emitted WGSL.
  const nativeVoid=()=>native(language==='wgsl'?'fn nativeMark() -> void { }':'void nativeMark() { }');
  const nativeFloat=()=>native(language==='wgsl'?'fn nativeValue() -> f32 { return 4.0; }':'float nativeValue() { return 4.0; }');
  const fixtures={
    nativeVoidSingle:{name:'nativeMark',calls:1,create:()=>Fn(()=>{
      nativeVoid()().toStack();
      return float(4);
    })()},
    nativeVoidRepeated:{name:'nativeMark',calls:2,create:()=>Fn(()=>{
      const mark=nativeVoid();
      mark().toStack();
      mark().toStack();
      return float(4);
    })()},
    nativeFloat:{name:'nativeValue',calls:1,control:true,create:()=>Fn(()=>nativeFloat()())()},
    layoutVoid:{name:'layoutMark',calls:1,create:()=>Fn(()=>{
      const mark=Fn(()=>{},'void').setLayout({name:'layoutMark',type:'void',inputs:[]});
      mark();
      return float(4);
    })()},
    layoutFloat:{name:'layoutValue',calls:1,control:true,create:()=>Fn(()=>{
      return Fn(()=>float(4)).setLayout({name:'layoutValue',type:'float',inputs:[]})();
    })()}
  };
  for(const [fixture,spec] of Object.entries(fixtures)){
    const generated=generateCode(spec.create,language);
    // Remove only the declaration line when counting call expressions.
    const re=new RegExp('\\b'+spec.name+'\\s*\\(','g');
    const count=(generated.match(re)||[]).length-1;
    const record={language,fixture,expected:spec.calls,observed:count,generated};
    results.push(record);
    console.log('OSS_VOID_CODE '+JSON.stringify(record));
    if(language==='wgsl')assert(!/->\s*void\b/.test(generated),'invalid emitted WGSL void type');
    if(spec.control||variant==='candidate')assert.equal(count,spec.calls,language+' '+fixture);
  }
}
console.log('OSS_VOID_CODE_PASS '+JSON.stringify({variant,cases:results.length}));
